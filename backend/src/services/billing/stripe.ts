import Stripe from "stripe";
import { env } from "../../config/env.js";
import { AppError, unavailable } from "../../lib/errors.js";
import { Payment, User, Subscription, WebhookEvent } from "../../models/index.js";
import { getPlan } from "../settings.js";
import { evaluatePromo, redeemPromo, reservePromo } from "./promo.js";
import { activateSubscription, grantPrepaidPlan, recordPayment, updateSubscriptionStatus } from "./subscriptions.js";
import { brlAmount } from "./fx.js";
import { logger } from "../../lib/logger.js";

let client: Stripe | null = null;

export function stripeConfigured() {
  return Boolean(env().STRIPE_SECRET_KEY);
}

export function stripe() {
  if (!stripeConfigured()) throw unavailable("stripe_not_configured", "Stripe is not configured");
  client ??= new Stripe(env().STRIPE_SECRET_KEY);
  return client;
}

export function setStripeClient(c: Stripe | null) {
  client = c;
}

export async function createStripeCheckout(user: any, planId: "pro" | "premium", promoCode?: string) {
  const plan = await getPlan(planId);
  const priceCents = Math.round(plan.priceUsd * 100);
  const promo = await evaluatePromo(promoCode, planId, priceCents);
  const s = stripe();
  let customer = user.stripeCustomerId as string | null;
  if (!customer) {
    const c = await s.customers.create({ email: user.email, name: user.name, metadata: { userId: String(user._id) } });
    customer = c.id;
    await User.updateOne({ _id: user._id }, { $set: { stripeCustomerId: customer } });
  }
  let discounts: Stripe.Checkout.SessionCreateParams.Discount[] | undefined;
  if (promo && promo.discountCents > 0) {
    const coupon = await s.coupons.create({
      duration: "once",
      ...(promo.promo.type === "percent" ? { percent_off: Math.min(100, promo.promo.value) } : { amount_off: promo.discountCents, currency: "usd" }),
      max_redemptions: 1,
      name: `OBSYDIA ${promo.promo.code}`,
      metadata: { promoCodeId: String(promo.promo._id) }
    });
    discounts = [{ coupon: coupon.id }];
  }
  const session = await s.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: String(user._id),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: priceCents,
          recurring: { interval: "month" },
          product_data: { name: `OBSYDIA AI ${planId === "pro" ? "Pro" : "Premium"}`, metadata: { plan: planId } }
        }
      }
    ],
    discounts,
    metadata: { userId: String(user._id), plan: planId, promoCodeId: promo ? String(promo.promo._id) : "" },
    subscription_data: { metadata: { userId: String(user._id), plan: planId, promoCodeId: promo ? String(promo.promo._id) : "" } },
    success_url: `${env().APP_URL}/app/billing?checkout=success&provider=stripe&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env().APP_URL}/pricing?checkout=cancelled`
  });
  if (promo) await reservePromo(promo.promo._id, user._id, planId, "stripe", session.id, promo.discountCents);
  return { url: session.url, id: session.id };
}

const priceCache = new Map<string, string>();

async function recurringPrice(planId: "pro" | "premium", priceCents: number) {
  const key = `obsydia_${planId}_usd_${priceCents}_month`;
  const cached = priceCache.get(key);
  if (cached) return cached;
  const s = stripe();
  const found = await s.prices.list({ lookup_keys: [key], active: true, limit: 1 });
  const id =
    found.data[0]?.id ??
    (
      await s.prices.create({
        currency: "usd",
        unit_amount: priceCents,
        recurring: { interval: "month" },
        lookup_key: key,
        transfer_lookup_key: true,
        product_data: { name: `OBSYDIA AI ${planId === "pro" ? "Pro" : "Premium"}`, metadata: { plan: planId } }
      })
    ).id;
  priceCache.set(key, id);
  return id;
}

let domainRegistered = false;

async function ensurePaymentDomain() {
  if (domainRegistered) return;
  domainRegistered = true;
  let host = "";
  try {
    host = new URL(env().APP_URL).hostname;
  } catch {
    return;
  }
  if (!host || host === "localhost" || /^[\d.]+$/.test(host) || !env().APP_URL.startsWith("https")) return;
  try {
    const s = stripe();
    const list = await s.paymentMethodDomains.list({ domain_name: host, limit: 1 });
    const domain = list.data[0] ?? (await s.paymentMethodDomains.create({ domain_name: host, enabled: true }));
    if (list.data[0]) await s.paymentMethodDomains.validate(domain.id).catch(() => undefined);
  } catch (err) {
    domainRegistered = false;
    logger.warn({ err: (err as Error).message }, "stripe payment method domain registration failed");
  }
}

