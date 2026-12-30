# 07 — Database Design (MongoDB & Mongoose — Transcript-Updated)

**Engine:** MongoDB (Replica Set `rs0` for ACID financial transactions) + Mongoose  
**Status:** `[PROPOSED IMPLEMENTATION]` — Designed to faithfully support every confirmed workflow in `https://youtu.be/NgqRWqiO5ls` (`0:00–45:32`).

---

## Complete Collection Inventory (30 Collections)

### A. System, Auth & Organization
1. **`school_settings`** — `schoolName`, `logoUrl`, `address`, `phone`, `email`, `website`, `maxClass` (default `10`, controls Promotion Pass-Out), `upiVpa`, `upiMerchantName`, `lateFeePerDay` (default `10`, `.env` fallback), `enableRazorpayUi` (default `false`), `invoicePrefix`, `receiptPrefix`, `gradeScale[]`, `whatsappDailyLimit` (default `250`), `backupSchedule` (`'0 2 * * *'`), `gdriveConnected` (Boolean).
2. **`users`** — `fullName`, `email` (sparse unique), `phone` (sparse unique, E.164), `passwordHash` (`select: false`), `role` (`'SUPERADMIN' | 'ADMIN' | 'TEACHER' | 'PARENT' | 'STUDENT'`), `hasPortalAccess` (Boolean — drives green badge `6:12`), `mustChangePassword` (Boolean, `[RECOMMENDED]`), `isActive`, `linkedStudentIds[]`, `studentProfileId`, `staffProfileId`, `whatsappOptOut`, `lastLoginAt`, `deletedAt`.
3. **`refresh_sessions`** — `userId`, `tokenHash` (unique), `expiresAt` (TTL index), `revokedAt`.
4. **`academic_years`** — `name` (`'2026-27'`, unique), `startDate`, `endDate`, `isActive` (partial unique `true`).
5. **`audit_logs`** — Immutable: `actorId`, `actorRole`, `action` (e.g. `PDF_EXPORTED`, `ATTENDANCE_MARKED`, `CONCESSION_WRITEOFF`, `FEE_GENERATED`, `FEE_GENERATION_UNDONE`, `PAYMENT_RECORDED`, `PAYMENT_VOIDED`, `PROMOTION_RUN`, `PROMOTION_UNDONE`, `BACKUP_DOWNLOADED`, `BACKUP_RESTORED`, `STUDENT_REPORTED_LEFT`), `entityType`, `entityId`, `metadata`, `reason`, `ip`, `createdAt`.
6. **`counters`** — `_id` (e.g. `'receipt_2026'`, `'invoice_2026'`, `'tc_2026'`, `'bonafide_2026'`, `'store_2026'`), `seq` (Number). Atomic `$inc`.
7. **`backup_logs`** — `fileName`, `sizeBytes`, `trigger` (`'MANUAL' | 'SCHEDULED_2AM'`), `gdriveStatus` (`'UPLOADED' | 'SKIPPED' | 'FAILED'`), `mode` (`'BACKUP' | 'RESTORE_MERGE' | 'RESTORE_REPLACE'`), `dbName`, `actorId`, `status`, `errorMessage`, `createdAt`.

