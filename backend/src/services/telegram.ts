import { env } from "../config/env.js";
import { hmac, randomToken, sha256 } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { Conversation, Message, TelegramLink, TelegramLinkCode, User } from "../models/index.js";
import { runCompletion } from "./ai/engine.js";
import { titleFrom } from "./ai/prompt.js";
import { buildContext } from "./chat.js";
import { memoryPrompt, extractMemories } from "./memory.js";
import { getAiSettings } from "./settings.js";
import { getBalanceView } from "./tokens.js";
import { personaPrompt } from "./persona.js";

let bot: { username: string; at: number } | null = null;
const queues = new Map<string, Promise<void>>();
const recent = new Map<string, number[]>();

export function telegramEnabled() {
  return Boolean(env().TELEGRAM_BOT_TOKEN);
}

export function telegramSecret() {
  const e = env();
  return (e.TELEGRAM_WEBHOOK_SECRET || hmac("telegram-webhook", "telegram")).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
}

export async function tg<T = any>(method: string, payload: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${env().TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000)
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!data.ok) {
    const err = new Error(`telegram ${method} failed: ${data.description || res.status}`) as Error & { status?: number };
    err.status = data.error_code || res.status;
    throw err;
  }
  return data.result as T;
}

export async function botUsername() {
  if (!telegramEnabled()) return null;
  if (bot && Date.now() - bot.at < 3600_000) return bot.username;
  try {
    const me = await tg<{ username: string }>("getMe");
    bot = { username: me.username, at: Date.now() };
    return me.username;
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "telegram getMe failed");
    return bot?.username ?? null;
  }
}

export async function setupTelegram() {
  const e = env();
  if (!telegramEnabled()) return;
  await botUsername();
  if (!e.APP_URL.startsWith("https://")) {
    logger.warn("Telegram bot needs an https APP_URL to receive messages");
    return;
  }
  try {
    await tg("setWebhook", { url: `${e.APP_URL.replace(/\/$/, "")}/api/webhooks/telegram`, secret_token: telegramSecret(), allowed_updates: ["message"], drop_pending_updates: false });
    await tg("setMyCommands", {
      commands: [
        { command: "new", description: "Start a new conversation" },
        { command: "balance", description: "Show your token balance" },
        { command: "help", description: "How to use the bot" },
        { command: "unlink", description: "Disconnect your OBSYDIA account" }
      ]
    });
    logger.info({ bot: bot?.username }, "Telegram bot webhook configured");
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "Telegram webhook setup failed");
  }
}

export async function createLinkCode(userId: unknown) {
  await TelegramLinkCode.deleteMany({ userId });
  const code = randomToken(18).replace(/[^A-Za-z0-9]/g, "").slice(0, 24);
  await TelegramLinkCode.create({ userId, codeHash: sha256(`tg:${code}`), expiresAt: new Date(Date.now() + 15 * 60_000) });
  const username = await botUsername();
  return { code, url: username ? `https://t.me/${username}?start=${code}` : null, username };
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function markdownToTelegramHtml(md: string) {
  const blocks: string[] = [];
  let text = md.replace(/```[\w+-]*\n?([\s\S]*?)```/g, (_m, code) => {
    blocks.push(`<pre>${escapeHtml(String(code).replace(/\n$/, ""))}</pre>`);
    return `\u0000${blocks.length - 1}\u0000`;
  });
  text = escapeHtml(text)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/__([^_\n]+)__/g, "<b>$1</b>")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<i>$2</i>")
    .replace(/^#{1,6}\s+(.+)$/gm, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
  return text.replace(/\u0000(\d+)\u0000/g, (_m, i) => blocks[Number(i)] || "");
}

export function splitMessage(text: string, max = 3800) {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n\n", max);
    if (cut < max * 0.5) cut = rest.lastIndexOf("\n", max);
    if (cut < max * 0.5) cut = rest.lastIndexOf(" ", max);
    if (cut <= 0) cut = max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\s+/, "");
  }
  if (rest.trim()) parts.push(rest);
  return parts;
}

