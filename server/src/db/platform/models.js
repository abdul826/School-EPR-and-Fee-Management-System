import mongoose from 'mongoose';

export const SCHOOL_STATUSES = Object.freeze(['PROVISIONING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED']);

export const schoolSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    dbName: { type: String, required: true, unique: true, immutable: true },
    status: { type: String, enum: SCHOOL_STATUSES, default: 'PROVISIONING', index: true },
    contact: {
      name: { type: String, trim: true, maxlength: 120 },
      email: { type: String, trim: true, lowercase: true, maxlength: 200 },
      phone: { type: String, trim: true, maxlength: 20 },
    },
    plan: { type: String, default: 'STANDARD' },
    suspendedReason: { type: String, maxlength: 500 },
    onboardedBy: { type: String, maxlength: 120 },
    activatedAt: Date,
  },
  { timestamps: true, collection: 'schools' }
);

export const platformAuditLogSchema = new mongoose.Schema(
  {
    actor: { type: String, required: true, maxlength: 120 },
    action: { type: String, required: true, maxlength: 80 },
    tenantId: { type: mongoose.Schema.Types.ObjectId, index: true },
    metadata: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'platform_audit_logs' }
);

export function buildPlatformModels(connection) {
  return {
    School: connection.model('School', schoolSchema),
    PlatformAuditLog: connection.model('PlatformAuditLog', platformAuditLogSchema),
  };
}
