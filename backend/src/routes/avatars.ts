import fs from "node:fs";
import crypto from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { requireVerified } from "../middleware/auth.js";
import { badRequest, notFound } from "../lib/errors.js";
import { limiter } from "../lib/rateLimit.js";
import { dataDir, ensureDir } from "../lib/storage.js";
import { sniff } from "../services/files.js";

const MAX_BYTES = 3 * 1024 * 1024;
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });
const avatarLimiter = limiter("avatar-upload", { windowMs: 60 * 60_000, limit: 30, keyGenerator: (req) => String((req as any).user?._id) });

export const avatarsRouter = Router();
avatarsRouter.use(requireVerified);

avatarsRouter.post("/", avatarLimiter, (req, res, next) => upload.single("file")(req, res, (err: unknown) => (err ? next(badRequest("avatar_invalid", "The picture must be a PNG, JPEG or WebP image under 3 MB")) : next())), async (req, res) => {
  const file = req.file;
  if (!file) throw badRequest("file_required", "No file was uploaded");
  const type = sniff(file.buffer);
  const ext = type ? EXT[type.mime] : undefined;
  if (!ext) throw badRequest("avatar_invalid", "The picture must be a PNG, JPEG or WebP image under 3 MB");
  const name = `${crypto.randomBytes(16).toString("hex")}.${ext}`;
  await fs.promises.writeFile(ensureDir(dataDir("avatars")) + "/" + name, file.buffer, { mode: 0o640 });
  res.status(201).json({ url: `/api/public/avatars/${name}` });
});

export const publicAvatarsRouter = Router();

publicAvatarsRouter.get("/:file", (req, res) => {
  const m = String(req.params.file).match(/^([a-f0-9]{32})\.(png|jpg|webp)$/);
  if (!m) throw notFound("avatar_not_found");
  const p = dataDir("avatars", m[0]);
  if (!fs.existsSync(p)) throw notFound("avatar_not_found");
  res.setHeader("Content-Type", MIME[m[2]!]!);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  fs.createReadStream(p).pipe(res);
});
