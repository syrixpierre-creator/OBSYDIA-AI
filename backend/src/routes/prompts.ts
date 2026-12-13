import { Router } from "express";
import { z } from "zod";
import { requireVerified } from "../middleware/auth.js";
import { body, escapeRegex, objectId, parse } from "../lib/validate.js";
import { notFound, tooMany } from "../lib/errors.js";
import { limiter } from "../lib/rateLimit.js";
import { PROMPT_CATEGORIES, PromptLike, PromptPost, UsageCounter } from "../models/index.js";
import { dayKey } from "../services/rewards.js";

export const promptsRouter = Router();
promptsRouter.use(requireVerified);

const actLimiter = limiter("prompts-act", { windowMs: 60_000, limit: 60, keyGenerator: (req) => String((req as any).user?._id) });

function present(p: any, liked: Set<string>, viewer: any) {
  return {
    id: String(p._id),
    title: p.title,
    description: p.description,
    prompt: p.prompt,
    category: p.category,
    language: p.language,
    authorName: p.authorName,
    likes: p.likes,
    uses: p.uses,
    featured: p.featured,
    liked: liked.has(String(p._id)),
    own: String(p.userId) === String(viewer._id),
    createdAt: p.createdAt
  };
}

promptsRouter.get("/", async (req, res) => {
  const q = parse(
    z.object({
      q: z.string().trim().max(100).optional(),
      category: z.enum(PROMPT_CATEGORIES).optional(),
      sort: z.enum(["popular", "new", "featured", "mine"]).default("popular"),
      page: z.coerce.number().int().min(1).max(500).default(1)
    }),
    req.query
  );
  const filter: Record<string, unknown> = { hidden: false };
  if (q.sort === "mine") {
    delete filter.hidden;
    filter.userId = req.user._id;
  }
  if (q.sort === "featured") filter.featured = true;
  if (q.category) filter.category = q.category;
  if (q.q) {
    const rx = { $regex: escapeRegex(q.q), $options: "i" };
    filter.$or = [{ title: rx }, { description: rx }, { prompt: rx }];
  }
  const sort: Record<string, 1 | -1> = q.sort === "new" || q.sort === "mine" ? { createdAt: -1 } : { featured: -1, likes: -1, uses: -1, createdAt: -1 };
  const list = await PromptPost.find(filter).sort(sort).skip((q.page - 1) * 30).limit(31).lean<any[]>();
  const page = list.slice(0, 30);
  const likes = await PromptLike.find({ userId: req.user._id, postId: { $in: page.map((p) => p._id) } }).select("postId").lean<any[]>();
  const liked = new Set(likes.map((l) => String(l.postId)));
  res.json({ prompts: page.map((p) => present(p, liked, req.user)), hasMore: list.length > 30, categories: PROMPT_CATEGORIES });
});

promptsRouter.post("/", actLimiter, async (req, res) => {
  const input = body(
    req,
    z.object({
      title: z.string().trim().min(3).max(100),
      description: z.string().trim().max(300).default(""),
      prompt: z.string().trim().min(10).max(8000),
      category: z.enum(PROMPT_CATEGORIES).default("other"),
      language: z.enum(["en", "fr", "other"]).default("en")
    })
  );
  const day = dayKey();
  const counter = await UsageCounter.findOneAndUpdate({ userId: req.user._id, kind: "prompt_post", day }, { $inc: { count: 1 } }, { upsert: true, new: true }).lean<any>();
  if (counter.count > 10) throw tooMany("prompt_post_limit", "You can publish up to 10 prompts per day");
  const doc = await PromptPost.create({ ...input, userId: req.user._id, authorName: String(req.user.name).split(/\s+/)[0] });
  res.status(201).json({ prompt: present(doc.toObject(), new Set(), req.user) });
});

promptsRouter.delete("/:id", async (req, res) => {
  const id = parse(objectId, String(req.params.id));
  const filter: Record<string, unknown> = { _id: id };
  if (req.user.role !== "admin") filter.userId = req.user._id;
  const r = await PromptPost.deleteOne(filter);
  if (!r.deletedCount) throw notFound("prompt_not_found");
  await PromptLike.deleteMany({ postId: id });
  res.json({ ok: true });
});

promptsRouter.post("/:id/like", actLimiter, async (req, res) => {
  const id = parse(objectId, String(req.params.id));
  const post = await PromptPost.findOne({ _id: id, hidden: false }).lean<any>();
  if (!post) throw notFound("prompt_not_found");
  const r = await PromptLike.updateOne({ postId: id, userId: req.user._id }, { $setOnInsert: { postId: id, userId: req.user._id } }, { upsert: true });
  if (r.upsertedCount) await PromptPost.updateOne({ _id: id }, { $inc: { likes: 1 } });
  const fresh = await PromptPost.findById(id).select("likes").lean<any>();
  res.json({ liked: true, likes: fresh?.likes ?? 0 });
});

promptsRouter.delete("/:id/like", actLimiter, async (req, res) => {
  const id = parse(objectId, String(req.params.id));
  const r = await PromptLike.deleteOne({ postId: id, userId: req.user._id });
  if (r.deletedCount) await PromptPost.updateOne({ _id: id, likes: { $gt: 0 } }, { $inc: { likes: -1 } });
  const fresh = await PromptPost.findById(id).select("likes").lean<any>();
  res.json({ liked: false, likes: fresh?.likes ?? 0 });
});

promptsRouter.post("/:id/use", actLimiter, async (req, res) => {
  const post = await PromptPost.findOneAndUpdate({ _id: parse(objectId, String(req.params.id)), hidden: false }, { $inc: { uses: 1 } }, { new: true }).lean<any>();
  if (!post) throw notFound("prompt_not_found");
  res.json({ prompt: post.prompt });
});
