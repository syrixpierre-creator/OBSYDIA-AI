import { Router } from "express";
import { z } from "zod";
import { requireVerified } from "../middleware/auth.js";
import { body, escapeRegex, objectId, parse } from "../lib/validate.js";
import { AppError, forbidden, notFound } from "../lib/errors.js";
import { limiter } from "../lib/rateLimit.js";
import { Assistant, Conversation, UploadedFile } from "../models/index.js";
import { getPlan } from "../services/settings.js";
import { knowledgeFiles, newAssistantSlug, presentAssistant } from "../services/assistants.js";
import { AVATAR_URL } from "../services/persona.js";

export const assistantsRouter = Router();
assistantsRouter.use(requireVerified);

const writeLimiter = limiter("assistants-write", { windowMs: 60_000, limit: 20, keyGenerator: (req) => String((req as any).user?._id) });

const schema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(300).default(""),
  emoji: z.string().trim().min(1).max(16).default("✨"),
  avatarUrl: z.string().regex(AVATAR_URL).nullable().default(null),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).default("#A1A1AA"),
  instructions: z.string().trim().min(10).max(20000),
  starters: z.array(z.string().trim().min(2).max(200)).max(4).default([]),
  knowledgeFileIds: z.array(objectId).max(5).default([]),
  visibility: z.enum(["private", "unlisted", "public"]).default("private")
});

async function checkKnowledge(userId: unknown, ids: string[]) {
  if (!ids.length) return [];
  const files = await UploadedFile.find({ _id: { $in: ids }, userId }).select("_id kind").lean<any[]>();
  if (files.length !== new Set(ids).size) throw notFound("file_not_found", "One or more knowledge files were not found");
  if (files.some((f) => !["document", "code"].includes(f.kind))) throw new AppError(400, "knowledge_file_type", "Knowledge files must be documents or text/code files");
  return files.map((f) => f._id);
}

async function checkVisibility(user: any, visibility: string) {
  if (visibility !== "public") return;
  const plan = await getPlan(user.plan);
  if (!plan.publicAssistants) throw forbidden("plan_upgrade_required", "Publishing assistants in the public gallery requires the Premium plan");
}

async function findVisible(req: any, idOrSlug: string) {
  const q = /^[a-f0-9]{24}$/i.test(idOrSlug) ? { _id: idOrSlug } : { slug: idOrSlug };
  const a = await Assistant.findOne(q).lean<any>();
  if (!a) throw notFound("assistant_not_found");
  const own = String(a.userId) === String(req.user._id);
  if (!own && (a.visibility === "private" || a.hidden)) throw notFound("assistant_not_found");
  return { a, own };
}

assistantsRouter.get("/mine", async (req, res) => {
  const list = await Assistant.find({ userId: req.user._id }).sort({ updatedAt: -1 }).limit(200).lean<any[]>();
  const plan = await getPlan(req.user.plan);
  res.json({ assistants: list.map((a) => presentAssistant(a, req.user._id)), limit: plan.maxAssistants, canPublish: plan.publicAssistants });
});

assistantsRouter.get("/explore", async (req, res) => {
  const q = parse(z.object({ q: z.string().trim().max(100).optional(), sort: z.enum(["popular", "new"]).default("popular"), page: z.coerce.number().int().min(1).max(200).default(1) }), req.query);
  const filter: Record<string, unknown> = { visibility: "public", hidden: false };
  if (q.q) filter.$or = [{ name: { $regex: escapeRegex(q.q), $options: "i" } }, { description: { $regex: escapeRegex(q.q), $options: "i" } }];
  const sort: Record<string, 1 | -1> = q.sort === "new" ? { createdAt: -1 } : { featured: -1, uses: -1, createdAt: -1 };
  const list = await Assistant.find(filter).sort(sort).skip((q.page - 1) * 24).limit(25).lean<any[]>();
  res.json({ assistants: list.slice(0, 24).map((a) => presentAssistant(a, req.user._id)), hasMore: list.length > 24 });
});

assistantsRouter.get("/:id", async (req, res) => {
  const { a, own } = await findVisible(req, String(req.params.id));
  res.json({ assistant: presentAssistant(a, req.user._id, own ? { knowledge: await knowledgeFiles(a) } : {}) });
});

assistantsRouter.post("/", writeLimiter, async (req, res) => {
  const input = body(req, schema);
  const plan = await getPlan(req.user.plan);
  const count = await Assistant.countDocuments({ userId: req.user._id });
  if (count >= plan.maxAssistants) throw forbidden("assistant_limit", `Your plan allows up to ${plan.maxAssistants} assistants`);
  await checkVisibility(req.user, input.visibility);
  const knowledge = await checkKnowledge(req.user._id, input.knowledgeFileIds);
  const a = await Assistant.create({ ...input, knowledgeFileIds: knowledge, userId: req.user._id, slug: newAssistantSlug(input.name), authorName: String(req.user.name).split(/\s+/)[0] });
  res.status(201).json({ assistant: presentAssistant(a.toObject(), req.user._id, { knowledge: await knowledgeFiles(a) }) });
});

assistantsRouter.patch("/:id", writeLimiter, async (req, res) => {
  const input = body(req, schema.partial());
  const a = await Assistant.findOne({ _id: parse(objectId, String(req.params.id)), userId: req.user._id });
  if (!a) throw notFound("assistant_not_found");
  if (input.visibility) await checkVisibility(req.user, input.visibility);
  const set: Record<string, unknown> = { ...input };
  if (input.knowledgeFileIds) set.knowledgeFileIds = await checkKnowledge(req.user._id, input.knowledgeFileIds);
  a.set(set);
  await a.save();
  res.json({ assistant: presentAssistant(a.toObject(), req.user._id, { knowledge: await knowledgeFiles(a) }) });
});

assistantsRouter.delete("/:id", async (req, res) => {
  const r = await Assistant.deleteOne({ _id: parse(objectId, String(req.params.id)), userId: req.user._id });
  if (!r.deletedCount) throw notFound("assistant_not_found");
  res.json({ ok: true });
});

assistantsRouter.post("/:id/chat", writeLimiter, async (req, res) => {
  const { a, own } = await findVisible(req, String(req.params.id));
  const conv = await Conversation.create({ userId: req.user._id, title: a.name.slice(0, 200), assistantId: a._id });
  if (!own) await Assistant.updateOne({ _id: a._id }, { $inc: { uses: 1 } });
  res.status(201).json({ conversation: { id: String(conv._id), title: conv.title, lastMessageAt: conv.lastMessageAt, messageCount: 0, projectId: null, pinned: false, assistantId: String(a._id), createdAt: conv.createdAt } });
});
