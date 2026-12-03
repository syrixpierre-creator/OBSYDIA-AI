import { env } from "../config/env.js";
import { Announcement, User } from "../models/index.js";
import { sendEmail } from "../lib/mailer.js";
import { logger } from "../lib/logger.js";

export function audienceFilter(audience: string) {
  const base: Record<string, unknown> = { status: "active", emailVerified: true };
  if (audience !== "all") base.plan = audience;
  return base;
}

const running = new Set<string>();

export function emailJobRunning(id: string) {
  return running.has(id);
}

export async function sendAnnouncementEmails(id: string, delayMs = 400) {
  if (running.has(id)) return;
  running.add(id);
  try {
    const a = await Announcement.findById(id).lean<any>();
    if (!a) return;
    const filter = audienceFilter(a.audience);
    const total = await User.countDocuments(filter);
    await Announcement.updateOne({ _id: id }, { $set: { "email.state": "sending", "email.total": total, "email.sent": 0, "email.failed": 0 } });
    const url = a.linkUrl || `${env().APP_URL}/app`;
    let sent = 0;
    let failed = 0;
    const cursor = User.find(filter).select("email locale").lean().cursor();
    for await (const u of cursor as AsyncIterable<any>) {
      const ok = await sendEmail(u.email, "announcement", u.locale === "fr" ? "fr" : "en", {
        title: a.title,
        message: a.body || a.title,
        cta: a.linkLabel || (a.linkUrl ? "Open" : env().APP_NAME),
        url
      });
      if (ok) sent++;
      else failed++;
      if ((sent + failed) % 10 === 0) await Announcement.updateOne({ _id: id }, { $set: { "email.sent": sent, "email.failed": failed } });
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    }
    await Announcement.updateOne({ _id: id }, { $set: { "email.sent": sent, "email.failed": failed, "email.state": failed && !sent ? "failed" : "done" } });
  } catch (err) {
    logger.error({ err: (err as Error).message }, "announcement email job failed");
    await Announcement.updateOne({ _id: id }, { $set: { "email.state": "failed" } }).catch(() => undefined);
  } finally {
    running.delete(id);
  }
}
