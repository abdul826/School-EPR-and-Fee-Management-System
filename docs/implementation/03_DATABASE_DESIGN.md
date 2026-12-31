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
| `payment_gateway_links` | `tenantId`, `provider:'RAZORPAY'`, `strategy:'OAUTH'|'DEV_TEST_KEYS'`, `mode:'test'|'live'`, `accountId`, `publicKey`, `encryptedSecrets{iv,tag,data,keyVersion}`, `tokenExpiresAt`, `status` | `{provider, accountId}` unique sparse, `{tenantId, provider}` unique | 6 |

## B. Tenant DB — `erp_t_<slug>`

### B1. System & Auth
| Collection | Notes | Phase |
|---|---|---|
| `school_settings` | singleton: branding (`name`, `logoUrl`, `tagline`, `address`, leadership[], highlights[]), `academic{maxClass, sessionStartMonth, timezone}`, `upiVpa`, `upiPayeeName`, `feePolicies{ lateFee{enabled:false, perDayPaise, graceDays, maxCapPaise}, midSessionAdmission{defaultPolicy:'FULL_ANNUAL'|'REMAINING_MONTHS'|'PRORATED', headOverrides[]}, newAdmissionConcessions[{feeHeadId, type:'FLAT'|'PERCENT', value}], spreadRemainderPolicy:'FIRST_MONTHS' }`, `grading{mode:'PASS_FAIL_PERCENT', overallPassPct, gradeBands[]}`, `paymentsOnline{enabled:false}`, `receiptPrefix`, `whatsapp{mode:'sandbox', dailyLimit}` — every change audited (ADR-018/020) | 1 (seed) / 4 / 7 |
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
| `fee_heads` | `name` unique, `isOptional`, `spreadAnnually`, `newAdmissionConcessionOnly`, `isActive` |
| `fee_structures` | `academicYearId`, `classId`, `items[{feeHeadId, headName, amountPaise, isAnnual, installmentsPaise[12]}]` (pre-computed exact split), unique `{academicYearId, classId}` |
| `fee_generation_batches` | periods[], scope (classIds / studentId), excludedHeadIds, `dueDate`, counts, `isUndone` (undo only if no invoice in batch has allocations) |
| `fee_invoices` | `invoiceNo`, `studentId`, `enrollmentId`, `academicYearId`, `classId`, `sectionId`, `billingPeriod`, `lines[{headId, headName, type:'REGULAR'|'EXTRA'|'PREV_DUE'|'LATE_FEE', amountPaise}]`, `grossPaise`, `concessionPaise`, `netPaise`, `paidPaise`, `balancePaise`, `status` (`UNPAID`,`PARTIAL`,`PAID`,`CANCELLED`), `generationBatchId`, `version`; partial unique `{studentId, billingPeriod, kind:'MONTHLY'}` where status≠CANCELLED. **Lock = paidPaise > 0 (from active allocations).** |
| `concessions` | write-offs/discounts (`WRITE_OFF`,`NEW_ADMISSION`,`MANUAL`), `invoiceId`, `amountPaise`, `approvedBy`, `revokedAt` |
| `payments` | `paymentNo`, `studentId`, `amountPaise`, `method` (`CASH`,`UPI`,`CHEQUE`,`RAZORPAY`), `status` (`PENDING`,`PENDING_CLEARANCE`,`SUCCESS`,`FAILED`,`VOIDED`,`BOUNCED`,`REFUNDED`,`PARTIALLY_REFUNDED`), `paymentDate`, `utr`, `cheque{}`, `razorpay{orderId, paymentId (unique sparse), accountId, signatureVerified}`, `allocations[{invoiceId, amountPaise}]`, `creditAddedPaise`, `creditUsedPaise`, `receiptId`, `idempotencyKey`, `void{by, at, reason}` |
| `payment_intents` | online orders: `invoiceIds`, `amountPaise` (server computed), `razorpayOrderId` unique, `status`, `expiresAt` |
| `credit_ledger` | append-only: `studentId`, `type` (`ADDED`,`USED`,`REVERSED`,`REFUNDED`), `amountPaise`, `balanceAfterPaise`, `paymentId`, `invoiceId?`, `createdBy` |
| `receipts` | immutable snapshot: `receiptNo`, `receiptSerial` (unique per academic year), `paymentId` unique, snapshots, `status` (`VALID`,`VOID`), `verifyTokenHash` |
| `webhook_events` | `provider`, `eventId` unique, `type`, `payloadHash`, `processedAt`, `result` |
| `refunds` | Razorpay refunds linked to payments |
| `whatsapp_logs`, `email_logs` | message logs (Phase 8) |

### B4. Academics & operations (Phase 7–8)
`holidays`, `student_attendance` (unique `{enrollmentId, date}`), `staff_attendance` (unique `{staffId, date}`), `exams` (+ `status` `DRAFT/PUBLISHED`, `weightagePct`), `exam_marks` (unique `{examId, enrollmentId, subjectId}`), `timetable_slots` (unique `{academicYearId, day, period, teacherId}` + unique `{academicYearId, sectionId, day, period}`), `substitutions`, `homework`, `conduct_ratings` (unique `{enrollmentId, weekStart}`), `store_items`, `store_sales`, `salary_payments` (unique `{staffId, month}`), `expenses`, `chat_rooms`, `chat_messages`.

## Corrected collection count

Platform: **5**. Tenant: **47** logical collections (including optional logs) introduced across phases. (Original doc claimed 30.)
