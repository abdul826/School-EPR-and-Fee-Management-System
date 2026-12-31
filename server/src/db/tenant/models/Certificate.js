import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

const { ObjectId } = mongoose.Schema.Types;

/**
 * Issued TC / Bonafide certificates. The snapshot freezes what was printed; a certificate
 * is never edited — it can only be cancelled with a reason (FR-011/FR-013, audit trail).
 */
export const certificateSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['TC', 'BONAFIDE'], required: true },
    certNo: { type: String, required: true, unique: true },
    studentId: { type: ObjectId, required: true, index: true },
    academicYearId: { type: ObjectId, required: true },
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    issuedAt: { type: Date, default: Date.now },
    issuedBy: { type: ObjectId },
    status: { type: String, enum: ['VALID', 'CANCELLED'], default: 'VALID' },
    cancelledAt: Date,
    cancelledBy: ObjectId,
    cancelReason: { type: String, maxlength: 500 },
  },
  { timestamps: true, collection: 'certificates' }
);

// Only the status fields may change after issue.
const ALLOWED = new Set(['status', 'cancelledAt', 'cancelledBy', 'cancelReason', 'updatedAt']);
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate']) {
  certificateSchema.pre(op, function onlyCancellation() {
    const update = this.getUpdate() ?? {};
    const keys = Object.keys(update).flatMap((k) => (k.startsWith('$') ? Object.keys(update[k] ?? {}) : [k]));
    if (keys.some((k) => !ALLOWED.has(k))) throw new Error('Issued certificates cannot be edited; cancel and issue a new one');
  });
}
for (const op of ['deleteOne', 'deleteMany', 'findOneAndDelete', 'replaceOne']) {
  certificateSchema.pre(op, function blockDelete() {
    throw new Error('Issued certificates cannot be deleted');
  });
}

registerTenantModel('Certificate', certificateSchema);
