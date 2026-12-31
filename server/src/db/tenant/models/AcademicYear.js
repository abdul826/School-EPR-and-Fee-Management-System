import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

/** Academic session, e.g. "2026-27" (Apr 2026 – Mar 2027 by default; start month is a school setting). */
export const academicYearSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, match: /^\d{4}-\d{2}$/ },
    startYear: { type: Number, required: true, unique: true, min: 2000, max: 2100 },
    startDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    endDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    isCurrent: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId },
  },
  { timestamps: true, collection: 'academic_years' }
);

// At most one current session per school.
academicYearSchema.index({ isCurrent: 1 }, { unique: true, partialFilterExpression: { isCurrent: true } });

registerTenantModel('AcademicYear', academicYearSchema);
