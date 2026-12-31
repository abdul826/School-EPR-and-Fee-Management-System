import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

const { ObjectId } = mongoose.Schema.Types;

const changeSchema = new mongoose.Schema(
  {
    studentId: { type: ObjectId, required: true },
    fromEnrollmentId: { type: ObjectId, required: true },
    toEnrollmentId: { type: ObjectId, default: null },
    outcome: { type: String, enum: ['PROMOTED', 'RETAINED', 'PASSED_OUT'], required: true },
    previousStudentStatus: { type: String, required: true },
  },
  { _id: false }
);

/** One "Promote Class" action — everything needed to undo it exactly (ADR-027). */
export const promotionBatchSchema = new mongoose.Schema(
  {
    fromAcademicYearId: { type: ObjectId, required: true },
    toAcademicYearId: { type: ObjectId, required: true },
    sourceClassId: { type: ObjectId, required: true },
    sourceSectionId: { type: ObjectId, required: true },
    targetClassId: { type: ObjectId, default: null },
    targetSectionId: { type: ObjectId, default: null },
    passOut: { type: Boolean, default: false },
    changes: { type: [changeSchema], default: [] },
    counts: { promoted: Number, retained: Number, passedOut: Number },
    createdBy: { type: ObjectId },
    isUndone: { type: Boolean, default: false },
    undoneAt: Date,
    undoneBy: ObjectId,
    undoReason: { type: String, maxlength: 500 },
  },
  { timestamps: true, collection: 'promotion_batches' }
);

promotionBatchSchema.index({ fromAcademicYearId: 1, sourceSectionId: 1, createdAt: -1 });
promotionBatchSchema.index({ toAcademicYearId: 1, createdAt: -1 });

registerTenantModel('PromotionBatch', promotionBatchSchema);