export async function createStripeSubscriptionIntent(user: any, planId: "pro" | "premium", promoCode?: string) {
  const plan = await getPlan(planId);
  const priceCents = Math.round(plan.priceUsd * 100);
  const promo = await evaluatePromo(promoCode, planId, priceCents);
  const s = stripe();
  void ensurePaymentDomain();
  let customer = user.stripeCustomerId as string | null;
  if (!customer) {
    const c = await s.customers.create({ email: user.email, name: user.name, metadata: { userId: String(user._id) } });
    customer = c.id;
    await User.updateOne({ _id: user._id }, { $set: { stripeCustomerId: customer } });
  }
  const stale = await s.subscriptions.list({ customer, status: "incomplete", limit: 10 });
  for (const old of stale.data) {
    if (old.metadata?.userId === String(user._id)) await s.subscriptions.cancel(old.id).catch(() => undefined);
  }
  let discounts: Stripe.SubscriptionCreateParams.Discount[] | undefined;
  if (promo && promo.discountCents > 0) {
    const coupon = await s.coupons.create({
      duration: "once",
      ...(promo.promo.type === "percent" ? { percent_off: Math.min(100, promo.promo.value) } : { amount_off: promo.discountCents, currency: "usd" }),
      max_redemptions: 1,
      name: `OBSYDIA ${promo.promo.code}`,
      metadata: { promoCodeId: String(promo.promo._id) }
    });
    discounts = [{ coupon: coupon.id }];
  }
  const metadata = { userId: String(user._id), plan: planId, promoCodeId: promo ? String(promo.promo._id) : "" };
  const sub: any = await s.subscriptions.create({
    customer,
    items: [{ price: await recurringPrice(planId, priceCents) }],
    discounts,
    metadata,
    payment_behavior: "default_incomplete",
    payment_settings: { save_default_payment_method: "on_subscription" },
    expand: ["latest_invoice.confirmation_secret", "latest_invoice.payment_intent"]
  });
  if (promo) await reservePromo(promo.promo._id, user._id, planId, "stripe", sub.id, promo.discountCents);
  const invoice = sub.latest_invoice;
  const clientSecret: string | null = invoice?.confirmation_secret?.client_secret ?? invoice?.payment_intent?.client_secret ?? null;
  if (!clientSecret || sub.status === "active" || sub.status === "trialing") {
    await syncFromSubscription(sub.id, sub.id);
    return { subscriptionId: sub.id, clientSecret: null, active: sub.status === "active" || sub.status === "trialing", amountCents: invoice?.amount_due ?? 0 };
  }
  return { subscriptionId: sub.id, clientSecret, active: false, amountCents: invoice?.amount_due ?? priceCents };
}

export async function confirmStripeSubscription(user: any, subId: string) {
  const sub: any = await stripe().subscriptions.retrieve(subId);
  if (sub.metadata?.userId !== String(user._id)) throw new AppError(403, "forbidden");
  if (sub.status === "active" || sub.status === "trialing") {
    await syncFromSubscription(sub.id, sub.id);
    return true;
  }
  return false;
}

export function brlMethods() {
  return env()
    .STRIPE_BRL_METHODS.split(",")
    .map((m) => m.trim().toLowerCase())
    .filter((m): m is "pix" | "boleto" => m === "pix" || m === "boleto");
}

export function brlAvailable() {
  const e = env();
  return Boolean(stripeConfigured() && e.STRIPE_PUBLISHABLE_KEY && e.STRIPE_BRL_ENABLED && brlMethods().length);
}

export async function brlQuote(planId: "pro" | "premium", promoCode?: string) {
  if (!brlAvailable()) throw unavailable("brl_unavailable", "Pix and Boleto are not available");
  const plan = await getPlan(planId);
  const priceCents = Math.round(plan.priceUsd * 100);
  const promo = await evaluatePromo(promoCode, planId, priceCents);
  const usdCents = promo ? promo.finalCents : priceCents;
  const fx = await brlAmount(usdCents);
  return { plan: planId, usdCents, ...fx, days: env().STRIPE_BRL_DAYS, methods: brlMethods(), promo };
}

