import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

export const SCHOOL_ROLES = Object.freeze([
  'SCHOOL_SUPER_ADMIN',
  'SCHOOL_ADMIN',
  'TEACHER',
  'PARENT',
  'STUDENT',
]);

export const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, trim: true, lowercase: true, maxlength: 200 },
    phone: { type: String, trim: true, maxlength: 20 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: SCHOOL_ROLES, required: true, index: true },
    mustChangePassword: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    // Incremented on password change/reset/deactivation; access tokens carrying an older value are rejected.
    sessionVersion: { type: Number, default: 0 },
    passwordChangedAt: Date,
    createdBy: { type: mongoose.Schema.Types.ObjectId },
    failedLogins: { type: Number, default: 0 },
    lockedUntil: Date,
    lastLoginAt: Date,
    // TEACHER → staff record; PARENT → every child linked to this guardian phone (Q-14).
    staffId: { type: mongoose.Schema.Types.ObjectId, default: null },
    linkedStudentIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'users' }
);

userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' }, deletedAt: null } }
);
userSchema.index(
  { phone: 1 },
  { unique: true, partialFilterExpression: { phone: { $type: 'string' }, deletedAt: null } }
);

userSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.passwordHash;
    delete ret.__v;
    return ret;
  },
});

registerTenantModel('User', userSchema);
