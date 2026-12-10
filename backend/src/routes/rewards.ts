import { Router } from "express";
import { requireVerified } from "../middleware/auth.js";
import { limiter } from "../lib/rateLimit.js";
import { claimDaily, leaderboard, rewardsStatus } from "../services/rewards.js";

export const rewardsRouter = Router();
rewardsRouter.use(requireVerified);

const claimLimiter = limiter("rewards-claim", { windowMs: 60_000, limit: 10, keyGenerator: (req) => String((req as any).user?._id) });

let board: { at: number; value: Awaited<ReturnType<typeof leaderboard>> } | null = null;

rewardsRouter.get("/", async (req, res) => {
  res.json(await rewardsStatus(req.user._id));
});

rewardsRouter.post("/claim", claimLimiter, async (req, res) => {
  const out = await claimDaily(req.user._id);
  res.json({ ...out, status: await rewardsStatus(req.user._id) });
});

rewardsRouter.get("/leaderboard", async (_req, res) => {
  if (!board || Date.now() - board.at > 60_000) board = { at: Date.now(), value: await leaderboard() };
  res.json(board.value);
});
