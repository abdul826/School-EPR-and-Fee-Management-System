import mongoose from 'mongoose';
import { buildRefreshSessionSchema } from '../../auth/refreshSessions.js';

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
    actorId: { type: mongoose.Schema.Types.ObjectId },
    action: { type: String, required: true, maxlength: 80 },
    tenantId: { type: mongoose.Schema.Types.ObjectId, index: true },
    metadata: { type: mongoose.Schema.Types.Mixed },
    ip: { type: String, maxlength: 64 },
    requestId: { type: String, maxlength: 64 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'platform_audit_logs' }
);

platformAuditLogSchema.index({ createdAt: -1 });

// Platform audit records are append-only, like tenant audit logs.
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  platformAuditLogSchema.pre(op, function blockMutation() {
    throw new Error('platform_audit_logs are immutable');
  });
}

export const platformAdminSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 200 },
    passwordHash: { type: String, required: true, select: false },
    isActive: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: false },
    sessionVersion: { type: Number, default: 0 },
    passwordChangedAt: Date,
    failedLogins: { type: Number, default: 0 },
    lockedUntil: Date,
    lastLoginAt: Date,
  },
  { timestamps: true, collection: 'platform_admins' }
);

export const platformSessionSchema = buildRefreshSessionSchema('adminId', 'platform_sessions');

export function buildPlatformModels(connection) {
  return {
    School: connection.model('School', schoolSchema),
    PlatformAuditLog: connection.model('PlatformAuditLog', platformAuditLogSchema),
    PlatformAdmin: connection.model('PlatformAdmin', platformAdminSchema),
    PlatformSession: connection.model('PlatformSession', platformSessionSchema),
  };
}
