import { Router } from "express";
import { Announcement, AnnouncementDismissal } from "../models/index.js";
import { requireVerified } from "../middleware/auth.js";
import { objectId, parse } from "../lib/validate.js";
import { notFound } from "../lib/errors.js";

export const announcementsRouter = Router();
announcementsRouter.use(requireVerified);

export function presentAnnouncement(a: any) {
  return {
    id: String(a._id),
    title: a.title,
    body: a.body,
    level: a.level,
    linkUrl: a.linkUrl || null,
    linkLabel: a.linkLabel || null,
    createdAt: a.createdAt
  };
}

announcementsRouter.get("/", async (req, res) => {
  const now = new Date();
  const dismissed = await AnnouncementDismissal.find({ userId: req.user._id }).select("announcementId").lean<any[]>();
  const items = await Announcement.find({
    active: true,
    audience: { $in: ["all", req.user.plan] },
    _id: { $nin: dismissed.map((d) => d.announcementId) },
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    createdAt: { $gte: new Date(now.getTime() - 90 * 86400_000) }
  })
    .sort({ createdAt: -1 })
    .limit(5)
    .lean<any[]>();
  res.json({ announcements: items.map(presentAnnouncement) });
});

announcementsRouter.post("/:id/dismiss", async (req, res) => {
  const id = parse(objectId, String(req.params.id));
  if (!(await Announcement.exists({ _id: id }))) throw notFound("announcement_not_found");
  await AnnouncementDismissal.updateOne({ userId: req.user._id, announcementId: id }, { $setOnInsert: { userId: req.user._id, announcementId: id } }, { upsert: true });
  res.json({ ok: true });
});
