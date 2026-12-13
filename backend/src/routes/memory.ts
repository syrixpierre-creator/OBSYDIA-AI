import { Router } from "express";
import { z } from "zod";
import { requireVerified } from "../middleware/auth.js";
import { body, objectId, parse } from "../lib/validate.js";
import { notFound } from "../lib/errors.js";
import { Memory } from "../models/index.js";
import { saveMemory } from "../services/memory.js";
import { env } from "../config/env.js";

export const memoryRouter = Router();
memoryRouter.use(requireVerified);

const present = (m: any) => ({ id: String(m._id), content: m.content, source: m.source, createdAt: m.createdAt, updatedAt: m.updatedAt });

memoryRouter.get("/", async (req, res) => {
  const items = await Memory.find({ userId: req.user._id }).sort({ updatedAt: -1 }).limit(200).lean<any[]>();
  res.json({ enabled: env().MEMORY_ENABLED && req.user.preferences?.memory !== false, available: env().MEMORY_ENABLED, max: env().MEMORY_MAX_ITEMS, memories: items.map(present) });
});

memoryRouter.post("/", async (req, res) => {
  const input = body(req, z.object({ content: z.string().trim().min(3).max(500) }));
  const doc = await saveMemory(req.user._id, input.content, "manual");
  res.status(201).json({ memory: doc ? present(doc) : null });
});

memoryRouter.patch("/:id", async (req, res) => {
  const input = body(req, z.object({ content: z.string().trim().min(3).max(500) }));
  const r = await Memory.findOneAndUpdate({ _id: parse(objectId, String(req.params.id)), userId: req.user._id }, { $set: { content: input.content, source: "manual" } }, { new: true }).lean();
  if (!r) throw notFound("memory_not_found");
  res.json({ memory: present(r) });
});

memoryRouter.delete("/:id", async (req, res) => {
  const r = await Memory.deleteOne({ _id: parse(objectId, String(req.params.id)), userId: req.user._id });
  if (!r.deletedCount) throw notFound("memory_not_found");
  res.json({ ok: true });
});

memoryRouter.delete("/", async (req, res) => {
  const r = await Memory.deleteMany({ userId: req.user._id });
  res.json({ deleted: r.deletedCount });
});
