import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { normalizeEmail } from "../lib/validate.js";
import { Conversation, Message, Payment, Subscription, TelegramLink, User } from "../models/index.js";
import { activateSubscription, recordPayment } from "./billing/subscriptions.js";
import { getPlan } from "./settings.js";
import { applyPlanToBalance, ensureBalance } from "./tokens.js";
import { uniqueReferralCode } from "./users.js";

export type StarsPlan = "pro" | "premium";
export const STARS_PLANS: StarsPlan[] = ["pro", "premium"];

export function starsEnabled() {
  return env().TELEGRAM_STARS_ENABLED;
}

export function starsPrice(plan: StarsPlan) {
  return plan === "pro" ? env().TELEGRAM_STARS_PRO : env().TELEGRAM_STARS_PREMIUM;
}

export function guestEmail(telegramUserId: string) {
  return `tg${telegramUserId}@telegram.invalid`;
}

export async function findOrCreateGuest(from: { id: number | string; first_name?: string; last_name?: string; username?: string }, lang: "en" | "fr") {
  const telegramUserId = String(from.id);
  const existing = await User.findOne({ telegramUserId });
  if (existing) return existing;
  const email = guestEmail(telegramUserId);
  const name = [from.first_name, from.last_name].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 80) || (from.username ? `@${from.username}` : "Telegram user");
  try {
    const user = await User.create({
      email,
      normalizedEmail: normalizeEmail(email),
      name: name.length >= 2 ? name : `${name} TG`,
      locale: lang,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      telegramOnly: true,
      telegramUserId,
      referralCode: await uniqueReferralCode()
    });
    await ensureBalance(user._id);
    return user;
  } catch (err) {
    if ((err as any)?.code === 11000) return User.findOne({ telegramUserId });
    throw err;
  }
}

export function invoicePayload(plan: StarsPlan, userId: unknown) {
  return `obs:${plan}:${String(userId)}`;
}

export function parsePayload(payload: string) {
  const m = String(payload || "").match(/^obs:(pro|premium):([a-f0-9]{24})$/);
  return m ? { plan: m[1] as StarsPlan, userId: m[2]! } : null;
}

export async function planSummary(plan: StarsPlan) {
  const p = await getPlan(plan);
  return { tokens: p.tokenLimit, hours: p.resetHours, priceUsd: p.priceUsd };
}

export async function invoiceFor(plan: StarsPlan, userId: unknown, locale: string) {
  const s = await planSummary(plan);
  const days = env().TELEGRAM_PLAN_DAYS;
  const fr = locale === "fr";
  const tokens = new Intl.NumberFormat(fr ? "fr-FR" : "en-US").format(s.tokens);
  const label = plan === "pro" ? "Pro" : "Premium";
  return {
    title: `OBSYDIA AI ${label}`,
    description: fr
      ? `${tokens} tokens toutes les ${s.hours} h pendant ${days} jours. Utilisable sur Telegram et sur le site.`
      : `${tokens} tokens every ${s.hours} h for ${days} days. Works on Telegram and on the website.`,
    payload: invoicePayload(plan, userId),
    currency: "XTR",
    prices: [{ label: `${label} · ${days} ${fr ? "jours" : "days"}`, amount: starsPrice(plan) }]
  };
}

export async function validateCheckout(query: { from?: { id: number | string }; currency?: string; total_amount?: number; invoice_payload?: string }) {
  if (!starsEnabled()) return "stars_disabled";
  const p = parsePayload(String(query.invoice_payload || ""));
  if (!p) return "invalid_payload";
  if (query.currency !== "XTR" || Number(query.total_amount) !== starsPrice(p.plan)) return "price_changed";
  const user = await User.findById(p.userId).lean<any>();
  if (!user || user.status !== "active") return "account_inactive";
  const link = await TelegramLink.findOne({ userId: user._id }).lean<any>();
  if (!link || String(link.chatId) !== String(query.from?.id)) return "account_mismatch";
  if (user.plan === "custom") return "custom_plan";
  return null;
}

