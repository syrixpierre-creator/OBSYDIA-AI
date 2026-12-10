import express, { Router } from "express";
import { requireVerified } from "../middleware/auth.js";
import { safeEqual } from "../lib/crypto.js";
import { limiter } from "../lib/rateLimit.js";
import { AppError } from "../lib/errors.js";
import { TelegramLink } from "../models/index.js";
import { botUsername, createLinkCode, enqueueUpdate, telegramEnabled, telegramSecret } from "../services/telegram.js";

export const telegramWebhookRouter = Router();

telegramWebhookRouter.post("/", express.json({ limit: "1mb" }), (req, res) => {
  const header = String(req.get("x-telegram-bot-api-secret-token") || "");
  if (!telegramEnabled() || !safeEqual(header, telegramSecret())) {
    res.status(401).end();
    return;
  }
  res.json({ ok: true });
  void enqueueUpdate(req.body);
});

export const telegramRouter = Router();
telegramRouter.use(requireVerified);

const linkLimiter = limiter("telegram-link", { windowMs: 60_000, limit: 10, keyGenerator: (req) => String((req as any).user?._id) });

telegramRouter.get("/", async (req, res) => {
  const link = await TelegramLink.findOne({ userId: req.user._id }).lean<any>();
  const username = await botUsername();
  res.json({ enabled: telegramEnabled(), botUsername: username, botUrl: username ? `https://t.me/${username}` : null, linked: Boolean(link), telegramUsername: link?.username || null, linkedAt: link?.linkedAt || null });
});

telegramRouter.post("/link", linkLimiter, async (req, res) => {
  if (!telegramEnabled()) throw new AppError(503, "telegram_unavailable", "The Telegram bot is not configured on this server");
  res.json(await createLinkCode(req.user._id));
});

telegramRouter.delete("/link", async (req, res) => {
  await TelegramLink.deleteOne({ userId: req.user._id });
  res.json({ ok: true });
});
