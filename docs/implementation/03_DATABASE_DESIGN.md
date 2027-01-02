# 03 — Corrected Database Design

**Status:** Approved baseline. Supersedes `docs/07_DATABASE_DESIGN.md` where they conflict. Collections are introduced phase-by-phase; the "Phase" column says when.

## Global conventions

- **Money:** integer **paise** (`Number`, validated `Number.isSafeInteger`, `>= 0`). Field names end in `Paise` (e.g. `amountPaise`). UI formats with `en-IN`.
- **Dates:** business dates are `'YYYY-MM-DD'` strings in **Asia/Kolkata**; billing periods `'YYYY-MM'`; timestamps are UTC `Date`.
- **Soft delete:** `deletedAt`, `deletedBy` where Recycle Bin applies. Unique indexes are partial on `deletedAt: null`.
- **Audit:** every financial mutation writes `audit_logs` inside the same transaction.
- **IDs:** MongoDB ObjectId. Never exposed sequential IDs for public verification (signed tokens instead).
- No `schoolId` field inside tenant DBs (the database *is* the tenant boundary).

---

## A. Platform DB — `erp_platform`

| Collection | Key fields | Indexes | Phase |
|---|---|---|---|
| `schools` | `slug`, `name`, `dbName`, `status`, `contact{name,email,phone}`, `plan`, `subscription{}`, `customDomains[]`, `onboardedBy`, `suspendedReason` | `slug` unique, `dbName` unique | 1 |
| `platform_admins` | `fullName`, `email`, `passwordHash` (select:false), `isActive`, `mustChangePassword`, `sessionVersion`, `failedLogins`, `lockedUntil`, `passwordChangedAt`, `lastLoginAt` | `email` unique | 2 (implemented M2.2) |
| `platform_sessions` | `adminId`, `tokenHash`, `familyId`, `expiresAt`, `revokedAt` | `tokenHash` unique, TTL `expiresAt` | 2 |
| `platform_audit_logs` | `actorId`, `action`, `tenantId?`, `metadata`, `ip`, `createdAt` | `{tenantId, createdAt}` | 1 |
| `payment_gateway_links` | `tenantId`, `provider:'RAZORPAY'`, `strategy:'OAUTH'|'DEV_TEST_KEYS'`, `mode:'test'|'live'`, `accountId`, `publicKey`, `encryptedSecrets{iv,tag,data,keyVersion}`, `tokenExpiresAt`, `status` | `{provider, accountId, status}` (routing hint, not unique; ADR-032), `{tenantId, provider}` unique | 6 |

## B. Tenant DB — `erp_t_<slug>`

### B1. System & Auth
| Collection | Notes | Phase |
|---|---|---|
| `school_settings` | singleton: branding (`name`, `logoUrl`, `tagline`, `address`, leadership[], highlights[]), `academic{maxClass, sessionStartMonth, timezone}`, `upiVpa`, `upiPayeeName`, `feePolicies{ lateFee{enabled:false, perDayPaise, graceDays, maxCapPaise}, midSessionAdmission{defaultPolicy:'FULL_ANNUAL'|'REMAINING_MONTHS'|'PRORATED', headOverrides[{feeHeadId, policy}]} }` (implemented M4.1; default policy FULL_ANNUAL, late fee off; new-admission concessions live in fee-structure items; the spread remainder always goes to the first months, ADR-008), `grading{mode:'PASS_FAIL_PERCENT', overallPassPct, gradeBands[]}`, `paymentsOnline{enabled:false}`, `receiptPrefix`, `whatsapp{mode:'sandbox', dailyLimit}` — every change audited (ADR-018/020) | 1 (seed) / 4 / 7 |
| `users` | `fullName`, `email?`, `phone?` (E.164), `passwordHash` (select:false), `role` (`SCHOOL_SUPER_ADMIN`,`SCHOOL_ADMIN`,`TEACHER`,`PARENT`,`STUDENT`), `mustChangePassword`, `isActive`, `failedLogins`, `lockedUntil`, `linkedStudentIds[]`, `staffId?`, `studentId?`, `lastLoginAt`, `deletedAt` — unique partial `email`, `phone` per DB | 1 (seed) / 2 |
| `refresh_sessions` | `userId`, `tokenHash` (SHA-256, unique), `familyId`, `sessionVersion`, `expiresAt` (TTL), `revokedAt`, `revokeReason`, `replacedAt`, `ip`, `userAgent` (same shape as `platform_sessions` with `adminId`). `users` gained `sessionVersion`, `passwordChangedAt`, `createdBy`; `school_settings` gained `publicSite{aboutTitle, aboutText, whyUsTitle, whyUs[{title,text}], feesNote}` | 2 (implemented M2.1/M2.4) |
| `audit_logs` | immutable; `actorId`, `actorRole`, `action`, `entityType`, `entityId`, `metadata`, `reason`, `ip`, `requestId`, `createdAt` | 1 |
| `counters` | `_id` (`admission:2026`, later `receipt:2026-27`), `seq` — atomic `$inc` (inside the transaction for financial numbers) | 2 (implemented M2.4) |
| `idempotency_keys` | `key` (unique), `scope`, `requestHash`, `status`, `response`, `expiresAt` (TTL 48h) | 5 |
| `backup_logs` | per-tenant backup/restore history | 9 |

