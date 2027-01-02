import mongoose from 'mongoose';
import { registerTenantModel } from '../registry.js';

const { ObjectId } = mongoose.Schema.Types;
const isoDate = { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ };

// ---------- holidays & attendance (FR-029/030) ----------

/** A day (or range) without attendance: for the whole school, or only for some classes. */
export const holidaySchema = new mongoose.Schema(
  {
    academicYearId: { type: ObjectId, required: true },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    startDate: isoDate,
    endDate: isoDate,
    classIds: { type: [ObjectId], default: [] }, // empty = whole school
    createdBy: ObjectId,
  },
  { timestamps: true, collection: 'holidays' }
);
holidaySchema.index({ startDate: 1, endDate: 1 });

export const ATTENDANCE_STATUSES = Object.freeze(['PRESENT', 'ABSENT']);

export const studentAttendanceSchema = new mongoose.Schema(
  {
    academicYearId: { type: ObjectId, required: true },
    date: isoDate,
    classId: { type: ObjectId, required: true },
    sectionId: { type: ObjectId, required: true },
    enrollmentId: { type: ObjectId, required: true },
    studentId: { type: ObjectId, required: true },
    status: { type: String, enum: ATTENDANCE_STATUSES, required: true },
    markedBy: ObjectId,
  },
  { timestamps: true, collection: 'student_attendance' }
);
studentAttendanceSchema.index({ enrollmentId: 1, date: 1 }, { unique: true });
studentAttendanceSchema.index({ sectionId: 1, date: 1 });
studentAttendanceSchema.index({ studentId: 1, date: 1 });

export const STAFF_ATTENDANCE_STATUSES = Object.freeze(['PRESENT', 'ABSENT', 'LEAVE']);

export const staffAttendanceSchema = new mongoose.Schema(
  {
    date: isoDate,
    staffId: { type: ObjectId, required: true },
    status: { type: String, enum: STAFF_ATTENDANCE_STATUSES, required: true },
    markedBy: ObjectId,
  },
  { timestamps: true, collection: 'staff_attendance' }
);
staffAttendanceSchema.index({ staffId: 1, date: 1 }, { unique: true });
staffAttendanceSchema.index({ date: 1 });

// ---------- exams & marks (FR-032…035, Q-06) ----------

export const EXAM_TYPES = Object.freeze(['UNIT_TEST', 'HALF_YEARLY', 'ANNUAL', 'OTHER']);

const examSubjectSchema = new mongoose.Schema(
  {
    subjectId: { type: ObjectId, required: true },
    subjectName: { type: String, required: true },
    maxMarks: { type: Number, required: true, min: 1, max: 1000 },
    passMarks: { type: Number, required: true, min: 0 },
    date: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    startTime: { type: String, match: /^\d{2}:\d{2}$/ },
    endTime: { type: String, match: /^\d{2}:\d{2}$/ },
  },
  { _id: false }
);

