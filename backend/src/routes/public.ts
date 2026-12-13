import { Router } from "express";
import { z } from "zod";
import { Assistant, SharedConversation } from "../models/index.js";
import { notFound } from "../lib/errors.js";
import { parse } from "../lib/validate.js";
import { env } from "../config/env.js";
import { getAiSettings, getPlans } from "../services/settings.js";
import { brlAvailable, brlMethods, stripeConfigured } from "../services/billing/stripe.js";
import { paypalConfigured } from "../services/billing/paypal.js";
import { transcriptionAvailable } from "../services/transcription.js";
import { mailConfigured } from "../lib/mailer.js";
import { publicModels } from "../services/ai/models.js";
import { searchAvailable } from "../services/search.js";
import { telegramEnabled } from "../services/telegram.js";
import { sitesBaseDomain, sitesEnabled } from "../services/sites.js";
import { getAds } from "../services/ads.js";

export const publicRouter = Router();

publicRouter.get("/config", async (_req, res) => {
  const e = env();
  const ai = await getAiSettings();
  const plans = await getPlans();
  const ads = await getAds();
  res.setHeader("Cache-Control", "public, max-age=30");
  res.json({
    app: { name: e.APP_NAME, creator: e.APP_CREATOR, email: e.APP_EMAIL, url: e.APP_URL },
    ai: {
      displayName: ai.displayName,
      welcomeMessage: ai.welcomeMessage,
      welcomeMessageFr: ai.welcomeMessageFr,
      welcomeSubtitle: ai.welcomeSubtitle,
      suggestions: ai.suggestions,
      model: publicModels(ai.model, ai.models)[0]!.id,
      models: publicModels(ai.model, ai.models).map((m) => m.id),
      capabilities: ai.capabilities
    },
    auth: { google: Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET), emailDelivery: mailConfigured() || e.NODE_ENV !== "production" },
    payments: { stripe: stripeConfigured(), paypal: paypalConfigured(), stripePublishableKey: e.STRIPE_PUBLISHABLE_KEY || null, brl: brlAvailable() ? { methods: brlMethods(), days: e.STRIPE_BRL_DAYS } : null },
    voice: { transcription: await transcriptionAvailable() },
    referral: { required: e.REFERRAL_REQUIRED, rewardTokens: e.REFERRAL_REWARD_TOKENS },
    plans: Object.values(plans).map((p) => ({
      id: p.id,
      priceUsd: p.priceUsd,
      tokenLimit: p.tokenLimit,
      resetHours: p.resetHours,
      apiAccess: p.apiAccess,
      zipUploads: p.zipUploads,
      voiceInput: p.voiceInput,
      advancedProjects: p.advancedProjects,
      priority: p.priority,
      promoEligible: p.promoEligible,
      teams: p.teams,
      maxTeamInvites: p.maxTeamInvites,
      apiRequestsPerMinute: p.apiRequestsPerMinute,
      maxUploadMb: p.maxUploadMb,
      maxAssistants: p.maxAssistants,
      publicAssistants: p.publicAssistants,
      webSearchPerDay: p.webSearchPerDay,
      maxSites: p.maxSites,
      siteBadge: p.siteBadge
    })),
    limits: { maxUploadMb: e.MAX_UPLOAD_MB },
    ads: {
      enabled: ads.enabled,
      nativeSrc: ads.nativeSrc || null,
      nativeContainer: ads.nativeContainer || null,
      socialSrc: ads.socialSrc || null,
      smartlink: ads.smartlink || null,
      socialDelaySeconds: ads.socialDelaySeconds,
      adFreePlans: ads.adFreePlans
    },
    features: {
      webSearch: searchAvailable(),
      telegram: telegramEnabled(),
      sites: sitesEnabled(),
      sitesBaseDomain: sitesBaseDomain() || null,
      memory: e.MEMORY_ENABLED,
      dailyBonus: e.DAILY_BONUS_TOKENS
    },
    community: {
      whatsappUrl: ads.communityUrl || null,
      prompt: Boolean(ads.communityPrompt && ads.communityUrl),
      delaySeconds: ads.communityDelaySeconds
    }
  });
});

const slug = z.string().regex(/^[A-Za-z0-9_-]{4,80}$/);

publicRouter.get("/shares/:slug", async (req, res) => {
  const s = await SharedConversation.findOneAndUpdate({ slug: parse(slug, String(req.params.slug)), active: true }, { $inc: { views: 1 } }, { new: true }).lean<any>();
  if (!s) throw notFound("share_not_found");
  res.setHeader("Cache-Control", "no-store");
  res.json({ share: { slug: s.slug, title: s.title, authorName: s.authorName, referralCode: s.referralCode, messages: s.messages, views: s.views, createdAt: s.createdAt, updatedAt: s.updatedAt } });
});

publicRouter.get("/assistants/:slug", async (req, res) => {
  const a = await Assistant.findOne({ slug: parse(z.string().regex(/^[A-Za-z0-9_-]{3,90}$/), String(req.params.slug)), visibility: { $in: ["public", "unlisted"] }, hidden: false }).lean<any>();
  if (!a) throw notFound("assistant_not_found");
  res.json({ assistant: { slug: a.slug, name: a.name, description: a.description, emoji: a.emoji, avatarUrl: a.avatarUrl || null, color: a.color, starters: a.starters, authorName: a.authorName, uses: a.uses } });
});