### B2. Academic structure & people
| Collection | Notes | Phase |
|---|---|---|
| `academic_years` | `name` ('2026-27') unique, `startYear` unique, `startDate`, `endDate` (YYYY-MM-DD, derived from `school_settings.academic.sessionStartMonth`), `isCurrent` (partial unique) | 3 (implemented M3.1) |
| `classes` | master, not year-bound: `name`, `order` (unique), `isActive` | 3 |
| `sections` | `classId`, `name`, `nameKey` (case-insensitive), `classTeacherId?`, `isActive`; unique `{classId,nameKey}`. `classes`: `name`, `nameKey` unique, `order` (promotion order), `isActive`. `subjects`: `name`, `nameKey` unique, `code?` (unique partial), `isActive`. `school_settings.academic.finalClassId` replaces the numeric `maxClass` for pass-out | 3 (implemented M3.1) |
| `students` | **identity only**: `admissionNo` (unique partial), `firstName`, `lastName`, `gender`, `dob`, `category`, `subCategory`, `photoUrl`, `address`, `guardian{fatherName, motherName, phone, email}`, `parentUserIds[]`, `admissionDate`, `admissionAcademicYearId` (drives "new admission"), `transport{uses, mode, busId, stoppageId, monthlyFeePaise}`, `previousDuesPaise`, `status` (`ACTIVE`,`LEFT`,`PASSED_OUT`), `leftInfo{}`, `teacherReport{}`, `currentEnrollmentId`, `creditBalancePaise` (cache of ledger), `deletedAt` (+ `deletedBy`, `deleteReason`; Recycle Bin) | 3 (implemented M3.4–M3.9) |
| `student_enrollments` | **academic history**: `studentId`, `academicYearId`, `classId`, `sectionId`, `rollNo`, `status` (`ENROLLED`,`PROMOTED`,`RETAINED`,`PASSED_OUT`,`LEFT`), `promotionBatchId?`, `enrolledAt`, `closedAt?`; unique `{studentId, academicYearId}`; unique partial `{academicYearId, sectionId, rollNo}` (closed enrollments keep their roll number as history) | 3 (implemented M3.4) |
| `promotion_batches` | `fromYearId`, `toYearId`, `sourceClassId/SectionId`, `targetClassId/SectionId`, `changes[{studentId, fromEnrollmentId, toEnrollmentId, outcome}]`, `isUndone` | 3 (implemented M3.7) |
| `admission_applications` | `applicationNo` (unique, `APP-YYYY-NNNNN` from `counters`), studentName, dateOfBirth?, gender?, classApplied (free text until class masters exist), parentName, phone (E.164), email?, address?, previousSchool?, message?, `status` NEW/CONTACTED/APPROVED/REJECTED, `history[]`, `source`, `ipHash` | 2 (implemented M2.4) / 3 (convert) |
| `staff` | `employeeCode` unique, `fullName`, `phone`, `email`, `staffType` (`TEACHING`/`NON_TEACHING`), `designation`, `monthlySalaryPaise`, `userId?`, `isActive`, `deletedAt` | 3 (implemented M3.2) |
| `certificates` | TC/Bonafide immutable log: `certNo` (`TC/2026-27/0001`, `BC/...` via `counters`), `type`, `studentId`, frozen `snapshot`, `status` VALID/CANCELLED + cancel fields (model hooks block any other edit or delete). At most one VALID TC per student, enforced by claiming `students.leftInfo.tcCertificateId` in the issuing transaction | 3 (implemented M3.8) |
| `buses`, `stoppages`, `transport_modes` | transport masters | 3 (implemented M3.3) |
| `subjects` | master + class assignments | 3/7 |

