import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

/**
 * Class master (Nursery, LKG, Class 1 …). Not tied to a year: enrollments link a
 * student to a class for a given academic year. `order` drives promotion (next class).
 */
export const schoolClassSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    nameKey: { type: String, required: true, unique: true },
    order: { type: Number, required: true, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'classes' }
);

schoolClassSchema.index({ order: 1 });

export const sectionSchema = new mongoose.Schema(
  {
    classId: { type: mongoose.Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true, maxlength: 20 },
    nameKey: { type: String, required: true },
    classTeacherId: { type: mongoose.Schema.Types.ObjectId, default: null },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'sections' }
);

sectionSchema.index({ classId: 1, nameKey: 1 }, { unique: true });

export const subjectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    nameKey: { type: String, required: true, unique: true },
    code: { type: String, trim: true, uppercase: true, maxlength: 10 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'subjects' }
);

subjectSchema.index({ code: 1 }, { unique: true, partialFilterExpression: { code: { $type: 'string' } } });

registerTenantModel('SchoolClass', schoolClassSchema);
registerTenantModel('Section', sectionSchema);
registerTenantModel('Subject', subjectSchema);
