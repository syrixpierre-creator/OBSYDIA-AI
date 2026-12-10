import { Router } from "express";
import { z } from "zod";
import { requireVerified } from "../middleware/auth.js";
import { body } from "../lib/validate.js";
import { limiter } from "../lib/rateLimit.js";
import { PushSubscription } from "../models/index.js";
import { pushToUser, vapidKeys } from "../services/push.js";

export const pushRouter = Router();

pushRouter.get("/key", async (_req, res) => {
  res.json({ publicKey: (await vapidKeys()).publicKey });
});

pushRouter.use(requireVerified);

const subLimiter = limiter("push-sub", { windowMs: 60_000, limit: 20, keyGenerator: (req) => String((req as any).user?._id) });

const subscription = z.object({
  endpoint: z.string().url().max(2000).refine((u) => u.startsWith("https://"), "must be https"),
  keys: z.object({ p256dh: z.string().min(10).max(300), auth: z.string().min(4).max(100) })
});

pushRouter.post("/subscribe", subLimiter, async (req, res) => {
  const input = body(req, subscription);
  await PushSubscription.updateOne(
    { endpoint: input.endpoint },
    { $set: { userId: req.user._id, keys: input.keys, userAgent: String(req.get("user-agent") || "").slice(0, 300), failures: 0 } },
    { upsert: true }
  );
  const count = await PushSubscription.countDocuments({ userId: req.user._id });
  if (count > 10) {
    const old = await PushSubscription.find({ userId: req.user._id }).sort({ updatedAt: 1 }).limit(count - 10).select("_id").lean<any[]>();
    await PushSubscription.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }
  res.status(201).json({ ok: true });
});

pushRouter.post("/unsubscribe", async (req, res) => {
  const input = body(req, z.object({ endpoint: z.string().max(2000) }));
  await PushSubscription.deleteOne({ endpoint: input.endpoint, userId: req.user._id });
  res.json({ ok: true });
});

pushRouter.get("/status", async (req, res) => {
  res.json({ devices: await PushSubscription.countDocuments({ userId: req.user._id }) });
});

pushRouter.post("/test", subLimiter, async (req, res) => {
  const r = await pushToUser(req.user._id, { title: "OBSYDIA AI", body: req.user.locale === "fr" ? "Les notifications fonctionnent ✅" : "Notifications are working ✅", url: "/app", tag: "test" });
  res.json(r);
});
