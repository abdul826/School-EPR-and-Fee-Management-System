import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

export const auditLogSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId },
    actorRole: { type: String, maxlength: 40 },
    action: { type: String, required: true, maxlength: 80, index: true },
    entityType: { type: String, maxlength: 60 },
    entityId: { type: mongoose.Schema.Types.ObjectId },
    metadata: { type: mongoose.Schema.Types.Mixed },
    reason: { type: String, maxlength: 500 },
    ip: { type: String, maxlength: 64 },
    requestId: { type: String, maxlength: 64 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'audit_logs' }
);

auditLogSchema.index({ createdAt: -1 });

// Audit records are append-only.
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  auditLogSchema.pre(op, function blockMutation() {
    throw new Error('audit_logs are immutable');
  });
}

registerTenantModel('AuditLog', auditLogSchema);
