import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

const { ObjectId } = mongoose.Schema.Types;
const paise = { type: Number, required: true, min: 0, validate: Number.isSafeInteger };

export const PAYMENT_METHODS = Object.freeze(['CASH', 'UPI', 'CHEQUE', 'CREDIT', 'RAZORPAY']);
export const PAYMENT_STATUSES = Object.freeze(['SUCCESS', 'PENDING_CLEARANCE', 'VOIDED', 'BOUNCED', 'REFUNDED']);

const allocationSchema = new mongoose.Schema(
  {
    invoiceId: { type: ObjectId, required: true },
    invoiceNo: String,
    billingPeriod: String,
    label: String,
    // What this payment took off the bill, including the late fee frozen onto it by this payment.
    appliedPaise: paise,
    lateFeeAddedPaise: { type: Number, default: 0, min: 0 },
    balanceAfterPaise: paise,
  },
  { _id: false }
);

/**
 * Money received from (or settled for) a student. Cash / UPI are applied to the oldest dues first (FIFO);
 * cheques wait in PENDING_CLEARANCE and are applied when cleared (Q-05). Voided payments stay on record (FR-026).
 */
export const paymentSchema = new mongoose.Schema(
  {
    studentId: { type: ObjectId, required: true },
    academicYearId: { type: ObjectId, required: true },
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    status: { type: String, enum: PAYMENT_STATUSES, required: true },
    amountPaise: paise,
    paymentDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    utr: { type: String, trim: true, maxlength: 60 },
    cheque: { number: String, bank: String, chequeDate: String },
    note: { type: String, trim: true, maxlength: 300 },
    allocations: { type: [allocationSchema], default: [] },
    creditAddedPaise: { type: Number, default: 0, min: 0 },
    creditUsedPaise: { type: Number, default: 0, min: 0 },
    receiptId: ObjectId,
    receiptNo: String,
    receiptSerial: Number,
    idempotencyKey: String,
    collectedBy: ObjectId,
    collectedByName: String,
    clearedAt: Date,
    clearedBy: ObjectId,
    bounce: { at: Date, by: ObjectId, reason: String },
    void: { at: Date, by: ObjectId, reason: String },
    // Online payment (Phase 6): what Razorpay knows about it.
    razorpay: { orderId: String, paymentId: String, accountId: String, intentId: ObjectId, signatureVerified: Boolean },
    refund: { at: Date, by: ObjectId, reason: String, refundId: String },
  },
  { timestamps: true, collection: 'payments' }
);

paymentSchema.index({ studentId: 1, createdAt: -1 });
paymentSchema.index({ paymentDate: 1, receiptSerial: 1 });
paymentSchema.index({ academicYearId: 1, receiptSerial: 1 });
paymentSchema.index({ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
paymentSchema.index({ 'allocations.invoiceId': 1, status: 1 });
// One Razorpay payment can never become two payments here, whichever of verify / webhook / reconciliation sees it first.
paymentSchema.index({ 'razorpay.paymentId': 1 }, { unique: true, partialFilterExpression: { 'razorpay.paymentId': { $type: 'string' } } });

/** Frozen copy of what was printed; only the status may change (void). */
export const receiptSchema = new mongoose.Schema(
  {
    academicYearId: { type: ObjectId, required: true },
    receiptSerial: { type: Number, required: true },
    receiptNo: { type: String, required: true },
    paymentId: { type: ObjectId, required: true },
    studentId: { type: ObjectId, required: true },
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    status: { type: String, enum: ['VALID', 'VOID'], default: 'VALID' },
    voidedAt: Date,
    issuedAt: { type: Date, default: Date.now },
    issuedBy: ObjectId,
  },
  { timestamps: true, collection: 'receipts' }
);

receiptSchema.index({ academicYearId: 1, receiptSerial: 1 }, { unique: true });
receiptSchema.index({ paymentId: 1 }, { unique: true });

const ALLOWED = new Set(['status', 'voidedAt', 'updatedAt']);
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate']) {
  receiptSchema.pre(op, function onlyVoid() {
    const update = this.getUpdate() ?? {};
    const keys = Object.keys(update).flatMap((k) => (k.startsWith('$') ? Object.keys(update[k] ?? {}) : [k]));
    if (keys.some((k) => !ALLOWED.has(k))) throw new Error('Issued receipts cannot be edited; void the payment instead');
  });
}
for (const op of ['deleteOne', 'deleteMany', 'findOneAndDelete', 'replaceOne']) {
  receiptSchema.pre(op, function blockDelete() {
    throw new Error('Issued receipts cannot be deleted');
  });
}

/** Append-only wallet history (advance credit): every addition, use and reversal is traceable to a payment. */
export const creditLedgerSchema = new mongoose.Schema(
  {
    studentId: { type: ObjectId, required: true },
    type: { type: String, enum: ['ADDED', 'USED', 'REVERSED'], required: true },
    amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    balanceAfterPaise: paise,
    paymentId: { type: ObjectId, required: true },
    note: String,
    createdBy: ObjectId,
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'credit_ledger' }
);

creditLedgerSchema.index({ studentId: 1, createdAt: 1 });
creditLedgerSchema.index({ paymentId: 1 });

/** Replays of the same request return the first answer instead of paying twice (ADR-009). */
export const idempotencySchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    scope: { type: String, required: true },
    requestHash: { type: String, required: true },
    status: { type: String, enum: ['IN_PROGRESS', 'DONE'], default: 'IN_PROGRESS' },
    response: mongoose.Schema.Types.Mixed,
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'idempotency_keys' }
);