export async function createBrlPayment(user: any, planId: "pro" | "premium", promoCode?: string) {
  const quote = await brlQuote(planId, promoCode);
  if (quote.brlCents < 50) throw new AppError(400, "amount_too_small", "The amount is too small for Pix or Boleto");
  const methods = quote.brlCents < 500 ? quote.methods.filter((m) => m !== "boleto") : quote.methods;
  if (!methods.length) throw new AppError(400, "amount_too_small", "The amount is too small for Boleto");
  const s = stripe();
  let customer = user.stripeCustomerId as string | null;
  if (!customer) {
    const c = await s.customers.create({ email: user.email, name: user.name, metadata: { userId: String(user._id) } });
    customer = c.id;
    await User.updateOne({ _id: user._id }, { $set: { stripeCustomerId: customer } });
  }
  const pi = await s.paymentIntents.create({
    amount: quote.brlCents,
    currency: "brl",
    customer,
    payment_method_types: methods,
    payment_method_options: { ...(methods.includes("boleto") ? { boleto: { expires_after_days: 3 } } : {}), ...(methods.includes("pix") ? { pix: { expires_after_seconds: 3600 } } : {}) },
    description: `OBSYDIA AI ${planId === "pro" ? "Pro" : "Premium"} · ${quote.days} days`,
    metadata: { kind: "brl_pass", userId: String(user._id), plan: planId, usdCents: String(quote.usdCents), rate: String(quote.rate), days: String(quote.days), promoCodeId: quote.promo ? String(quote.promo.promo._id) : "" }
  });
  if (quote.promo) await reservePromo(quote.promo.promo._id, user._id, planId, "stripe", pi.id, quote.promo.discountCents);
  return { paymentIntentId: pi.id, clientSecret: pi.client_secret, amountBrlCents: quote.brlCents, rate: quote.rate, days: quote.days, methods };
}

export async function applyBrlPayment(pi: any) {
  if (pi?.metadata?.kind !== "brl_pass" || pi.status !== "succeeded" || pi.currency !== "brl") return null;
  const plan = pi.metadata.plan;
  if (plan !== "pro" && plan !== "premium") return null;
  if (await Payment.exists({ provider: "stripe", providerPaymentId: pi.id })) return { duplicate: true };
  const user = await User.findById(pi.metadata.userId);
  if (!user) return null;
  try {
    await WebhookEvent.create({ provider: "stripe", eventId: `brl-apply:${pi.id}`, type: "brl_pass", processedAt: new Date() });
  } catch (err: any) {
    if (err?.code === 11000) return { duplicate: true };
    throw err;
  }
  const subId = `brl:${String(user._id)}`;
  const days = Number(pi.metadata.days) || env().STRIPE_BRL_DAYS;
  const granted = await grantPrepaidPlan({ userId: user._id, plan, provider: "stripe", providerSubscriptionId: subId, days });
  const method = pi.payment_method_types?.length === 1 ? pi.payment_method_types[0] : pi.latest_charge?.payment_method_details?.type || "pix/boleto";
  await recordPayment({
    userId: user._id,
    provider: "stripe",
    providerPaymentId: pi.id,
    amountCents: pi.amount_received ?? pi.amount,
    currency: "brl",
    status: "succeeded",
    plan,
    description: `${String(method).toUpperCase()} · ${days} days · 1 USD = ${pi.metadata.rate} BRL`,
    subscriptionRef: subId
  });
  await redeemPromo(pi.id);
  logger.info({ userId: String(user._id), plan, amount: pi.amount }, "brl payment applied");
  return granted;
}

export async function confirmBrlPayment(user: any, piId: string) {
  const pi: any = await stripe().paymentIntents.retrieve(piId);
  if (pi.metadata?.userId !== String(user._id)) throw new AppError(403, "forbidden");
  if (pi.status === "succeeded") {
    await applyBrlPayment(pi);
    return { active: true, status: pi.status };
  }
  return { active: false, status: pi.status };
}

function periodEnd(sub: any): Date | null {
  const ts = sub?.current_period_end ?? sub?.items?.data?.[0]?.current_period_end;
  return ts ? new Date(ts * 1000) : null;
}

async function syncFromSubscription(subId: string, promoRef?: string) {
  const s = stripe();
  const sub: any = await s.subscriptions.retrieve(subId);
  const userId = sub.metadata?.userId;
  const plan = sub.metadata?.plan;
  if (!userId || (plan !== "pro" && plan !== "premium")) {
    logger.warn({ subId }, "stripe subscription without OBSYDIA metadata");
    return;
  }
  if (sub.status === "active" || sub.status === "trialing") {
    await activateSubscription({ userId, plan, provider: "stripe", providerSubscriptionId: sub.id, currentPeriodEnd: periodEnd(sub), promoCodeId: sub.metadata?.promoCodeId || null });
    if (promoRef) await redeemPromo(promoRef);
    if (sub.cancel_at_period_end) await updateSubscriptionStatus("stripe", sub.id, "active", { cancelAtPeriodEnd: true });
  } else if (sub.status === "past_due" || sub.status === "unpaid") {
    await updateSubscriptionStatus("stripe", sub.id, "past_due");
  } else if (sub.status === "canceled" || sub.status === "incomplete_expired") {
    await updateSubscriptionStatus("stripe", sub.id, "canceled");
  }
}

