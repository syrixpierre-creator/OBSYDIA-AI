import { Router } from "express";
import { z } from "zod";
import { requireVerified } from "../middleware/auth.js";
import { body, objectId, parse } from "../lib/validate.js";
import { AppError, conflict, forbidden, notFound } from "../lib/errors.js";
import { Project, ProjectFile, PublishedFile, PublishedSite } from "../models/index.js";
import { getPlan } from "../services/settings.js";
import { isForbiddenPath } from "../services/projects/fileFormat.js";
import { RESERVED_SLUGS, siteUrl, sitesBaseDomain, sitesEnabled, slugFromHost } from "../services/sites.js";
import { slugify } from "../services/artifacts.js";
import { limiter } from "../lib/rateLimit.js";

export const sitesRouter = Router();

sitesRouter.get("/check", async (req, res) => {
  const domain = String(req.query.domain || "");
  const slug = slugFromHost(domain);
  const ok = slug ? await PublishedSite.exists({ slug, active: true }) : null;
  res.status(ok ? 200 : 404).end();
});

sitesRouter.use(requireVerified);

const publishLimiter = limiter("sites-publish", { windowMs: 60_000, limit: 10, keyGenerator: (req) => String((req as any).user?._id) });

function present(s: any, project?: any) {
  return {
    id: String(s._id),
    projectId: String(s.projectId),
    projectName: project?.name,
    slug: s.slug,
    url: siteUrl(s.slug),
    badge: s.badge,
    views: s.views,
    active: s.active,
    publishedVersion: s.publishedVersion,
    publishedAt: s.publishedAt
  };
}

sitesRouter.get("/", async (req, res) => {
  const plan = await getPlan(req.user.plan);
  const sites = await PublishedSite.find({ userId: req.user._id }).sort({ publishedAt: -1 }).lean<any[]>();
  const projects = await Project.find({ _id: { $in: sites.map((s) => s.projectId) } }).select("name").lean<any[]>();
  const names = new Map(projects.map((p) => [String(p._id), p]));
  res.json({ enabled: sitesEnabled(), baseDomain: sitesBaseDomain() || null, limit: plan.maxSites, sites: sites.map((s) => present(s, names.get(String(s.projectId)))) });
});

sitesRouter.get("/project/:projectId", async (req, res) => {
  const s = await PublishedSite.findOne({ projectId: parse(objectId, String(req.params.projectId)), userId: req.user._id }).lean<any>();
  res.json({ enabled: sitesEnabled(), baseDomain: sitesBaseDomain() || null, site: s ? present(s) : null });
});

sitesRouter.post("/project/:projectId", publishLimiter, async (req, res) => {
  if (!sitesEnabled()) throw new AppError(503, "sites_unavailable", "Publishing is not configured on this server");
  const project = await Project.findOne({ _id: parse(objectId, String(req.params.projectId)), userId: req.user._id }).lean<any>();
  if (!project) throw notFound("project_not_found");
  if (!project.previewable) throw new AppError(422, "project_not_static", "Only static websites (HTML, CSS, JavaScript) can be published");
  const input = body(req, z.object({ slug: z.string().trim().toLowerCase().max(40).optional() }));
  const plan = await getPlan(req.user.plan);
  const existing = await PublishedSite.findOne({ projectId: project._id });
  if (!existing && (await PublishedSite.countDocuments({ userId: req.user._id })) >= plan.maxSites) {
    throw forbidden("site_limit", `Your plan allows ${plan.maxSites} published site(s)`);
  }
  const wanted = (input.slug || existing?.slug || slugify(project.name).slice(0, 30)).replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(wanted) || RESERVED_SLUGS.has(wanted)) throw new AppError(400, "site_slug_invalid", "Use 3 to 40 lowercase letters, digits or hyphens");
  const taken = await PublishedSite.findOne({ slug: wanted, _id: { $ne: existing?._id } }).lean();
  if (taken) throw conflict("site_slug_taken", "This address is already taken");
  const files = (await ProjectFile.find({ projectId: project._id }).lean<any[]>()).filter((f) => !isForbiddenPath(f.path));
  if (!files.some((f) => f.path === "index.html" || f.path === project.entry)) throw new AppError(422, "project_not_static", "The project has no index.html");
  const site =
    existing ||
    new PublishedSite({ userId: req.user._id, projectId: project._id, slug: wanted });
  site.slug = wanted;
  site.badge = plan.siteBadge;
  site.active = true;
  site.publishedVersion = project.currentVersion;
  site.publishedAt = new Date();
  await site.save();
  await PublishedFile.deleteMany({ siteId: site._id });
  const entry = project.entry && project.entry !== "index.html" && !files.some((f) => f.path === "index.html") ? project.entry : null;
  await PublishedFile.insertMany(
    files.map((f) => ({ siteId: site._id, path: entry && f.path === entry ? "index.html" : f.path, content: f.content, encoding: f.encoding }))
  );
  res.json({ site: present(site.toObject(), project) });
});

sitesRouter.delete("/:id", async (req, res) => {
  const s = await PublishedSite.findOneAndDelete({ _id: parse(objectId, String(req.params.id)), userId: req.user._id }).lean<any>();
  if (!s) throw notFound("site_not_found");
  await PublishedFile.deleteMany({ siteId: s._id });
  res.json({ ok: true });
});
