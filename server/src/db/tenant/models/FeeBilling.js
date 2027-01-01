import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

const { ObjectId } = mongoose.Schema.Types;
const paiseField = { type: Number, required: true, min: 0, validate: Number.isSafeInteger };

export const INVOICE_STATUSES = Object.freeze(['UNPAID', 'PARTIAL', 'PAID', 'CANCELLED']);

const lineSchema = new mongoose.Schema(
  {
    headId: ObjectId,
    headName: { type: String, required: true },
    type: { type: String, enum: ['REGULAR', 'EXTRA', 'PREV_DUE', 'LATE_FEE'], required: true },
    amountPaise: paiseField,
  },
  { _id: false }
);

/**
 * A bill for one student and one month (`MONTHLY`) or a single ad-hoc charge (`EXTRA`).
 * Amounts are copied from the fee structure at generation time, so later setup changes never alter old bills.
 * Lock rule (FR-021): once `paidPaise > 0` the lines can no longer change; only a reversal unlocks it.
 */
export const feeInvoiceSchema = new mongoose.Schema(
  {
    invoiceNo: { type: String, required: true },
    kind: { type: String, enum: ['MONTHLY', 'EXTRA'], default: 'MONTHLY' },
    studentId: { type: ObjectId, required: true },
    enrollmentId: { type: ObjectId, required: true },
    academicYearId: { type: ObjectId, required: true },
    classId: { type: ObjectId, required: true },
    sectionId: { type: ObjectId, required: true },
    billingPeriod: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    dueDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    lines: { type: [lineSchema], default: [] },
    grossPaise: paiseField,
    concessionPaise: { ...paiseField, default: 0 },
    netPaise: paiseField,
    paidPaise: { ...paiseField, default: 0 },
    balancePaise: paiseField,
    status: { type: String, enum: INVOICE_STATUSES, default: 'UNPAID' },
    // False once cancelled, so a replacement bill for the same month is allowed by the unique index.
    isLive: { type: Boolean, default: true },
    // True when this bill carries the student's previous dues; a unique index keeps it to one live bill per student.
    hasPrevDue: { type: Boolean, default: false },
    // The late fee is added to the bill as a LATE_FEE line by the first payment that settles it (frozen, ADR-030).
    lateFeeFrozen: { type: Boolean, default: false },
    // Write-offs / concessions added by hand and not reversed; such a bill is never regenerated or undone silently.
    manualConcessionCount: { type: Number, default: 0, min: 0 },
    generationBatchId: { type: ObjectId },
    // The rules used when the bill was made (ADR-018).
    policySnapshot: { type: mongoose.Schema.Types.Mixed },
    note: { type: String, maxlength: 300 },
    cancelledAt: Date,
    cancelledBy: ObjectId,
    cancelReason: { type: String, maxlength: 300 },
    createdBy: ObjectId,
    version: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'fee_invoices' }
);

feeInvoiceSchema.index({ invoiceNo: 1 }, { unique: true });
// One live monthly bill per student and month: makes generation idempotent even under races.
feeInvoiceSchema.index({ studentId: 1, billingPeriod: 1 }, { unique: true, partialFilterExpression: { kind: 'MONTHLY', isLive: true } });
// Previous dues are billed once: two runs that overlap cannot both attach them.
feeInvoiceSchema.index({ studentId: 1 }, { unique: true, partialFilterExpression: { hasPrevDue: true, isLive: true } });
feeInvoiceSchema.index({ generationBatchId: 1, isLive: 1 });
feeInvoiceSchema.index({ academicYearId: 1, classId: 1, sectionId: 1, billingPeriod: 1 });
feeInvoiceSchema.index({ studentId: 1, academicYearId: 1 });
feeInvoiceSchema.index({ generationBatchId: 1 });
feeInvoiceSchema.index({ enrollmentId: 1 });
// Bills that were cancelled no longer depend on the enrollment (promotion undo, see promotion.service).
feeInvoiceSchema.statics.dependencyFilter = () => ({ isLive: true });

/** Discounts and write-offs: always a record linked to an invoice, never a silent price change (Q-07). */
export const concessionSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['NEW_ADMISSION', 'WRITE_OFF', 'MANUAL'], required: true },
    studentId: { type: ObjectId, required: true },
    invoiceId: { type: ObjectId, required: true },
    headId: ObjectId,
    headName: String,
    amountPaise: { ...paiseField, min: 1 },
    percentBp: Number,
    reason: { type: String, maxlength: 300 },
    generationBatchId: ObjectId,
    approvedBy: ObjectId,
    revokedAt: Date,
    revokedBy: ObjectId,
    revokeReason: { type: String, maxlength: 300 },
  },
  { timestamps: true, collection: 'concessions' }
);

concessionSchema.index({ invoiceId: 1 });
concessionSchema.index({ studentId: 1, createdAt: -1 });
concessionSchema.index({ generationBatchId: 1 });

export const feeBatchSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['BULK', 'STUDENT'], required: true },
    academicYearId: { type: ObjectId, required: true },
    periods: { type: [String], default: [] },
    classIds: { type: [ObjectId], default: [] },
    sectionIds: { type: [ObjectId], default: [] },
    studentId: ObjectId,
    excludedHeadIds: { type: [ObjectId], default: [] },
    dueDay: Number,
    status: { type: String, enum: ['RUNNING', 'COMPLETED', 'FAILED', 'UNDONE'], default: 'RUNNING' },
    counts: {
      students: { type: Number, default: 0 },
      invoices: { type: Number, default: 0 },
      concessions: { type: Number, default: 0 },
      alreadyBilled: { type: Number, default: 0 },
      replaced: { type: Number, default: 0 },
      locked: { type: Number, default: 0 },
    },
    grossPaise: { type: Number, default: 0 },
    concessionPaise: { type: Number, default: 0 },
    undoneAt: Date,
    undoneBy: ObjectId,
    undoReason: { type: String, maxlength: 300 },
    createdBy: ObjectId,
    failureReason: String,
  },
  { timestamps: true, collection: 'fee_generation_batches' }
);

feeBatchSchema.index({ createdAt: -1 });

registerTenantModel('FeeInvoice', feeInvoiceSchema);
registerTenantModel('Concession', concessionSchema);
registerTenantModel('FeeGenerationBatch', feeBatchSchema);
