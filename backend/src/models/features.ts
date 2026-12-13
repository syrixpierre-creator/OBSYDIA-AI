import mongoose, { Schema } from "mongoose";

const sharedMessageSchema = new Schema(
  {
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, default: "" },
    attachments: { type: [String], default: [] }
  },
  { _id: false }
);

const sharedConversationSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true, unique: true },
    title: { type: String, default: "", maxlength: 200 },
    authorName: { type: String, default: "" },
    referralCode: { type: String, default: "" },
    messages: { type: [sharedMessageSchema], default: [] },
    views: { type: Number, default: 0 },
    active: { type: Boolean, default: true }
  },
  { timestamps: true, collection: "shared_conversations" }
);

export const SharedConversation = mongoose.models.SharedConversation || mongoose.model("SharedConversation", sharedConversationSchema);

const streakSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    current: { type: Number, default: 0 },
    best: { type: Number, default: 0 },
    lastClaimDay: { type: String, default: null },
    totalClaims: { type: Number, default: 0 },
    totalTokens: { type: Number, default: 0 },
    lastReminderDay: { type: String, default: null }
  },
  { timestamps: true, collection: "daily_streaks" }
);
streakSchema.index({ best: -1 });

export const DailyStreak = mongoose.models.DailyStreak || mongoose.model("DailyStreak", streakSchema);

const pushSubscriptionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    endpoint: { type: String, required: true, unique: true },
    keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
    userAgent: { type: String, default: "" },
    failures: { type: Number, default: 0 },
    lastSuccessAt: { type: Date, default: null }
  },
  { timestamps: true, collection: "push_subscriptions" }
);

export const PushSubscription = mongoose.models.PushSubscription || mongoose.model("PushSubscription", pushSubscriptionSchema);

const assistantSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    slug: { type: String, required: true, unique: true },
    name: { type: String, required: true, maxlength: 60 },
    description: { type: String, default: "", maxlength: 300 },
    emoji: { type: String, default: "✨", maxlength: 16 },
    avatarUrl: { type: String, default: null, maxlength: 120 },
    color: { type: String, default: "#A1A1AA", maxlength: 16 },
    instructions: { type: String, required: true, maxlength: 20000 },
    starters: { type: [String], default: [] },
    knowledgeFileIds: { type: [Schema.Types.ObjectId], default: [] },
    visibility: { type: String, enum: ["private", "unlisted", "public"], default: "private", index: true },
    authorName: { type: String, default: "" },
    uses: { type: Number, default: 0 },
    featured: { type: Boolean, default: false },
    hidden: { type: Boolean, default: false }
  },
  { timestamps: true, collection: "assistants" }
);
assistantSchema.index({ visibility: 1, hidden: 1, uses: -1 });

export const Assistant = mongoose.models.Assistant || mongoose.model("Assistant", assistantSchema);

const memorySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    content: { type: String, required: true, maxlength: 500 },
    source: { type: String, enum: ["auto", "manual"], default: "auto" }
  },
  { timestamps: true, collection: "memories" }
);

export const Memory = mongoose.models.Memory || mongoose.model("Memory", memorySchema);

export const PROMPT_CATEGORIES = ["coding", "writing", "marketing", "business", "study", "design", "productivity", "fun", "other"] as const;

const promptPostSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    authorName: { type: String, default: "" },
    title: { type: String, required: true, maxlength: 100 },
    description: { type: String, default: "", maxlength: 300 },
    prompt: { type: String, required: true, maxlength: 8000 },
    category: { type: String, enum: PROMPT_CATEGORIES, default: "other", index: true },
    language: { type: String, enum: ["en", "fr", "other"], default: "en" },
    likes: { type: Number, default: 0 },
    uses: { type: Number, default: 0 },
    featured: { type: Boolean, default: false },
    hidden: { type: Boolean, default: false }
  },
  { timestamps: true, collection: "prompt_posts" }
);
promptPostSchema.index({ hidden: 1, likes: -1 });
promptPostSchema.index({ hidden: 1, createdAt: -1 });
promptPostSchema.index({ title: "text", description: "text", prompt: "text" });

export const PromptPost = mongoose.models.PromptPost || mongoose.model("PromptPost", promptPostSchema);

const promptLikeSchema = new Schema(
  {
    postId: { type: Schema.Types.ObjectId, ref: "PromptPost", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true }
  },
  { timestamps: true, collection: "prompt_likes" }
);
promptLikeSchema.index({ postId: 1, userId: 1 }, { unique: true });
promptLikeSchema.index({ userId: 1 });

export const PromptLike = mongoose.models.PromptLike || mongoose.model("PromptLike", promptLikeSchema);

const usageCounterSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, required: true },
    day: { type: String, required: true },
    count: { type: Number, default: 0 }
  },
  { timestamps: true, collection: "usage_counters" }
);
usageCounterSchema.index({ userId: 1, kind: 1, day: 1 }, { unique: true });
usageCounterSchema.index({ createdAt: 1 }, { expireAfterSeconds: 40 * 86400 });

export const UsageCounter = mongoose.models.UsageCounter || mongoose.model("UsageCounter", usageCounterSchema);

const publishedSiteSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true, unique: true },
    slug: { type: String, required: true, unique: true },
    badge: { type: Boolean, default: true },
    views: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    publishedVersion: { type: Number, default: 0 },
    publishedAt: { type: Date, default: Date.now }
  },
  { timestamps: true, collection: "published_sites" }
);

export const PublishedSite = mongoose.models.PublishedSite || mongoose.model("PublishedSite", publishedSiteSchema);

const publishedFileSchema = new Schema(
  {
    siteId: { type: Schema.Types.ObjectId, ref: "PublishedSite", required: true },
    path: { type: String, required: true, maxlength: 400 },
    content: { type: String, default: "" },
    encoding: { type: String, enum: ["utf8", "base64"], default: "utf8" }
  },
  { collection: "published_files" }
);
publishedFileSchema.index({ siteId: 1, path: 1 }, { unique: true });

export const PublishedFile = mongoose.models.PublishedFile || mongoose.model("PublishedFile", publishedFileSchema);

const telegramLinkSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    chatId: { type: String, required: true, unique: true },
    username: { type: String, default: "" },
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", default: null },
    linkedAt: { type: Date, default: Date.now }
  },
  { timestamps: true, collection: "telegram_links" }
);

export const TelegramLink = mongoose.models.TelegramLink || mongoose.model("TelegramLink", telegramLinkSchema);

const telegramCodeSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    codeHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true }
  },
  { timestamps: true, collection: "telegram_link_codes" }
);
telegramCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const TelegramLinkCode = mongoose.models.TelegramLinkCode || mongoose.model("TelegramLinkCode", telegramCodeSchema);