export async function handleStripeWebhook(rawBody: Buffer, signature: string | undefined) {
  const e = env();
  if (!e.STRIPE_WEBHOOK_SECRET) throw unavailable("stripe_not_configured");
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(rawBody, signature || "", e.STRIPE_WEBHOOK_SECRET);
  } catch {
    throw new AppError(400, "invalid_signature", "Webhook signature verification failed");
  }
  try {
    await WebhookEvent.create({ provider: "stripe", eventId: event.id, type: event.type });
  } catch (err: any) {
    if (err?.code === 11000) {
      const existing = await WebhookEvent.findOne({ provider: "stripe", eventId: event.id }).lean<any>();
      if (existing?.processedAt) return { duplicate: true };
    } else throw err;
  }
  try {
    await processStripeEvent(event);
    await WebhookEvent.updateOne({ provider: "stripe", eventId: event.id }, { $set: { processedAt: new Date(), error: null } });
  } catch (err) {
    await WebhookEvent.updateOne({ provider: "stripe", eventId: event.id }, { $set: { error: (err as Error).message.slice(0, 300) } });
    throw err;
  }
  return { received: true };
}

async function processStripeEvent(event: Stripe.Event) {
  const obj: any = event.data.object;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      if (obj.mode === "subscription" && obj.subscription && (obj.payment_status === "paid" || obj.payment_status === "no_payment_required")) {
        await syncFromSubscription(String(obj.subscription), obj.id);
      }
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
      await syncFromSubscription(obj.id, obj.metadata?.promoCodeId ? obj.id : undefined);
      break;
    case "payment_intent.succeeded":
      if (obj.metadata?.kind === "brl_pass") await applyBrlPayment(obj);
      break;
    case "customer.subscription.deleted":
      await updateSubscriptionStatus("stripe", obj.id, "canceled");
      break;
    case "invoice.paid":
    case "invoice.payment_succeeded": {
      const subId = obj.subscription || obj.parent?.subscription_details?.subscription;
      const userId = obj.subscription_details?.metadata?.userId || obj.parent?.subscription_details?.metadata?.userId || (subId ? (await Subscription.findOne({ provider: "stripe", providerSubscriptionId: subId }).lean<any>())?.userId : null);
      if (userId) {
        await recordPayment({ userId, provider: "stripe", providerPaymentId: obj.id, amountCents: obj.amount_paid ?? 0, currency: obj.currency || "usd", status: "succeeded", description: "Subscription invoice", subscriptionRef: subId || null });
      }
      if (subId) await syncFromSubscription(String(subId));
      break;
    }
    case "invoice.payment_failed": {
      const subId = obj.subscription || obj.parent?.subscription_details?.subscription;
      const sub = subId ? await Subscription.findOne({ provider: "stripe", providerSubscriptionId: subId }).lean<any>() : null;
      if (sub) {
        await recordPayment({ userId: sub.userId, provider: "stripe", providerPaymentId: obj.id, amountCents: obj.amount_due ?? 0, currency: obj.currency || "usd", status: "failed", description: "Failed subscription invoice", subscriptionRef: subId });
        await updateSubscriptionStatus("stripe", subId, "past_due");
      }
      break;
    }
    case "charge.refunded": {
      const ref = obj.invoice || obj.payment_intent;
      if (ref) {
        const full = obj.amount_refunded >= obj.amount;
        await Payment.updateOne({ provider: "stripe", providerPaymentId: ref }, { $set: { status: full ? "refunded" : "partially_refunded", refundedCents: obj.amount_refunded } });
      }
      break;
    }
    default:
      break;
  }
}

export async function cancelStripeSubscription(subId: string) {
  const sub: any = await stripe().subscriptions.update(subId, { cancel_at_period_end: true });
  await updateSubscriptionStatus("stripe", subId, "active", { cancelAtPeriodEnd: true, currentPeriodEnd: periodEnd(sub) });
}

export async function resumeStripeSubscription(subId: string) {
  await stripe().subscriptions.update(subId, { cancel_at_period_end: false });
  await updateSubscriptionStatus("stripe", subId, "active", { cancelAtPeriodEnd: false });
}

export async function confirmStripeSession(user: any, sessionId: string) {
  const session: any = await stripe().checkout.sessions.retrieve(sessionId);
  if (session.client_reference_id !== String(user._id)) throw new AppError(403, "forbidden");
  if (session.status === "complete" && session.subscription && (session.payment_status === "paid" || session.payment_status === "no_payment_required")) {
    await syncFromSubscription(String(session.subscription), session.id);
    return true;
  }
  return false;
}