idempotencySchema.index({ key: 1, scope: 1 }, { unique: true });
idempotencySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * An online payment attempt: the amount is computed by the server when the order is created (never taken from the
 * client) and the order is created at the school's own Razorpay account.
 */
export const paymentIntentSchema = new mongoose.Schema(
  {
    studentId: { type: ObjectId, required: true },
    academicYearId: { type: ObjectId, required: true },
    upTo: { type: String, required: true },
    amountPaise: paise,
    razorpayOrderId: { type: String, required: true },
    accountId: String,
    status: { type: String, enum: ['CREATED', 'PAID', 'FAILED', 'EXPIRED', 'NEEDS_ATTENTION'], default: 'CREATED' },
    createdBy: { type: ObjectId, required: true },
    expiresAt: { type: Date, required: true },
    paymentId: ObjectId,
    razorpayPaymentId: String,
    failure: { at: Date, code: String, reason: String },
  },
  { timestamps: true, collection: 'payment_intents' }
);

paymentIntentSchema.index({ razorpayOrderId: 1 }, { unique: true });
paymentIntentSchema.index({ studentId: 1, status: 1, createdAt: -1 });
paymentIntentSchema.index({ status: 1, createdAt: 1 });

/** Every gateway webhook event is processed once: a repeat of the same event id only gets the stored answer. */
export const webhookEventSchema = new mongoose.Schema(
  {
    provider: { type: String, default: 'RAZORPAY' },
    eventId: { type: String, required: true },
    type: { type: String, required: true },
    payloadHash: String,
    // Set when processing starts, so an event whose worker died can be taken over by Razorpay's retry.
    claimedAt: { type: Date, default: Date.now },
    processedAt: Date,
    result: String,
  },
  { timestamps: true, collection: 'webhook_events' }
);

webhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });
webhookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });

/**
 * Money returned to a parent through Razorpay. Only full refunds are supported: the payment's effects on the bills are
 * taken back together with it, so a refund that is sent but not yet booked is kept visible (REVERSAL_FAILED) and retried.
 */
export const refundSchema = new mongoose.Schema(
  {
    paymentId: { type: ObjectId, required: true },
    razorpayPaymentId: String,
    razorpayRefundId: String,
    amountPaise: paise,
    status: { type: String, enum: ['PENDING', 'COMPLETE', 'REVERSAL_FAILED', 'FAILED'], default: 'PENDING' },
    source: { type: String, enum: ['STAFF', 'RAZORPAY'], default: 'STAFF' },
    reason: { type: String, maxlength: 300 },
    error: String,
    createdBy: ObjectId,
  },
  { timestamps: true, collection: 'refunds' }
);

// One live refund per payment; a failed attempt frees the slot again.
refundSchema.index({ paymentId: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['PENDING', 'COMPLETE', 'REVERSAL_FAILED'] } } });
refundSchema.index({ razorpayRefundId: 1 }, { unique: true, partialFilterExpression: { razorpayRefundId: { $type: 'string' } } });

registerTenantModel('Payment', paymentSchema);
registerTenantModel('Refund', refundSchema);
registerTenantModel('WebhookEvent', webhookEventSchema);
registerTenantModel('PaymentIntent', paymentIntentSchema);
registerTenantModel('Receipt', receiptSchema);
registerTenantModel('CreditLedger', creditLedgerSchema);
registerTenantModel('IdempotencyKey', idempotencySchema);
