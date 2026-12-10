import { env } from "../config/env.js";
import { conflict } from "../lib/errors.js";
import { ApiKey, Assistant, DailyStreak, Message, Project, PromptPost, PublishedSite, Referral, SharedConversation, TelegramLink, User } from "../models/index.js";
import { grantBonus } from "./tokens.js";

export function dayKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function previousDay(day: string) {
  return dayKey(new Date(Date.parse(`${day}T00:00:00Z`) - 86400_000));
}

export function rewardFor(streak: number) {
  const e = env();
  const every = Math.max(1, e.STREAK_BONUS_EVERY);
  return e.DAILY_BONUS_TOKENS + (streak % every === 0 ? e.STREAK_BONUS_TOKENS : 0);
}

function effectiveStreak(s: any, today: string) {
  if (!s?.lastClaimDay) return 0;
  if (s.lastClaimDay === today || s.lastClaimDay === previousDay(today)) return s.current;
  return 0;
}

export async function claimDaily(userId: unknown) {
  const today = dayKey();
  await DailyStreak.updateOne({ userId }, { $setOnInsert: { userId, current: 0, best: 0, lastClaimDay: null } }, { upsert: true });
  const s = await DailyStreak.findOne({ userId }).lean<any>();
  if (s.lastClaimDay === today) throw conflict("already_claimed", "Today's bonus has already been claimed");
  const current = s.lastClaimDay === previousDay(today) ? s.current + 1 : 1;
  const tokens = rewardFor(current);
  const updated = await DailyStreak.findOneAndUpdate(
    { userId, lastClaimDay: s.lastClaimDay },
    { $set: { current, lastClaimDay: today, best: Math.max(s.best || 0, current) }, $inc: { totalClaims: 1, totalTokens: tokens } },
    { new: true }
  ).lean<any>();
  if (!updated) throw conflict("already_claimed", "Today's bonus has already been claimed");
  const balance = await grantBonus(userId, tokens, "daily_bonus", `Daily bonus · day ${current}`);
  return { tokens, streak: current, streakBonus: tokens > env().DAILY_BONUS_TOKENS, balance };
}

export const BADGES = [
  "first_chat",
  "first_project",
  "sharer",
  "assistant_creator",
  "prompt_author",
  "developer",
  "publisher",
  "telegram",
  "streak_7",
  "streak_30",
  "referrals_1",
  "referrals_5",
  "referrals_10"
] as const;

export async function badgesFor(userId: unknown, best: number) {
  const [chat, project, share, assistant, prompt, key, site, telegram, refs] = await Promise.all([
    Message.exists({ userId, role: "user" }),
    Project.exists({ userId }),
    SharedConversation.exists({ userId }),
    Assistant.exists({ userId }),
    PromptPost.exists({ userId }),
    ApiKey.exists({ userId }),
    PublishedSite.exists({ userId, active: true }),
    TelegramLink.exists({ userId }),
    Referral.countDocuments({ referrerId: userId, status: "qualified" })
  ]);
  const earned: Record<string, boolean> = {
    first_chat: Boolean(chat),
    first_project: Boolean(project),
    sharer: Boolean(share),
    assistant_creator: Boolean(assistant),
    prompt_author: Boolean(prompt),
    developer: Boolean(key),
    publisher: Boolean(site),
    telegram: Boolean(telegram),
    streak_7: best >= 7,
    streak_30: best >= 30,
    referrals_1: refs >= 1,
    referrals_5: refs >= 5,
    referrals_10: refs >= 10
  };
  return BADGES.map((id) => ({ id, earned: earned[id] }));
}

export async function rewardsStatus(userId: unknown) {
  const today = dayKey();
  const s = await DailyStreak.findOne({ userId }).lean<any>();
  const current = effectiveStreak(s, today);
  const claimedToday = s?.lastClaimDay === today;
  const nextStreak = current + 1;
  const every = Math.max(1, env().STREAK_BONUS_EVERY);
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400_000);
  return {
    streak: current,
    best: s?.best || 0,
    claimedToday,
    nextReward: rewardFor(nextStreak),
    dailyTokens: env().DAILY_BONUS_TOKENS,
    streakBonusTokens: env().STREAK_BONUS_TOKENS,
    streakBonusEvery: every,
    claimsToStreakBonus: claimedToday ? every - (current % every || every) || every : ((every - ((current + 1) % every)) % every) + 1,
    totalTokens: s?.totalTokens || 0,
    totalClaims: s?.totalClaims || 0,
    nextClaimAt: claimedToday ? tomorrow : new Date(),
    badges: await badgesFor(userId, s?.best || 0)
  };
}

export function publicName(name: string) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "—";
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]![0]!.toUpperCase()}.` : parts[0]!;
}

export async function leaderboard() {
  const [refs, streaks, prompts] = await Promise.all([
    Referral.aggregate([
      { $match: { status: "qualified" } },
      { $group: { _id: "$referrerId", score: { $sum: 1 } } },
      { $sort: { score: -1 } },
      { $limit: 10 }
    ]),
    DailyStreak.find({ best: { $gt: 0 } }).sort({ best: -1, updatedAt: 1 }).limit(10).select("userId best").lean<any[]>(),
    PromptPost.aggregate([
      { $match: { hidden: false } },
      { $group: { _id: "$userId", score: { $sum: "$likes" }, posts: { $sum: 1 } } },
      { $sort: { score: -1, posts: -1 } },
      { $limit: 10 }
    ])
  ]);
  const ids = [...refs.map((r: any) => r._id), ...streaks.map((s) => s.userId), ...prompts.map((p: any) => p._id)];
  const users = await User.find({ _id: { $in: ids } }).select("name plan").lean<any[]>();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  const row = (id: unknown, score: number) => {
    const u = byId.get(String(id));
    return { name: publicName(u?.name || ""), plan: u?.plan || "free", score };
  };
  return {
    referrers: refs.map((r: any) => row(r._id, r.score)),
    streaks: streaks.map((s) => row(s.userId, s.best)),
    creators: prompts.filter((p: any) => p.score > 0 || p.posts > 0).map((p: any) => row(p._id, p.score))
  };
}