function usdCents(plan: StarsPlan, stars: number) {
  const base = plan === "pro" ? 199 : 500;
  return Math.round((base * stars) / Math.max(1, starsPrice(plan)));
}

export async function applyStarsPayment(payment: { currency?: string; total_amount?: number; invoice_payload?: string; telegram_payment_charge_id?: string }, chatId: string) {
  const p = parsePayload(String(payment.invoice_payload || ""));
  const charge = String(payment.telegram_payment_charge_id || "");
  if (!p || !charge || payment.currency !== "XTR") return null;
  if (await Payment.exists({ provider: "telegram", providerPaymentId: charge })) return null;
  const user = await User.findById(p.userId);
  if (!user) return null;
  const subId = `tg:${String(user._id)}`;
  const current = await Subscription.findOne({ provider: "telegram", providerSubscriptionId: subId }).lean<any>();
  const now = Date.now();
  const days = env().TELEGRAM_PLAN_DAYS * 86400_000;
  const extend = current && current.status === "active" && current.plan === p.plan && current.currentPeriodEnd && new Date(current.currentPeriodEnd).getTime() > now;
  const end = new Date((extend ? new Date(current.currentPeriodEnd).getTime() : now) + days);
  await activateSubscription({ userId: user._id, plan: p.plan, provider: "telegram", providerSubscriptionId: subId, currentPeriodEnd: end });
  await Subscription.updateOne({ provider: "telegram", providerSubscriptionId: subId }, { $set: { cancelAtPeriodEnd: true } });
  await User.updateOne({ _id: user._id, plan: p.plan }, { $set: { planExpiresAt: end } });
  await recordPayment({
    userId: user._id,
    provider: "telegram",
    providerPaymentId: charge,
    amountCents: usdCents(p.plan, Number(payment.total_amount) || 0),
    currency: "usd",
    status: "succeeded",
    plan: p.plan,
    description: `Telegram Stars · ${Number(payment.total_amount) || 0} XTR · chat ${chatId}`,
    subscriptionRef: subId
  });
  logger.info({ userId: String(user._id), plan: p.plan, stars: payment.total_amount }, "telegram stars payment applied");
  return { plan: p.plan, periodEnd: end, extended: Boolean(extend) };
}

export async function mergeGuestInto(guestId: unknown, realId: unknown) {
  if (String(guestId) === String(realId)) return;
  const guest = await User.findById(guestId);
  const real = await User.findById(realId);
  if (!guest || !real || !guest.telegramOnly) return;
  await Conversation.updateMany({ userId: guest._id }, { $set: { userId: real._id } });
  await Message.updateMany({ userId: guest._id }, { $set: { userId: real._id } });
  const sub = await Subscription.findOne({ provider: "telegram", providerSubscriptionId: `tg:${String(guest._id)}`, status: "active", currentPeriodEnd: { $gt: new Date() } }).lean<any>();
  const rank: Record<string, number> = { free: 0, pro: 1, premium: 2, custom: 3 };
  if (sub && (rank[sub.plan] ?? 0) > (rank[real.plan] ?? 0)) {
    await Subscription.updateOne({ _id: sub._id }, { $set: { status: "canceled", canceledAt: new Date() } });
    await activateSubscription({ userId: real._id, plan: sub.plan, provider: "telegram", providerSubscriptionId: `tg:${String(real._id)}`, currentPeriodEnd: sub.currentPeriodEnd });
    await Subscription.updateOne({ provider: "telegram", providerSubscriptionId: `tg:${String(real._id)}` }, { $set: { cancelAtPeriodEnd: true } });
  }
  await Payment.updateMany({ userId: guest._id, provider: "telegram" }, { $set: { userId: real._id } });
  guest.status = "suspended";
  guest.suspendedReason = "merged_into_account";
  guest.plan = "free";
  guest.planExpiresAt = null;
  guest.telegramUserId = null;
  await guest.save();
  await applyPlanToBalance(guest._id, "free", true);
}
