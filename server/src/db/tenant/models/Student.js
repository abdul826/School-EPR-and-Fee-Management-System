import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

const { ObjectId } = mongoose.Schema.Types;

export const STUDENT_STATUSES = Object.freeze(['ACTIVE', 'LEFT', 'PASSED_OUT']);
export const CATEGORIES = Object.freeze(['GENERAL', 'OBC', 'SC', 'ST', 'EWS', 'OTHER']);
export const ENROLLMENT_STATUSES = Object.freeze(['ENROLLED', 'PROMOTED', 'RETAINED', 'PASSED_OUT', 'LEFT']);

/** Student identity. Class/section/roll per year live in `student_enrollments` (ADR-011). */
export const studentSchema = new mongoose.Schema(
  {
    admissionNo: { type: String, required: true, trim: true, maxlength: 30 },
    admissionNoKey: { type: String, required: true },
    firstName: { type: String, required: true, trim: true, maxlength: 60 },
    lastName: { type: String, trim: true, maxlength: 60 },
    gender: { type: String, enum: ['MALE', 'FEMALE', 'OTHER'], required: true },
    dob: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    category: { type: String, enum: CATEGORIES },
    subCategory: { type: String, trim: true, maxlength: 40 },
    address: { type: String, trim: true, maxlength: 300 },
    guardian: {
      name: { type: String, required: true, trim: true, maxlength: 120 },
      fatherName: { type: String, trim: true, maxlength: 120 },
      motherName: { type: String, trim: true, maxlength: 120 },
      phone: { type: String, required: true, trim: true, maxlength: 20 },
      email: { type: String, trim: true, lowercase: true, maxlength: 200 },
    },
    admissionDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    admissionAcademicYearId: { type: ObjectId, required: true },
    admissionApplicationId: { type: ObjectId },
    transport: {
      uses: { type: Boolean, default: false },
      modeId: { type: ObjectId },
      busId: { type: ObjectId },
      stoppageId: { type: ObjectId },
      monthlyFeePaise: { type: Number, min: 0, validate: Number.isSafeInteger },
    },
    previousDuesPaise: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
    // Advance credit wallet (cache of the append-only credit ledger); changes only inside payment transactions.
    creditBalancePaise: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
    status: { type: String, enum: STUDENT_STATUSES, default: 'ACTIVE' },
    currentEnrollmentId: { type: ObjectId },
    parentUserId: { type: ObjectId, default: null },
    leftInfo: {
      leftDate: String,
      reason: String,
      previousStatus: String,
      tcCertificateId: ObjectId,
    },
    teacherReport: {
      isFlagged: { type: Boolean, default: false },
      reason: String,
      reportedBy: ObjectId,
      reportedAt: Date,
      resolvedBy: ObjectId,
      resolvedAt: Date,
      resolutionNote: String,
    },
    createdBy: { type: ObjectId },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: ObjectId },
    deleteReason: { type: String, maxlength: 300 },
  },
  { timestamps: true, collection: 'students' }
);

// Admission numbers are unique among students that are not in the recycle bin.
studentSchema.index({ admissionNoKey: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });
studentSchema.index({ 'guardian.phone': 1 });
studentSchema.index({ status: 1, deletedAt: 1 });

/** One row per student per academic year — the academic history. */
export const enrollmentSchema = new mongoose.Schema(
  {
    studentId: { type: ObjectId, required: true },
    academicYearId: { type: ObjectId, required: true },
    classId: { type: ObjectId, required: true },
    sectionId: { type: ObjectId, required: true },
    rollNo: { type: Number, min: 1, max: 9999, default: null },
    status: { type: String, enum: ENROLLMENT_STATUSES, default: 'ENROLLED' },
    promotionBatchId: { type: ObjectId, default: null },
    enrolledAt: { type: Date, default: Date.now },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'student_enrollments' }
);

enrollmentSchema.index({ studentId: 1, academicYearId: 1 }, { unique: true });
enrollmentSchema.index({ academicYearId: 1, sectionId: 1, rollNo: 1 }, { unique: true, partialFilterExpression: { rollNo: { $type: 'number' } } });
enrollmentSchema.index({ academicYearId: 1, classId: 1, sectionId: 1, status: 1 });

registerTenantModel('Student', studentSchema);
registerTenantModel('StudentEnrollment', enrollmentSchema);