### B3. Fees & payments (Phase 4–6)
| Collection | Notes |
|---|---|
| `fee_heads` | **Implemented M4.1.** `name`/`nameKey` unique, `isTransport` (immutable; at most one per school, implies `isOptional`), `isOptional`, `spreadAnnually`, `newAdmissionConcessionOnly`, `isActive` (heads are deactivated, never deleted) |
| `fee_structures` | **Implemented M4.2.** `academicYearId`, `classId`, `items[{feeHeadId, headName, isTransport, isOptional, amountPaise, spread, newAdmissionConcessionOnly, percentBp?, installmentsPaise[12]}]` (exact split computed on save: ₹2,500/12 → 4 × ₹209 + 8 × ₹208), unique `{academicYearId, classId}`. Concession-only items carry a flat amount or `percentBp` (replaces the separate `newAdmissionConcessions` policy list) |
| `fee_generation_batches` | **Implemented M4.3/M4.4.** `kind` (`BULK`/`STUDENT`), `periods[]`, `classIds`, `sectionIds`, `studentId`, `excludedHeadIds`, `dueDay`, `status` (`RUNNING`/`COMPLETED`/`FAILED`/`UNDONE`), `counts`, totals, undo fields. Only completed `BULK` batches can be undone (no paid or hand-adjusted bill in them) |
| `fee_invoices` | **Implemented M4.3.** `invoiceNo` (`INV-2026-27-000001`, block-reserved inside the writing transaction), `kind` (`MONTHLY`/`EXTRA`), `studentId`, `enrollmentId`, `academicYearId`, `classId`, `sectionId`, `billingPeriod`, `dueDate`, `lines[{headId?, headName, type:'REGULAR'|'EXTRA'|'PREV_DUE', amountPaise}]`, `grossPaise`, `concessionPaise`, `netPaise`, `paidPaise`, `balancePaise`, `status` (`UNPAID`,`PARTIAL`,`PAID`,`CANCELLED`), `isLive`, `generationBatchId`, `policySnapshot`, `version`; unique partial `{studentId, billingPeriod}` where `kind=MONTHLY` and `isLive=true` (cancelled bills stay, a replacement is allowed). Late fee is not stored: it is computed on read from the current policy (Phase 5 freezes it at collection). **Lock = paidPaise > 0.** Invoice rows block promotion undo only while `isLive` |
| `concessions` | **Implemented M4.3/M4.4.** `type` (`NEW_ADMISSION` made at generation, `WRITE_OFF`/`MANUAL` by hand), `studentId`, `invoiceId`, `headId?`, `amountPaise`, `percentBp?`, `reason`, `generationBatchId?`, `approvedBy`, `revokedAt/By/Reason` |
| `payments` | `paymentNo`, `studentId`, `amountPaise`, `method` (`CASH`,`UPI`,`CHEQUE`,`RAZORPAY`), `status` (`PENDING`,`PENDING_CLEARANCE`,`SUCCESS`,`FAILED`,`VOIDED`,`BOUNCED`,`REFUNDED`,`PARTIALLY_REFUNDED`), `paymentDate`, `utr`, `cheque{}`, `razorpay{orderId, paymentId (unique sparse), accountId, signatureVerified}`, `allocations[{invoiceId, amountPaise}]`, `creditAddedPaise`, `creditUsedPaise`, `receiptId`, `idempotencyKey`, `void{by, at, reason}` |
| `payment_intents` | online orders: `invoiceIds`, `amountPaise` (server computed), `razorpayOrderId` unique, `status`, `expiresAt` |
| `credit_ledger` | append-only: `studentId`, `type` (`ADDED`,`USED`,`REVERSED`,`REFUNDED`), `amountPaise`, `balanceAfterPaise`, `paymentId`, `invoiceId?`, `createdBy` |
| `receipts` | immutable snapshot: `receiptNo`, `receiptSerial` (unique per academic year), `paymentId` unique, snapshots, `status` (`VALID`,`VOID`), `verifyTokenHash` |
| `webhook_events` | `provider`, `eventId` unique, `type`, `payloadHash`, `processedAt`, `result` |
| `refunds` | Razorpay refunds linked to payments |
| `whatsapp_logs`, `email_logs` | message logs (Phase 8) |

### B4. Academics & operations (Phase 7–8)
**Implemented in Phase 7 (M7.1–M7.5):** `holidays`, `student_attendance`, `staff_attendance`, `exams` (embedded subjects with max / pass marks and date sheet; `status`, `version` and `marksRevision` optimistic guards), `exam_marks`, `timetable_slots` (the teacher-clash unique index is partial, on live periods), `substitutions`, `homework`, `conduct_ratings`; `school_settings.grading`. Attendance and marks are keyed by `enrollmentId` (`classId` / `sectionId` are copies written on every save, never used to read history), so Promotion Undo Services treats them as blockers. The list below is the planned design; Phase 8 collections are not built yet.

`holidays`, `student_attendance` (unique `{enrollmentId, date}`), `staff_attendance` (unique `{staffId, date}`), `exams` (+ `status` `DRAFT/PUBLISHED`, `weightagePct`), `exam_marks` (unique `{examId, enrollmentId, subjectId}`), `timetable_slots` (unique `{academicYearId, day, period, teacherId}` + unique `{academicYearId, sectionId, day, period}`), `substitutions`, `homework`, `conduct_ratings` (unique `{enrollmentId, weekStart}`), `store_items`, `store_sales`, `salary_payments` (unique `{staffId, month}`), `expenses`, `chat_rooms`, `chat_messages`.

## Corrected collection count

Platform: **5**. Tenant: **47** logical collections (including optional logs) introduced across phases. (Original doc claimed 30.)
