import { env } from "../config/env.js";
import { hmac, randomToken, sha256 } from "../lib/crypto.js";
import { logger } from "../lib/logger.js";
import { Conversation, Message, TelegramLink, TelegramLinkCode, User } from "../models/index.js";
import { runCompletion } from "./ai/engine.js";
import { titleFrom } from "./ai/prompt.js";
import { buildContext } from "./chat.js";
import { memoryPrompt, extractMemories } from "./memory.js";
import { getAiSettings, getPlan } from "./settings.js";
import { getBalanceView } from "./tokens.js";
import { personaPrompt } from "./persona.js";
import { applyStarsPayment, findOrCreateGuest, invoiceFor, mergeGuestInto, planSummary, starsEnabled, starsPrice, STARS_PLANS, validateCheckout, type StarsPlan } from "./telegramBilling.js";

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
    await tg("setWebhook", { url: `${e.APP_URL.replace(/\/$/, "")}/api/webhooks/telegram`, secret_token: telegramSecret(), allowed_updates: ["message", "callback_query", "pre_checkout_query"], drop_pending_updates: false });
    await tg("setMyCommands", {
      commands: [
        { command: "new", description: "Start a new conversation" },
        { command: "balance", description: "Show your token balance" },
        { command: "plans", description: "Upgrade with Telegram Stars" },
        { command: "account", description: "Your account and website access" },
        { command: "paysupport", description: "Help with a payment" },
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

async function reply(chatId: string, text: string, markup?: Record<string, unknown>) {
  const parts = splitMessage(text);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    const extra = markup && i === parts.length - 1 ? { reply_markup: markup } : {};
    try {
      await tg("sendMessage", { chat_id: chatId, text: markdownToTelegramHtml(part), parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...extra });
    } catch {
      await tg("sendMessage", { chat_id: chatId, text: part, link_preview_options: { is_disabled: true }, ...extra }).catch((err) => logger.warn({ err: err.message }, "telegram send failed"));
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

const fmt = (n: number, locale?: string) => new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US").format(n);

async function plansMessage(user: any) {
  const locale = user.locale;
  const days = env().TELEGRAM_PLAN_DAYS;
  const free = await getPlan("free");
  const lines = [t(locale, "⭐ <b>Upgrade with Telegram Stars</b>", "⭐ <b>Passer à une offre avec les Stars Telegram</b>"), ""];
  lines.push(t(locale, `Your plan: <b>${String(user.plan).toUpperCase()}</b>`, `Votre offre : <b>${String(user.plan).toUpperCase()}</b>`) + (user.planExpiresAt && user.plan !== "free" ? t(locale, ` until ${new Date(user.planExpiresAt).toLocaleDateString("en-GB")}`, ` jusqu'au ${new Date(user.planExpiresAt).toLocaleDateString("fr-FR")}`) : ""));
  lines.push("");
  lines.push(t(locale, `• <b>Free</b>: ${fmt(free.tokenLimit, locale)} tokens every ${free.resetHours} h`, `• <b>Free</b> : ${fmt(free.tokenLimit, locale)} tokens toutes les ${free.resetHours} h`));
  for (const plan of STARS_PLANS) {
    const s = await planSummary(plan);
    lines.push(t(locale, `• <b>${plan === "pro" ? "Pro" : "Premium"}</b>: ${fmt(s.tokens, locale)} tokens every ${s.hours} h · ⭐ ${starsPrice(plan)} for ${days} days`, `• <b>${plan === "pro" ? "Pro" : "Premium"}</b> : ${fmt(s.tokens, locale)} tokens toutes les ${s.hours} h · ⭐ ${starsPrice(plan)} pour ${days} jours`));
  }
  lines.push("", t(locale, "Paying again extends your current plan. No automatic renewal.", "Payer à nouveau prolonge votre offre. Aucun renouvellement automatique."));
  const keyboard = { inline_keyboard: STARS_PLANS.map((plan) => [{ text: `⭐ ${starsPrice(plan)} · ${plan === "pro" ? "Pro" : "Premium"}`, callback_data: `buy:${plan}` }]) };
  return { text: lines.join("\n"), keyboard };
}

async function sendPlans(chatId: string, user: any) {
  if (!starsEnabled()) {
    await reply(chatId, t(user.locale, `Upgrade on the website: ${appUrl("/app/billing")}`, `Passez à une offre supérieure sur le site : ${appUrl("/app/billing")}`));
    return;
  }
  const m = await plansMessage(user);
  await tg("sendMessage", { chat_id: chatId, text: m.text, parse_mode: "HTML", reply_markup: m.keyboard }).catch((err) => logger.warn({ err: err.message }, "telegram plans failed"));
}

async function handleCallback(q: any) {
  const chatId = String(q.message?.chat?.id ?? q.from?.id ?? "");
  const data = String(q.data || "");
  await tg("answerCallbackQuery", { callback_query_id: q.id }).catch(() => undefined);
  const m = data.match(/^buy:(pro|premium)$/);
  if (!m || !chatId || q.message?.chat?.type !== "private") return;
  const link = await TelegramLink.findOne({ chatId }).lean<any>();
  const user = link ? await User.findById(link.userId).lean<any>() : null;
  if (!user || user.status !== "active") return;
  if (!starsEnabled()) return;
  if (user.plan === "custom") {
    await reply(chatId, t(user.locale, "You already have a Custom plan.", "Vous avez déjà une offre Sur mesure."));
    return;
  }
  const invoice = await invoiceFor(m[1] as StarsPlan, user._id, user.locale);
  await tg("sendInvoice", { chat_id: chatId, ...invoice }).catch((err) => logger.warn({ err: err.message }, "telegram invoice failed"));
}

async function handlePreCheckout(q: any) {
  const problem = await validateCheckout(q).catch(() => "error");
  const lang = String(q.from?.language_code || "").startsWith("fr") ? "fr" : "en";
  await tg("answerPreCheckoutQuery", problem ? { pre_checkout_query_id: q.id, ok: false, error_message: t(lang, "This offer is no longer valid. Send /plans to get a new one.", "Cette offre n'est plus valable. Envoyez /plans pour en obtenir une nouvelle.") } : { pre_checkout_query_id: q.id, ok: true }).catch((err) => logger.warn({ err: err.message }, "telegram pre-checkout answer failed"));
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
      const b = await getBalanceView(user._id).catch(() => null);
      const when = b ? new Date(b.resetAt).toLocaleString(locale === "fr" ? "fr-FR" : "en-GB", { dateStyle: "short", timeStyle: "short" }) : "";
      await reply(chatId, t(locale, `You have run out of tokens. They reset ${when ? `on ${when} (UTC)` : "automatically"}.`, `Vous n'avez plus de tokens. Ils se rechargent ${when ? `le ${when} (UTC)` : "automatiquement"}.`));
      await sendPlans(chatId, user);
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
    const previous = await TelegramLink.findOne({ chatId }).lean<any>();
    await TelegramLink.deleteMany({ $or: [{ userId: code.userId }, { chatId }] });
    await TelegramLink.create({ userId: code.userId, chatId, username: String(msg.from?.username || "") });
    if (previous && String(previous.userId) !== String(code.userId)) await mergeGuestInto(previous.userId, code.userId).catch((err) => logger.warn({ err: err.message }, "guest merge failed"));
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
  let link = await TelegramLink.findOne({ chatId }).lean<any>();
  if (!link && env().TELEGRAM_GUEST_ACCOUNTS && msg.from?.id && String(msg.from.id) === chatId && !msg.from.is_bot) {
    const guest = await findOrCreateGuest(msg.from, lang);
    if (guest && guest.status === "active") {
      await TelegramLink.deleteMany({ $or: [{ userId: guest._id }, { chatId }] });
      link = (await TelegramLink.create({ userId: guest._id, chatId, username: String(msg.from?.username || "") })).toObject();
      const free = await getPlan("free");
      await reply(
        chatId,
        t(
          lang,
          `👋 Welcome to OBSYDIA AI!\n\nYour account is ready, no sign-up needed. You get ${fmt(free.tokenLimit, lang)} free tokens every ${free.resetHours} h.\n\nJust send a message to chat.\n/plans — more tokens with Telegram Stars ⭐\n/balance — your tokens · /new — new conversation\n\nAlready have an account on the website? Connect it in ${appUrl("/app/settings")} → App & connections → Telegram.`,
          `👋 Bienvenue sur OBSYDIA AI !\n\nVotre compte est prêt, sans inscription. Vous avez ${fmt(free.tokenLimit, lang)} tokens gratuits toutes les ${free.resetHours} h.\n\nEnvoyez simplement un message pour discuter.\n/plans — plus de tokens avec les Stars Telegram ⭐\n/balance — vos tokens · /new — nouvelle conversation\n\nVous avez déjà un compte sur le site ? Reliez-le dans ${appUrl("/app/settings")} → App et connexions → Telegram.`
        )
      );
      if (/^\/start(@\w+)?$/.test(text)) return;
    }
  }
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
  if (msg.successful_payment) {
    const done = await applyStarsPayment(msg.successful_payment, chatId);
    if (done) {
      const s = await planSummary(done.plan);
      const until = done.periodEnd.toLocaleDateString(locale === "fr" ? "fr-FR" : "en-GB");
      await reply(chatId, t(locale, `✅ Thank you! Your ${done.plan === "pro" ? "Pro" : "Premium"} plan is active until ${until}: ${fmt(s.tokens, locale)} tokens every ${s.hours} h.`, `✅ Merci ! Votre offre ${done.plan === "pro" ? "Pro" : "Premium"} est active jusqu'au ${until} : ${fmt(s.tokens, locale)} tokens toutes les ${s.hours} h.`));
    }
    return;
  }
  if (/^\/start(@\w+)?$/.test(text) || /^\/help(@\w+)?$/.test(text)) {
    await reply(chatId, t(locale, "Send any message to chat with OBSYDIA AI.\n/new — new conversation\n/balance — token balance\n/plans — upgrade with Telegram Stars ⭐\n/account — your account\n/paysupport — help with a payment" + (user.telegramOnly ? "" : "\n/unlink — disconnect this Telegram account"), "Envoyez un message pour discuter avec OBSYDIA AI.\n/new — nouvelle conversation\n/balance — solde de tokens\n/plans — offres avec les Stars Telegram ⭐\n/account — votre compte\n/paysupport — aide pour un paiement" + (user.telegramOnly ? "" : "\n/unlink — déconnecter ce compte Telegram")));
    return;
  }
  if (/^\/(plans|buy|upgrade|premium)(@\w+)?$/.test(text)) {
    await sendPlans(chatId, user);
    return;
  }
  if (/^\/account(@\w+)?$/.test(text)) {
    await reply(
      chatId,
      user.telegramOnly
        ? t(locale, `👤 Telegram account · plan ${String(user.plan).toUpperCase()}\n\nYour account lives here on Telegram. To also use the website, create an account at ${appUrl("/register")}, then connect it in Settings → App & connections → Telegram. Your conversations and your Stars plan move to it automatically.`, `👤 Compte Telegram · offre ${String(user.plan).toUpperCase()}\n\nVotre compte existe ici sur Telegram. Pour utiliser aussi le site, créez un compte sur ${appUrl("/register")}, puis reliez-le dans Paramètres → App et connexions → Telegram. Vos discussions et votre offre Stars y sont transférées automatiquement.`)
        : t(locale, `👤 Connected as ${user.name} · plan ${String(user.plan).toUpperCase()}\nManage your account: ${appUrl("/app/settings")}`, `👤 Connecté en tant que ${user.name} · offre ${String(user.plan).toUpperCase()}\nGérer votre compte : ${appUrl("/app/settings")}`)
    );
    return;
  }
  if (/^\/(paysupport|terms)(@\w+)?$/.test(text)) {
    await reply(chatId, t(locale, `💬 Payment help: write to ${env().APP_EMAIL} with your Telegram username and the payment date. Plans bought with Stars give the listed tokens for the listed period and are not renewed automatically. Terms: ${appUrl("/pricing")}`, `💬 Aide paiement : écrivez à ${env().APP_EMAIL} avec votre nom Telegram et la date du paiement. Les offres achetées en Stars donnent les tokens indiqués pour la durée indiquée et ne se renouvellent pas automatiquement. Conditions : ${appUrl("/pricing")}`));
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
    if (user.telegramOnly) {
      await reply(chatId, t(locale, "This account only exists on Telegram, so it cannot be disconnected. Use /account to move it to a website account.", "Ce compte n'existe que sur Telegram, il ne peut pas être déconnecté. Utilisez /account pour le transférer vers un compte du site."));
      return;
    }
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
  if (update?.pre_checkout_query) return handlePreCheckout(update.pre_checkout_query).catch((err) => logger.warn({ err: (err as Error).message }, "telegram pre-checkout failed"));
  if (update?.callback_query) return handleCallback(update.callback_query).catch((err) => logger.warn({ err: (err as Error).message }, "telegram callback failed"));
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
