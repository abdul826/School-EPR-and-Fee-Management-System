import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

export const ADMISSION_STATUSES = Object.freeze(['NEW', 'CONTACTED', 'APPROVED', 'REJECTED']);
export const GENDERS = Object.freeze(['MALE', 'FEMALE', 'OTHER']);

const historySchema = new mongoose.Schema(
  {
    status: { type: String, enum: ADMISSION_STATUSES, required: true },
    note: { type: String, trim: true, maxlength: 1000 },
    byUserId: { type: mongoose.Schema.Types.ObjectId },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

/** "Apply for Admission" submissions from the public website (FR-002). */
export const admissionApplicationSchema = new mongoose.Schema(
  {
    applicationNo: { type: String, required: true, unique: true },
    studentName: { type: String, required: true, trim: true, maxlength: 120 },
    dateOfBirth: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    gender: { type: String, enum: GENDERS },
    classApplied: { type: String, required: true, trim: true, maxlength: 40 },
    parentName: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 20, index: true },
    email: { type: String, trim: true, lowercase: true, maxlength: 200 },
    address: { type: String, trim: true, maxlength: 300 },
    previousSchool: { type: String, trim: true, maxlength: 150 },
    message: { type: String, trim: true, maxlength: 1000 },
    status: { type: String, enum: ADMISSION_STATUSES, default: 'NEW' },
    history: { type: [historySchema], default: [] },
    studentId: { type: mongoose.Schema.Types.ObjectId, default: null },
    convertedAt: Date,
    source: { type: String, default: 'PUBLIC_SITE', maxlength: 30 },
    ipHash: { type: String, maxlength: 64 },
  },
  { timestamps: true, collection: 'admission_applications' }
);

admissionApplicationSchema.index({ status: 1, createdAt: -1 });
admissionApplicationSchema.index({ createdAt: -1 });

registerTenantModel('AdmissionApplication', admissionApplicationSchema);