### B. Admissions, People, Promotion & Transport
8. **`admission_applications`** — Public website submissions: `studentName`, `dob`, `gender`, `applyingClass`, `guardianName`, `guardianPhone`, `guardianEmail?`, `address`, `previousSchool?`, `status` (`'NEW' | 'CONTACTED' | 'APPROVED' | 'REJECTED'`), `reviewedBy`, `convertedStudentId`, `createdAt`.
9. **`classes`** — `name`, `numericOrder`, `academicYearId`, `isArchived`. Unique `{ academicYearId, name }`.
10. **`sections`** — `classId`, `name`, `roomNumber`, `capacity`, `classTeacherId`, `isArchived`. Unique `{ classId, name }`.
11. **`buses`** — `busNumber` (unique), `driverName`, `driverPhone`, `capacity`, `routeNotes`, `isActive`.
12. **`stoppages`** — `name` (unique, e.g., `'Ashok Vihar'`, `'Main Delhi'`), `busId`, `defaultMonthlyFee`, `transportMode` (`'BUS' | 'VAN' | 'AUTO' | 'OTHER'`), `isActive`.
13. **`staff_profiles`** — `userId` (unique), `employeeCode` (unique), `designation`, `department`, `staffType` (`'TEACHING' | 'NON_TEACHING'`), `baseMonthlySalary`, `joiningDate`, `photoUrl`, `isActive`, `deletedAt`.
14. **`students`** — `admissionNo` (unique), `rollNo`, `firstName`, `lastName`, `gender`, `category` (`'GENERAL' | 'OBC' | 'EWS' | 'SC' | 'ST' | 'OTHER'`), `subCategory` (String, `IMG-04`), `dob`, `address`, `photoUrl`, `academicYearId`, `classId`, `sectionId`, `guardianName`, `guardianPhone`, `guardianEmail`, `guardianUserIds[]`, `usesTransport` (Boolean), `transportMode` (`'BUS' | 'WALK' | 'SELF' | 'OTHER'`), `busId`, `stoppageId`, `stoppageName`, `transportFee` (Number), `previousSessionDues` (Number), **`advanceCreditBalance`** (Number, default `0`, `min: 0`), `isNewAdmission` (Boolean — drives *"Concession Only New Admission"* `12:46`), `status` (`'ACTIVE' | 'LEFT' | 'PASSED_OUT' | 'INACTIVE'`), `leftInfo` (`{ leftDate, reason, previousStatus, tcIssuedAt, tcNo, tcRemarks, duesAtExit }`), `teacherReportFlag` (`{ isFlagged, reportedBy, reason, reportedAt, resolvedAt }`), **`deletedAt`** (Recycle Bin soft delete!), `deletedBy`.
    - Indexes: `{ classId: 1, sectionId: 1, status: 1, deletedAt: 1 }`, `{ gender: 1, category: 1 }`, `{ usesTransport: 1, stoppageId: 1 }`, `{ 'teacherReportFlag.isFlagged': 1 }`, text index on name/admissionNo/guardianPhone.
15. **`promotion_batches`** — Supports **`Undo Promotion`** (`4:31`): `fromAcademicYearId`, `toAcademicYearId`, `sourceClassId`, `sourceSectionId`, `targetClassId`, `targetSectionId`, `maxClassUsed`, `changes[]` (`{ studentId, oldClassId, oldSectionId, oldYearId, oldStatus, newStatus: 'PROMOTED' | 'RETAINED' | 'PASSED_OUT' }`), `isUndone` (Boolean), `undoneAt`, `createdBy`, `createdAt`.
16. **`certificates`** — Immutable log for **TC & Bonafide** (`7:24`, `34:45`): `certNo` (unique), `type` (`'TC' | 'BONAFIDE'`), `studentId`, `purpose`, `remarks`, `duesSnapshot`, `duesWiped` (Boolean), `issuedBy`, `issuedAt`.

