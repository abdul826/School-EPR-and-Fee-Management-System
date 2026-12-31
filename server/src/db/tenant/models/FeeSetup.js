import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

/**
 * A kind of charge (Tuition, Exam, Transport…). Amounts live in fee structures.
 * `isTransport` heads are optional services: only students who use transport are billed,
 * and their own monthly transport fee (from the stoppage) is used.
 */
export const feeHeadSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    nameKey: { type: String, required: true },
    isTransport: { type: Boolean, default: false, immutable: true },
    isOptional: { type: Boolean, default: false },
    // Annual amount entered once and divided over 12 months (Exam fee, Lab fee).
    spreadAnnually: { type: Boolean, default: false },
    // Deducted from new admissions only, never charged: becomes a concession entry on their invoices (Q-07).
    newAdmissionConcessionOnly: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId },
  },
  { timestamps: true, collection: 'fee_heads' }
);

feeHeadSchema.index({ nameKey: 1 }, { unique: true });
// At most one transport head per school.
feeHeadSchema.index({ isTransport: 1 }, { unique: true, partialFilterExpression: { isTransport: true } });

registerTenantModel('FeeHead', feeHeadSchema);
