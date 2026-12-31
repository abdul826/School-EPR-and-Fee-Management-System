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

const structureItemSchema = new mongoose.Schema(
  {
    feeHeadId: { type: mongoose.Schema.Types.ObjectId, required: true },
    headName: { type: String, required: true },
    isTransport: { type: Boolean, default: false },
    isOptional: { type: Boolean, default: false },
    // Charge: amount per month, or per year when `spread`. Concession: flat amount (same rule) or `percentBp`.
    amountPaise: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
    spread: { type: Boolean, default: false },
    // Deducted from new admissions only, never charged (Q-07).
    newAdmissionConcessionOnly: { type: Boolean, default: false },
    percentBp: { type: Number, min: 0, max: 10_000, validate: Number.isSafeInteger },
    // Exact per-month amounts, first session month first; computed on save so Σ = annual.
    installmentsPaise: { type: [Number], default: [] },
  },
  { _id: false }
);

/** What a class pays in an academic year. Invoices copy these amounts, so later edits never change old bills. */
export const feeStructureSchema = new mongoose.Schema(
  {
    academicYearId: { type: mongoose.Schema.Types.ObjectId, required: true },
    classId: { type: mongoose.Schema.Types.ObjectId, required: true },
    items: { type: [structureItemSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId },
    updatedBy: { type: mongoose.Schema.Types.ObjectId },
  },
  { timestamps: true, collection: 'fee_structures' }
);

feeStructureSchema.index({ academicYearId: 1, classId: 1 }, { unique: true });

registerTenantModel('FeeStructure', feeStructureSchema);