### C. Smart Fee Setup, Billing, Payments, Credit & WhatsApp
17. **`fee_heads`** — Custom heads (`11:45`): `name` (unique, e.g., `'Tuition'`, `'Exam'`, `'Lab'`, `'Transport'`), `isOptional` (Boolean), `defaultSpreadBy12` (Boolean), `newAdmissionConcessionOnly` (Boolean), `isSystem` (Boolean), `isActive`.
18. **`fee_structures`** — `name`, `academicYearId`, `classId`, `items[]` (`{ feeHeadId, headName, amount, isAnnualSpread12, monthlyAmount, isOptional, newAdmissionConcessionOnly }`), `totalMonthlyAmount`, `isActive`.
19. **`fee_generation_batches`** — Supports **`Undo Last Generation`** (`13:38`): `billingPeriods[]` (`['2026-11', ...]`), `classIds[]`, `studentId` (null if bulk, set if single-student regen), `excludedFeeHeadIds[]`, `dueDate`, `lateFeePerDayUsed`, `createdCount`, `skippedCount`, `isUndone`, `createdBy`, `createdAt`.
20. **`fee_invoices`** — `invoiceNo` (unique), `generationBatchId`, `studentId`, `academicYearId`, `classId`, `sectionId`, `billingPeriod` (`'YYYY-MM'`), `lineItems[]` (`{ headName, amount, type: 'REGULAR' | 'EXTRA_CHARGE' | 'PREV_DUE' }`), `baseAmount`, `extraChargesAmount`, `concessionAmount`, `lateFeeAmount`, `netPayable`, `paidAmount`, `advanceCreditUsed`, `balanceDue`, `dueDate`, `isLocked` (Boolean — **`true` whenever non-voided `paidAmount > 0`**, enforces Bill Lock rule `18:50`!), `status` (`'UNPAID' | 'PARTIAL' | 'PAID' | 'VOID'`), `voidReason`, `createdBy`, timestamps.
    - Partial unique index: `{ studentId: 1, billingPeriod: 1 }` where `status !== 'VOID'` (plus support for multiple ad-hoc extra charges as line items or separate charge type).
21. **`concessions`** — Records write-offs (`10:10`, `20:30`) & discounts: `studentId`, `invoiceId?`, `source` (`'WRITE_OFF' | 'NEW_ADMISSION' | 'MANUAL' | 'SCHOLARSHIP'`), `title`, `discountType` (`'FLAT' | 'PERCENTAGE'`), `value`, `appliedAmount`, `reason`, `approvedBy`, `isRevoked`, timestamps.
22. **`payments`** — `paymentNo` (unique), `studentId`, `invoiceAllocations[]` (`{ invoiceId, amount }`), `grossAmountPaid`, `advanceCreditAdded` (surplus when `grossAmountPaid > totalDue` `15:52`), `advanceCreditConsumed`, `method` (`'CASH' | 'UPI' | 'CHEQUE' | 'RAZORPAY' | 'ADVANCE_CREDIT'`), `status` (`'VERIFIED' | 'PENDING_CLEARANCE' | 'VOIDED' | 'BOUNCED' | 'FAILED'`), `paymentDate` (editable for backdating `10:45`), `utrReference`, `chequeDetails` (`{ chequeNumber, bankName, chequeDate, clearedAt, bounceReason }`), `razorpay` (`{ orderId, paymentId, signatureVerified }`), `receiptNo` (sequential numeric/formatted for **range filter `100–200`** `16:18`!), `receiptSerial` (Number, indexed), `voidReason`, `voidedBy`, `voidedAt`, `recordedBy`, timestamps.
    - Indexes: sparse unique `{ 'razorpay.paymentId': 1 }`, `{ receiptSerial: 1 }`, `{ paymentDate: -1, method: 1 }`, `{ studentId: 1, status: 1 }`.
23. **`receipts`** — Immutable Half-A4 snapshot (`10:55`): `receiptNo` (unique), `receiptSerial` (unique Number), `paymentId` (unique), `studentSnapshot`, `schoolSnapshot`, `allocationsSnapshot[]`, `advanceCreditSnapshot`, `method`, `utrReference`, `issuedAt`, `verificationHash`.
24. **`whatsapp_logs`** — `studentId`, `invoiceId?`, `receiptId?`, `recipientPhone`, `messageType` (`'RECEIPT' | 'DEFAULTER_REMINDER'`), `templateName`, `providerMessageId` (sparse unique `wamid`), `mode` (`'LIVE' | 'SANDBOX'`), `status` (`'QUEUED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' | 'SANDBOX_LOGGED'`), `errorMessage`, `sentAt`, `deliveredAt`, `readAt`.