/** One exam of one class (all its sections). Publishing locks the marks for everyone until it is unpublished. */
export const examSchema = new mongoose.Schema(
  {
    academicYearId: { type: ObjectId, required: true },
    classId: { type: ObjectId, required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameKey: { type: String, required: true },
    type: { type: String, enum: EXAM_TYPES, required: true },
    subjects: { type: [examSubjectSchema], default: [] },
    instructions: { type: String, trim: true, maxlength: 1000 },
    status: { type: String, enum: ['DRAFT', 'PUBLISHED'], default: 'DRAFT' },
    publishedAt: Date,
    publishedBy: ObjectId,
    createdBy: ObjectId,
    version: { type: Number, default: 0 },
    marksRevision: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'exams' }
);
examSchema.index({ academicYearId: 1, classId: 1, nameKey: 1 }, { unique: true });

export const examMarkSchema = new mongoose.Schema(
  {
    examId: { type: ObjectId, required: true },
    enrollmentId: { type: ObjectId, required: true },
    studentId: { type: ObjectId, required: true },
    sectionId: { type: ObjectId, required: true },
    subjectId: { type: ObjectId, required: true },
    marks: { type: Number, min: 0, default: null },
    absent: { type: Boolean, default: false },
    enteredBy: ObjectId,
  },
  { timestamps: true, collection: 'exam_marks' }
);
examMarkSchema.index({ examId: 1, enrollmentId: 1, subjectId: 1 }, { unique: true });
examMarkSchema.index({ examId: 1, sectionId: 1 });

// ---------- timetable & substitutions (FR-036) ----------

/** One period of a section's weekly timetable. The unique indexes are the last line of defence against clashes. */
export const timetableSlotSchema = new mongoose.Schema(
  {
    academicYearId: { type: ObjectId, required: true },
    classId: { type: ObjectId, required: true },
    sectionId: { type: ObjectId, required: true },
    day: { type: Number, required: true, min: 1, max: 6 }, // 1 = Monday … 6 = Saturday
    period: { type: Number, required: true, min: 1, max: 8 },
    subjectId: { type: ObjectId, required: true },
    teacherId: { type: ObjectId, default: null },
  },
  { timestamps: true, collection: 'timetable_slots' }
);
timetableSlotSchema.index({ academicYearId: 1, sectionId: 1, day: 1, period: 1 }, { unique: true });
timetableSlotSchema.index({ academicYearId: 1, teacherId: 1, day: 1, period: 1 }, { unique: true, partialFilterExpression: { teacherId: { $type: 'objectId' } } });

export const substitutionSchema = new mongoose.Schema(
  {
    academicYearId: { type: ObjectId, required: true },
    date: isoDate,
    period: { type: Number, required: true, min: 1, max: 8 },
    sectionId: { type: ObjectId, required: true },
    classId: { type: ObjectId, required: true },
    subjectId: { type: ObjectId, required: true },
    absentTeacherId: { type: ObjectId, required: true },
    substituteTeacherId: { type: ObjectId, required: true },
    assignedBy: ObjectId,
  },
  { timestamps: true, collection: 'substitutions' }
);
substitutionSchema.index({ date: 1, sectionId: 1, period: 1 }, { unique: true });
substitutionSchema.index({ date: 1, substituteTeacherId: 1, period: 1 }, { unique: true });

// ---------- homework & conduct (FR-037/038) ----------

export const homeworkSchema = new mongoose.Schema(
  {
    academicYearId: { type: ObjectId, required: true },
    classId: { type: ObjectId, required: true },
    sectionId: { type: ObjectId, required: true },
    subjectId: { type: ObjectId, required: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, trim: true, maxlength: 2000 },
    givenDate: isoDate,
    dueDate: isoDate,
    teacherName: String,
    createdBy: ObjectId,
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'homework' }
);
homeworkSchema.index({ sectionId: 1, givenDate: -1 });

const score = { type: Number, required: true, min: 0, max: 10, validate: Number.isInteger };

/** Weekly conduct of a student (four 0–10 scores and a remark), one record per week. */
export const conductRatingSchema = new mongoose.Schema(
  {
    academicYearId: { type: ObjectId, required: true },
    enrollmentId: { type: ObjectId, required: true },
    studentId: { type: ObjectId, required: true },
    sectionId: { type: ObjectId, required: true },
    weekStart: isoDate, // the Monday of the week
    studies: score,
    dress: score,
    discipline: score,
    hygiene: score,
    remarks: { type: String, trim: true, maxlength: 300 },
    ratedBy: ObjectId,
  },
  { timestamps: true, collection: 'conduct_ratings' }
);
conductRatingSchema.index({ enrollmentId: 1, weekStart: 1 }, { unique: true });
conductRatingSchema.index({ sectionId: 1, weekStart: 1 });

registerTenantModel('Holiday', holidaySchema);
registerTenantModel('StudentAttendance', studentAttendanceSchema);
registerTenantModel('StaffAttendance', staffAttendanceSchema);
registerTenantModel('Exam', examSchema);
registerTenantModel('ExamMark', examMarkSchema);
registerTenantModel('TimetableSlot', timetableSlotSchema);
registerTenantModel('Substitution', substitutionSchema);
registerTenantModel('Homework', homeworkSchema);
registerTenantModel('ConductRating', conductRatingSchema);
