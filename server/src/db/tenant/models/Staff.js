import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

export const STAFF_TYPES = Object.freeze(['TEACHING', 'NON_TEACHING']);

/** Teachers and non-teaching staff. Teachers may get a TEACHER login (`userId`). */
export const staffSchema = new mongoose.Schema(
  {
    employeeCode: { type: String, required: true, trim: true, maxlength: 30 },
    employeeCodeKey: { type: String, required: true },
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    staffType: { type: String, enum: STAFF_TYPES, required: true },
    designation: { type: String, trim: true, maxlength: 80 },
    phone: { type: String, trim: true, maxlength: 20 },
    email: { type: String, trim: true, lowercase: true, maxlength: 200 },
    gender: { type: String, enum: ['MALE', 'FEMALE', 'OTHER'] },
    joiningDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    address: { type: String, trim: true, maxlength: 300 },
    monthlySalaryPaise: { type: Number, min: 0, validate: Number.isSafeInteger },
    userId: { type: mongoose.Schema.Types.ObjectId, default: null },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId },
  },
  { timestamps: true, collection: 'staff' }
);

staffSchema.index({ employeeCodeKey: 1 }, { unique: true });
staffSchema.index({ staffType: 1, isActive: 1, fullName: 1 });

registerTenantModel('Staff', staffSchema);
