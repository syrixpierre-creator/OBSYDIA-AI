import * as webpush from "web-push";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { DailyStreak, PushSubscription } from "../models/index.js";
import { readSettingRaw, writeSetting } from "./settings.js";
import { dayKey } from "./rewards.js";

let keys: { publicKey: string; privateKey: string } | null = null;

export async function vapidKeys() {
  if (keys) return keys;
  const e = env();
  if (e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY) {
    keys = { publicKey: e.VAPID_PUBLIC_KEY, privateKey: e.VAPID_PRIVATE_KEY };
    return keys;
  }
  const stored = await readSettingRaw<{ publicKey: string; privateKey: string }>("vapid");
  if (stored?.publicKey && stored.privateKey) {
    keys = stored;
    return keys;
  }
  const generated = webpush.generateVAPIDKeys();
  await writeSetting("vapid", generated);
  keys = generated;
  return keys;
}

export function resetVapidCache() {
  keys = null;
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

type Sender = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, body: string, options: any) => Promise<unknown>;

let sender: Sender = (sub, body, options) => webpush.sendNotification(sub, body, options);

export function setPushSender(fn: Sender | null) {
  sender = fn || ((sub, body, options) => webpush.sendNotification(sub, body, options));
}

export async function sendToSubscriptions(subs: any[], payload: PushPayload) {
  if (!subs.length) return { sent: 0, removed: 0 };
  const k = await vapidKeys();
  const e = env();
  const subject = e.VAPID_SUBJECT || `mailto:${e.APP_EMAIL}`;
  const body = JSON.stringify({ ...payload, url: payload.url || "/app" });
  let sent = 0;
  let removed = 0;
  for (const s of subs) {
    try {
      await sender({ endpoint: s.endpoint, keys: s.keys }, body, { vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 86400, timeout: 10_000 });
      sent++;
      await PushSubscription.updateOne({ _id: s._id }, { $set: { failures: 0, lastSuccessAt: new Date() } });
    } catch (err: any) {
      const code = err?.statusCode;
      if (code === 404 || code === 410 || code === 403) {
        removed++;
        await PushSubscription.deleteOne({ _id: s._id });
      } else {
        const r = await PushSubscription.findOneAndUpdate({ _id: s._id }, { $inc: { failures: 1 } }, { new: true }).lean<any>();
        if (r && r.failures >= 10) await PushSubscription.deleteOne({ _id: s._id });
        logger.warn({ status: code, err: String(err?.message || err).slice(0, 200) }, "push delivery failed");
      }
    }
  }
  return { sent, removed };
}

export async function pushToUser(userId: unknown, payload: PushPayload) {
  const subs = await PushSubscription.find({ userId }).lean<any[]>();
  return sendToSubscriptions(subs, payload);
}

export async function pushToUsers(userIds: unknown[], payload: PushPayload) {
  let sent = 0;
  for (let i = 0; i < userIds.length; i += 500) {
    const subs = await PushSubscription.find({ userId: { $in: userIds.slice(i, i + 500) } }).lean<any[]>();
    sent += (await sendToSubscriptions(subs, payload)).sent;
  }
  return sent;
}

export async function sendStreakReminders(now = new Date()) {
  if (now.getUTCHours() < 16) return 0;
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getTime() - 86400_000));
  const userIds = await PushSubscription.distinct("userId");
  if (!userIds.length) return 0;
  const due = await DailyStreak.find({ userId: { $in: userIds }, lastClaimDay: yesterday, lastReminderDay: { $ne: today }, current: { $gte: 2 } }).limit(2000).lean<any[]>();
  let sent = 0;
  for (const s of due) {
    const r = await DailyStreak.updateOne({ _id: s._id, lastReminderDay: { $ne: today } }, { $set: { lastReminderDay: today } });
    if (!r.modifiedCount) continue;
    sent += (
      await pushToUser(s.userId, {
        title: `🔥 ${s.current}-day streak`,
        body: "Claim today's bonus tokens before midnight (UTC) to keep your streak.",
        url: "/app/rewards",
        tag: "streak"
      })
    ).sent;
  }
  return sent;
}
