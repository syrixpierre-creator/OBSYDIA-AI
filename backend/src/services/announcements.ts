import { env, isProd } from "../config/env.js";
import { Announcement, AnnouncementDelivery, User } from "../models/index.js";
import { mailConfigured, sendEmail } from "../lib/mailer.js";
import { logger } from "../lib/logger.js";

export function audienceFilter(audience: string) {
  const base: Record<string, unknown> = { status: "active", emailVerified: true, telegramOnly: { $ne: true } };
  if (audience !== "all") base.plan = audience;
  return base;
}

const running = new Set<string>();

export function emailJobRunning(id: string) {
  return running.has(id);
}

function startOfUtcDay() {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

export async function sentToday() {
  return AnnouncementDelivery.countDocuments({ status: "sent", sentAt: { $gte: startOfUtcDay() } });
}

async function refreshCounters(id: unknown) {
  const [sent, failed] = await Promise.all([
    AnnouncementDelivery.countDocuments({ announcementId: id, status: "sent" }),
    AnnouncementDelivery.countDocuments({ announcementId: id, status: "failed" })
  ]);
  await Announcement.updateOne({ _id: id }, { $set: { "email.sent": sent, "email.failed": failed } });
  return { sent, failed };
}

export async function sendAnnouncementEmails(id: string, delayMs = 400) {
  if (running.has(id)) return;
  running.add(id);
  try {
    const a = await Announcement.findById(id).lean<any>();
    if (!a || !a.email?.requested) return;
    if (isProd() && !mailConfigured()) {
      await Announcement.updateOne({ _id: id }, { $set: { "email.state": "no_smtp" } });
      return;
    }
    const e = env();
    const filter = audienceFilter(a.audience);
    const total = await User.countDocuments(filter);
    await Announcement.updateOne({ _id: id }, { $set: { "email.state": "sending", "email.total": total } });
    const url = a.linkUrl ? (a.linkUrl.startsWith("/") ? `${e.APP_URL}${a.linkUrl}` : a.linkUrl) : `${e.APP_URL}/app`;
    const done = new Set(
      (await AnnouncementDelivery.find({ announcementId: id, $or: [{ status: "sent" }, { attempts: { $gte: e.ANNOUNCEMENT_EMAIL_MAX_ATTEMPTS } }] }).select("userId").lean<any[]>()).map((d) =>
        String(d.userId)
      )
    );
    let today = await sentToday();
    let processed = 0;
    const cursor = User.find(filter).select("email locale").lean().cursor();
    for await (const u of cursor as AsyncIterable<any>) {
      if (done.has(String(u._id))) continue;
      if (e.ANNOUNCEMENT_EMAIL_DAILY_LIMIT > 0 && today >= e.ANNOUNCEMENT_EMAIL_DAILY_LIMIT) {
        await refreshCounters(id);
        await Announcement.updateOne({ _id: id }, { $set: { "email.state": "paused" } });
        return;
      }
      const ok = await sendEmail(u.email, "announcement", u.locale === "fr" ? "fr" : "en", {
        title: a.title,
        message: a.body || a.title,
        cta: a.linkLabel || (a.linkUrl ? "Open" : e.APP_NAME),
        url
      });
      await AnnouncementDelivery.updateOne(
        { announcementId: id, userId: u._id },
        { $set: { status: ok ? "sent" : "failed", sentAt: ok ? new Date() : null }, $inc: { attempts: 1 } },
        { upsert: true }
      );
      if (ok) today++;
      processed++;
      if (processed % 10 === 0) await refreshCounters(id);
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    }
    const { sent, failed } = await refreshCounters(id);
    const retryable = await AnnouncementDelivery.countDocuments({ announcementId: id, status: "failed", attempts: { $lt: e.ANNOUNCEMENT_EMAIL_MAX_ATTEMPTS } });
    const state = retryable > 0 ? "paused" : failed && !sent ? "failed" : "done";
    await Announcement.updateOne({ _id: id }, { $set: { "email.state": state } });
  } catch (err) {
    logger.error({ err: (err as Error).message }, "announcement email job failed");
    await Announcement.updateOne({ _id: id }, { $set: { "email.state": "paused" } }).catch(() => undefined);
  } finally {
    running.delete(id);
  }
}

export async function resumePendingAnnouncementEmails() {
  const pending = await Announcement.find({ "email.requested": true, "email.state": { $in: ["queued", "sending", "paused"] } })
    .sort({ createdAt: 1 })
    .select("_id")
    .lean<any[]>();
  for (const p of pending) await sendAnnouncementEmails(String(p._id));
}

export async function pushAnnouncement(id: string) {
  const a = await Announcement.findById(id).lean<any>();
  if (!a || !a.active) return 0;
  const { pushToUsers } = await import("./push.js");
  const { PushSubscription } = await import("../models/index.js");
  const subscribed = await PushSubscription.distinct("userId");
  if (!subscribed.length) return 0;
  const users = await User.find({ ...audienceFilter(a.audience), _id: { $in: subscribed } }).select("_id").lean<any[]>();
  return pushToUsers(users.map((u) => u._id), { title: a.title, body: String(a.body).slice(0, 180), url: a.linkUrl && a.linkUrl.startsWith("/") ? a.linkUrl : "/app", tag: `announcement-${id}` });
}
