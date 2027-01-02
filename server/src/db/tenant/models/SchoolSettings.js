import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

const leaderSchema = new mongoose.Schema(
  {
    role: { type: String, trim: true, maxlength: 60 },
    name: { type: String, trim: true, maxlength: 120 },
    bio: { type: String, trim: true, maxlength: 300 },
  },
  { _id: false }
);

const whyUsItemSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, maxlength: 80 },
    text: { type: String, trim: true, maxlength: 300 },
  },
  { _id: false }
);

export const schoolSettingsSchema = new mongoose.Schema(
  {
    singletonKey: { type: String, default: 'settings', unique: true, immutable: true },
    branding: {
      name: { type: String, required: true, trim: true, maxlength: 150 },
      shortCode: { type: String, trim: true, maxlength: 4 },
      tagline: { type: String, trim: true, maxlength: 200 },
      logoUrl: { type: String, trim: true, maxlength: 500 },
      primaryColor: { type: String, default: '#2563EB', match: /^#[0-9A-Fa-f]{6}$/ },
      address: { type: String, trim: true, maxlength: 300 },
      phone: { type: String, trim: true, maxlength: 20 },
      email: { type: String, trim: true, lowercase: true, maxlength: 200 },
      admissionsOpen: { type: Boolean, default: false },
      highlights: { type: [String], default: [] },
      leadership: { type: [leaderSchema], default: [] },
    },
    // Content of the public landing page (FR-002); every section is optional and hidden when empty.
    publicSite: {
      aboutTitle: { type: String, trim: true, maxlength: 120 },
      aboutText: { type: String, trim: true, maxlength: 2000 },
      whyUsTitle: { type: String, trim: true, maxlength: 120 },
      whyUs: { type: [whyUsItemSchema], default: [] },
      feesNote: { type: String, trim: true, maxlength: 1000 },
    },
    academic: {
      maxClass: { type: Number, default: 10, min: 1, max: 12 },
      // Highest class the school teaches; students promoted out of it become PASSED_OUT.
      finalClassId: { type: mongoose.Schema.Types.ObjectId, default: null },
      sessionStartMonth: { type: Number, default: 4, min: 1, max: 12 },
      // Prefix for generated admission numbers (Q-13); falls back to the short code.
      admissionNoPrefix: { type: String, trim: true, uppercase: true, maxlength: 8 },
      timezone: { type: String, default: 'Asia/Kolkata' },
    },
    // Where fee payments are collected: UPI QR payee and the receipt number prefix (Phase 5).
    payments: {
      upiVpa: { type: String, trim: true, maxlength: 100 },
      upiPayeeName: { type: String, trim: true, maxlength: 100 },
      receiptPrefix: { type: String, trim: true, uppercase: true, maxlength: 8, default: 'RCP' },
    },
    // Results (Q-06): Pass/Fail and percentage; the pass rule is the school's own. Grade bands are optional.
    grading: {
      overallPassPercent: { type: Number, default: 33, min: 0, max: 100 },
      subjectPassRequired: { type: Boolean, default: true },
      gradeBands: { type: [{ _id: false, minPercent: { type: Number, min: 0, max: 100 }, grade: { type: String, trim: true, maxlength: 4 } }], default: [] },
    },
    // Online payments (Phase 6): can be turned on only while a gateway link is ACTIVE.
    paymentsOnline: {
      enabled: { type: Boolean, default: false },
    },
    // Fee rules are per school and audited on every change (ADR-018); nothing is hardcoded.
    feePolicies: {
      lateFee: {
        enabled: { type: Boolean, default: false },
        perDayPaise: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
        graceDays: { type: Number, default: 0, min: 0, max: 365 },
        maxCapPaise: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
      },
      midSessionAdmission: {
        defaultPolicy: { type: String, enum: ['FULL_ANNUAL', 'REMAINING_MONTHS', 'PRORATED'], default: 'FULL_ANNUAL' },
        headOverrides: {
          type: [new mongoose.Schema({ feeHeadId: mongoose.Schema.Types.ObjectId, policy: { type: String, enum: ['FULL_ANNUAL', 'REMAINING_MONTHS', 'PRORATED'] } }, { _id: false })],
          default: [],
        },
      },
    },
  },
  { timestamps: true, collection: 'school_settings' }
);

registerTenantModel('SchoolSettings', schoolSettingsSchema);