async function reply(chatId: string, text: string) {
  for (const part of splitMessage(text)) {
    try {
      await tg("sendMessage", { chat_id: chatId, text: markdownToTelegramHtml(part), parse_mode: "HTML", link_preview_options: { is_disabled: true } });
    } catch {
      await tg("sendMessage", { chat_id: chatId, text: part, link_preview_options: { is_disabled: true } }).catch((err) => logger.warn({ err: err.message }, "telegram send failed"));
    }
  }
}

function appUrl(p = "") {
  return `${env().APP_URL.replace(/\/$/, "")}${p}`;
}

function t(locale: string | undefined, en: string, fr: string) {
  return locale === "fr" ? fr : en;
}

function limited(chatId: string) {
  const now = Date.now();
  const list = (recent.get(chatId) || []).filter((x) => now - x < 60_000);
  list.push(now);
  recent.set(chatId, list);
  return list.length > 15;
}

async function handleChat(link: any, user: any, text: string) {
  const chatId = link.chatId;
  const locale = user.locale;
  let conv = link.conversationId ? await Conversation.findOne({ _id: link.conversationId, userId: user._id }) : null;
  if (!conv) {
    conv = await Conversation.create({ userId: user._id, title: titleFrom(text) || "Telegram", channel: "telegram" });
    await TelegramLink.updateOne({ _id: link._id }, { $set: { conversationId: conv._id } });
  }
  await Message.create({ conversationId: conv._id, userId: user._id, role: "user", content: text });
  const assistant = await Message.create({ conversationId: conv._id, userId: user._id, role: "assistant", content: "", status: "streaming" });
  await Conversation.updateOne({ _id: conv._id }, { $inc: { messageCount: 2 }, $set: { lastMessageAt: new Date() } });
  const typing = setInterval(() => void tg("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => undefined), 4500);
  void tg("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => undefined);
  try {
    const settings = await getAiSettings();
    const mem = await memoryPrompt(user);
    const persona = user.preferences?.aiName ? personaPrompt({ name: user.preferences.aiName, owner: "self" }) : "";
    const extra = [persona, mem, "You are chatting through Telegram. Keep answers reasonably concise and avoid wide tables."].filter(Boolean).join("\n\n");
    const messages = await buildContext({ conversationId: conv._id, userId: user._id, beforeDate: assistant.createdAt, excludeId: assistant._id, settings, user, extra });
    const out = await runCompletion({ userId: user._id, messages, feature: "telegram", via: "app", refId: String(assistant._id) });
    await Message.updateOne(
      { _id: assistant._id },
      { $set: { content: out.result.content, status: "complete", model: out.result.model, usage: { promptTokens: out.usage.promptTokens, completionTokens: out.usage.completionTokens, totalTokens: out.usage.totalTokens, estimated: out.usage.estimated } } }
    );
    clearInterval(typing);
    await reply(chatId, out.result.content || "…");
    void extractMemories(user, text);
  } catch (err) {
    clearInterval(typing);
    const e = err as any;
    await Message.updateOne({ _id: assistant._id }, { $set: { status: "error", error: e.code || "error" } });
    if (e.code === "insufficient_tokens") {
      await reply(chatId, t(locale, `You have run out of tokens. They reset automatically, or upgrade your plan: ${appUrl("/app/billing")}`, `Vous n'avez plus de tokens. Ils se rechargent automatiquement, ou passez à une offre supérieure : ${appUrl("/app/billing")}`));
    } else {
      logger.warn({ err: e.message, code: e.code }, "telegram completion failed");
      await reply(chatId, t(locale, "Sorry, something went wrong. Please try again in a moment.", "Désolé, une erreur est survenue. Réessayez dans un instant."));
    }
  } finally {
    await Conversation.updateOne({ _id: conv._id }, { $set: { lastMessageAt: new Date() } });
  }
}

async function handleUpdate(update: any) {
  const msg = update?.message;
  if (!msg?.chat || msg.chat.type !== "private") return;
  const chatId = String(msg.chat.id);
  const text = String(msg.text || "").trim();
  const lang = String(msg.from?.language_code || "").startsWith("fr") ? "fr" : "en";
  if (limited(chatId)) return;
  const start = text.match(/^\/start(?:@\w+)?(?:\s+([A-Za-z0-9]{8,64}))?$/);
  if (start?.[1]) {
    const code = await TelegramLinkCode.findOneAndDelete({ codeHash: sha256(`tg:${start[1]}`), expiresAt: { $gt: new Date() } }).lean<any>();
    if (!code) {
      await reply(chatId, t(lang, `This link has expired. Generate a new one in ${appUrl("/app/settings")}`, `Ce lien a expiré. Générez-en un nouveau dans ${appUrl("/app/settings")}`));
      return;
    }
    await TelegramLink.deleteMany({ $or: [{ userId: code.userId }, { chatId }] });
    await TelegramLink.create({ userId: code.userId, chatId, username: String(msg.from?.username || "") });
    const user = await User.findById(code.userId).lean<any>();
    await reply(
      chatId,
      t(
        user?.locale || lang,
        `✅ Connected to OBSYDIA AI as ${user?.name || "you"}.\n\nSend any message to chat. Replies use your OBSYDIA tokens.\n/new starts a new conversation · /balance shows your tokens.`,
        `✅ Connecté à OBSYDIA AI en tant que ${user?.name || "vous"}.\n\nEnvoyez un message pour discuter. Les réponses utilisent vos tokens OBSYDIA.\n/new démarre une nouvelle conversation · /balance affiche vos tokens.`
      )
    );
    return;
  }
  const link = await TelegramLink.findOne({ chatId }).lean<any>();
  if (!link) {
    await reply(
      chatId,
      t(
        lang,
        `👋 Welcome to OBSYDIA AI.\n\nTo chat here, connect your account: open ${appUrl("/app/settings")} → Telegram → Connect.\nNo account yet? Create one for free: ${appUrl("/register")}`,
        `👋 Bienvenue sur OBSYDIA AI.\n\nPour discuter ici, connectez votre compte : ouvrez ${appUrl("/app/settings")} → Telegram → Connecter.\nPas encore de compte ? Créez-en un gratuitement : ${appUrl("/register")}`
      )
    );
    return;
  }
  const user = await User.findById(link.userId);
  if (!user || user.status !== "active" || !user.emailVerified) {
    await reply(chatId, t(lang, "Your OBSYDIA account is not active.", "Votre compte OBSYDIA n'est pas actif."));
    return;
  }
  const locale = user.locale;
  if (/^\/start(@\w+)?$/.test(text) || /^\/help(@\w+)?$/.test(text)) {
    await reply(chatId, t(locale, "Send any message to chat with OBSYDIA AI.\n/new — new conversation\n/balance — token balance\n/unlink — disconnect this Telegram account", "Envoyez un message pour discuter avec OBSYDIA AI.\n/new — nouvelle conversation\n/balance — solde de tokens\n/unlink — déconnecter ce compte Telegram"));
    return;
  }
  if (/^\/new(@\w+)?$/.test(text)) {
    await TelegramLink.updateOne({ _id: link._id }, { $set: { conversationId: null } });
    await reply(chatId, t(locale, "🆕 New conversation started.", "🆕 Nouvelle conversation démarrée."));
    return;
  }
  if (/^\/balance(@\w+)?$/.test(text)) {
    const b = await getBalanceView(user._id);
    const n = new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US").format(b.remaining);
    await reply(chatId, t(locale, `💎 ${n} tokens left (${b.plan} plan).`, `💎 Il vous reste ${n} tokens (offre ${b.plan}).`));
    return;
  }
  if (/^\/unlink(@\w+)?$/.test(text)) {
    await TelegramLink.deleteOne({ _id: link._id });
    await reply(chatId, t(locale, "Disconnected. You can reconnect anytime from Settings.", "Déconnecté. Vous pouvez vous reconnecter depuis les Paramètres."));
    return;
  }
  if (!text) {
    await reply(chatId, t(locale, "I can only read text messages for now.", "Je ne lis que les messages texte pour le moment."));
    return;
  }
  await handleChat(link, user, text.slice(0, 20_000));
}

export function enqueueUpdate(update: any) {
  const chatId = String(update?.message?.chat?.id ?? "none");
  const prev = queues.get(chatId) || Promise.resolve();
  const next = prev
    .then(() => handleUpdate(update))
    .catch((err) => logger.warn({ err: (err as Error).message }, "telegram update failed"))
    .finally(() => {
      if (queues.get(chatId) === next) queues.delete(chatId);
    });
  queues.set(chatId, next);
  return next;
}
