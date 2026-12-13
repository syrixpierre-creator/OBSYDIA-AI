import mongoose, { Schema } from "mongoose";

const adminSettingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true, collection: "admin_settings" }
);

export const AdminSetting = mongoose.models.AdminSetting || mongoose.model("AdminSetting", adminSettingSchema);

const providerKeySchema = new Schema(
  {
    label: { type: String, required: true, maxlength: 60 },
    owner: { type: String, default: "", maxlength: 80 },
    provider: { type: String, default: "xkiro" },
    encryptedKey: { type: String, required: true, select: false },
    fingerprint: { type: String, required: true, unique: true },
    masked: { type: String, required: true },
    enabled: { type: Boolean, default: true },
    addedBy: { type: Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true, collection: "provider_keys" }
);

export const ProviderKey = mongoose.models.ProviderKey || mongoose.model("ProviderKey", providerKeySchema);

const providerUsageSchema = new Schema(
  {
    keyFingerprint: { type: String, required: true },
    day: { type: String, required: true },
    requests: { type: Number, default: 0 },
    successes: { type: Number, default: 0 },
    errorCount: { type: Number, default: 0 },
    rateLimited: { type: Number, default: 0 },
    promptTokens: { type: Number, default: 0 },
    completionTokens: { type: Number, default: 0 },
    lastSuccessAt: { type: Date, default: null },
    lastErrorAt: { type: Date, default: null },
    lastError: { type: String, default: null }
  },
  { timestamps: true, collection: "provider_usage" }
);
providerUsageSchema.index({ keyFingerprint: 1, day: 1 }, { unique: true });

export const ProviderUsage = mongoose.models.ProviderUsage || mongoose.model("ProviderUsage", providerUsageSchema);

const auditSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    action: { type: String, required: true },
    targetType: { type: String, default: null },
    targetId: { type: String, default: null },
    ipHash: { type: String, default: null },
    meta: { type: Schema.Types.Mixed, default: {} }
  },
  { timestamps: true, collection: "audit_logs" }
);
auditSchema.index({ createdAt: -1 });
auditSchema.index({ actorId: 1, createdAt: -1 });
auditSchema.index({ action: 1, createdAt: -1 });

export const AuditLog = mongoose.models.AuditLog || mongoose.model("AuditLog", auditSchema);

const announcementSchema = new Schema(
  {
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, default: "", maxlength: 5000 },
    level: { type: String, enum: ["info", "success", "warning"], default: "info" },
    audience: { type: String, enum: ["all", "free", "pro", "premium", "custom"], default: "all" },
    linkUrl: { type: String, default: "" },
    linkLabel: { type: String, default: "" },
    active: { type: Boolean, default: true, index: true },
    expiresAt: { type: Date, default: null },
    email: {
      requested: { type: Boolean, default: false },
      state: { type: String, enum: ["none", "queued", "sending", "paused", "done", "failed", "no_smtp"], default: "none" },
      total: { type: Number, default: 0 },
      sent: { type: Number, default: 0 },
      failed: { type: Number, default: 0 }
    },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true, collection: "announcements" }
);
announcementSchema.index({ createdAt: -1 });

export const Announcement = mongoose.models.Announcement || mongoose.model("Announcement", announcementSchema);

const announcementDismissalSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    announcementId: { type: Schema.Types.ObjectId, ref: "Announcement", required: true }
  },
  { timestamps: true, collection: "announcement_dismissals" }
);
announcementDismissalSchema.index({ userId: 1, announcementId: 1 }, { unique: true });

export const AnnouncementDismissal = mongoose.models.AnnouncementDismissal || mongoose.model("AnnouncementDismissal", announcementDismissalSchema);

const announcementDeliverySchema = new Schema(
  {
    announcementId: { type: Schema.Types.ObjectId, ref: "Announcement", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: ["sent", "failed"], required: true },
    attempts: { type: Number, default: 0 },
    sentAt: { type: Date, default: null }
  },
  { timestamps: true, collection: "announcement_deliveries" }
);
announcementDeliverySchema.index({ announcementId: 1, userId: 1 }, { unique: true });
announcementDeliverySchema.index({ status: 1, sentAt: -1 });

export const AnnouncementDelivery = mongoose.models.AnnouncementDelivery || mongoose.model("AnnouncementDelivery", announcementDeliverySchema);