### D. Attendance, Holidays, Academics, Homework & Conduct
25. **`student_attendance`** & **`staff_attendance`** — Daily records with `'YYYY-MM-DD'` strings; unique `{ studentId: 1, date: 1 }` and `{ staffId: 1, date: 1 }`. Statuses: `PRESENT`, `ABSENT`, `LATE`, `HALF_DAY`, `EXCUSED`, `ON_LEAVE`. Optional `source: 'MANUAL' | 'BIOMETRIC'` hook.
26. **`holidays`** — `title`, `startDate` (`'YYYY-MM-DD'`), `endDate`, `scope` (`'WHOLE_SCHOOL' | 'CLASS_SPECIFIC'`), `classIds[]`, `description`, `createdBy`.
27. **`subjects`** — `name`, `code` (unique), `type`, `defaultMaxMarks`, `defaultPassMarks`, `assignments[]` (`{ classId, sectionId?, teacherId? }`), `isArchived`.
28. **`exams`** & **`exam_marks`** — `exams`: `name`, `examType` (`'UNIT_TEST' | 'HALF_YEARLY' | 'ANNUAL'`), `academicYearId`, `classId`, `sectionId?`, **`finalWeightagePct`** (`25:41`), `subjects[]` (`{ subjectId, maxMarks, passMarks, examDate?, startTime?, endTime? }`), `status` (`'UNPUBLISHED' | 'PUBLISHED'`), `publishedAt`. `exam_marks`: unique `{ examId, studentId, subjectId }`, `obtainedMarks`, `isAbsent`, `percentage`, `grade`, `isPass`, `remark`. *(Class/section **1st, 2nd, 3rd ranks** computed dynamically or cached on publish.)*
29. **`timetables`** & **`substitutions`** & **`homework`** & **`conduct_ratings`**:
    - `timetables`: `academicYearId`, `classId`, `sectionId`, `dayOfWeek` (`1–6`), `periodNo` (`1–8`), `subjectId`, `teacherId`. **Unique `{ academicYearId, dayOfWeek, periodNo, teacherId }`** enforces **zero teacher clash** at the DB layer!
    - `substitutions`: `date` (`'YYYY-MM-DD'`), `absentTeacherId`, `classId`, `sectionId`, `periodNo`, `substituteTeacherId`, `assignedBy`.
    - `homework`: `classId`, `sectionId`, `subjectId`, `teacherId`, `title`, `description`, `dueDate`, `attachments[]`, `createdAt`.
    - `conduct_ratings`: `studentId`, `teacherId`, `weekStartDate` (`'YYYY-MM-DD'`), `studiesScore` (0–10), `dressScore` (0–10), **`disciplineScore`** (0–10, `IMG-24`), `hygieneScore` (0–10), `remarks`, `updatedAt`.

### E. Store & Sales, Salaries, Expenses & Real-Time Chat
30. **`store_items`**, **`store_sales`**, **`salary_payments`**, **`general_expenses`**, **`chat_rooms`**, **`chat_messages`**:
    - `store_items`: `name` (e.g., `'Diary'`, `'Tie'`, `'Belt'`), `sku`, `unitPrice`, `stockQty`, `isActive`.
    - `store_sales`: `billNo` (unique), `studentId`, `items[]` (`{ itemId, name, qty, unitPrice, lineTotal }`), `totalAmount`, `paymentMethod`, `saleDate`, `recordedBy`.
    - `salary_payments`: `staffId`, `month` (`'YYYY-MM'`), `amount`, `deductions`, `netPaid`, `status` (`'PENDING' | 'PAID'`), `paidAt`, `batchId` (for **Bulk Pay**), `method`, `recordedBy`. Unique `{ staffId, month }`.
    - `general_expenses`: `title`, `category` (`'FUEL' | 'MAINTENANCE' | 'EVENT' | 'UTILITY' | 'OTHER'`), `amount`, `expenseDate`, `notes`, `recordedBy`.
    - `chat_rooms`: `type` (`'ANNOUNCEMENT' | 'DIRECT' | 'GROUP'`), `name`, `participantIds[]` (staff only), `lastMessagePreview`, `lastMessageAt`.
    - `chat_messages`: `roomId`, `senderId`, `content`, `readByIds[]`, `createdAt`.

*(Note: Grouped cleanly in Section E; total logical collections = **36** Mongoose models when counting paired sub-domains individually — zero monolithic blobs!)*
