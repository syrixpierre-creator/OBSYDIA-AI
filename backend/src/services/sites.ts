import path from "node:path";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { PublishedFile, PublishedSite, User } from "../models/index.js";
import { safeRelativePath } from "./files.js";

export const RESERVED_SLUGS = new Set(["www", "api", "app", "admin", "mail", "smtp", "preview", "static", "cdn", "assets", "status", "docs", "help", "support", "blog", "dashboard", "login", "auth", "obsydia", "ns1", "ns2", "ftp", "webmail", "telegram", "sites", "site"]);

export function sitesBaseDomain() {
  return env().SITES_BASE_DOMAIN;
}

export function sitesEnabled() {
  return Boolean(sitesBaseDomain());
}

export function siteUrl(slug: string) {
  return `https://${slug}.${sitesBaseDomain()}`;
}

export function slugFromHost(host: string) {
  const base = sitesBaseDomain();
  if (!base) return null;
  const h = host.toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  if (!h.endsWith(`.${base}`)) return null;
  const sub = h.slice(0, -(base.length + 1));
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(sub) || RESERVED_SLUGS.has(sub)) return null;
  return sub;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wasm": "application/wasm"
};

function badgeHtml(ref: string) {
  const url = `${env().APP_URL.replace(/\/$/, "")}/register${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`;
  return `<a href="${url}" target="_blank" rel="noopener" style="position:fixed;right:12px;bottom:12px;z-index:2147483647;display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:999px;background:rgba(10,10,12,.92);color:#fafafa;font:600 12px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-decoration:none;border:1px solid rgba(255,255,255,.14);box-shadow:0 6px 20px rgba(0,0,0,.35)">⚡ Made with OBSYDIA AI</a>`;
}

function notFoundPage(res: Response) {
  res.status(404).type("html").send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Site not found</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0f;color:#e4e4e7;font-family:system-ui,sans-serif;text-align:center"><div><h1 style="font-size:22px">This site does not exist</h1><p style="color:#a1a1aa">It may have been unpublished. <a style="color:#fafafa" href="${env().APP_URL}">Create yours with OBSYDIA AI</a></p></div></body>`);
}

export async function serveSite(req: Request, res: Response, next: NextFunction) {
  const slug = slugFromHost(String(req.headers.host || ""));
  if (!slug) return next();
  try {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.status(405).end();
      return;
    }
    const site = await PublishedSite.findOne({ slug, active: true }).lean<any>();
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Content-Security-Policy", "default-src 'self' https: data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https: blob:; style-src 'self' 'unsafe-inline' https:; img-src 'self' https: data: blob:; font-src 'self' https: data:; connect-src 'self' https: wss:; frame-ancestors 'self'; form-action 'self' https:; base-uri 'self'");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    if (!site) return notFoundPage(res);
    let rel = safeRelativePath(decodeURIComponent(req.path.replace(/^\/+/, ""))) || "index.html";
    let file = await PublishedFile.findOne({ siteId: site._id, path: rel }).lean<any>();
    if (!file && !path.extname(rel)) {
      rel = `${rel.replace(/\/$/, "")}/index.html`;
      file = await PublishedFile.findOne({ siteId: site._id, path: rel }).lean<any>();
    }
    if (!file && !path.extname(req.path)) {
      rel = "index.html";
      file = await PublishedFile.findOne({ siteId: site._id, path: rel }).lean<any>();
    }
    if (!file) return notFoundPage(res);
    const ext = path.extname(rel).toLowerCase();
    res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
    res.setHeader("Cache-Control", ext === ".html" || ext === ".htm" ? "public, max-age=60" : "public, max-age=3600");
    if (rel === "index.html" && req.path === "/") void PublishedSite.updateOne({ _id: site._id }, { $inc: { views: 1 } }).exec();
    if ((ext === ".html" || ext === ".htm") && site.badge && file.encoding !== "base64") {
      const owner = await User.findById(site.userId).select("referralCode").lean<any>();
      const html = String(file.content);
      const badge = badgeHtml(owner?.referralCode || "");
      res.send(/<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${badge}</body>`) : `${html}${badge}`);
      return;
    }
    res.send(file.encoding === "base64" ? Buffer.from(file.content, "base64") : file.content);
  } catch (err) {
    next(err);
  }
}
