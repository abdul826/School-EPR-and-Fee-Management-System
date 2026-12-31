# 00 — Documentation Analysis & Corrections Register

**Status:** Completed (Phase 0)
**Inputs read completely:** `docs/README.md`, `01`–`10` (11 files) + `Development-Prompt.md` (master prompt) + the 27 attached screenshots.
**Precedence:** `Development-Prompt.md` decisions override the original documents. Original documents in `docs/` are preserved unchanged; corrected specifications live in `docs/implementation/`.

Evidence legend used below: **Confirmed** (transcript/screenshot), **Proposed** (original doc design), **Recommended** (our correction), **Unverified**, **Deferred**.

---

## 1. Overall Assessment

The original package is a strong *functional* reference (44 confirmed features, 42 FRs, detailed UI tokens). Its *technical* design, however, describes a **single-school, single-database** app with several financial-integrity and security gaps, and several internal inconsistencies. It cannot be implemented as-is for a commercial multi-school SaaS.

---

## 2. Findings by Severity

Format: **Problem → Affected docs → Impact → Correction → Implementation implication**

### CRITICAL

**C-01 Single-school architecture**
- Problem: All settings (`SCHOOL_UPI_VPA`, `LATE_FEE_PER_DAY`, `ENABLE_RAZORPAY_UI`, Razorpay keys, WhatsApp creds, backup DB name) are global `.env` values; a single `MONGO_URI` points to one `school_erp` DB.
- Docs: 05 §5, 06 §1/§3, 07 (`school_settings` singleton), 09 §5.
- Impact: Cannot onboard a second school without a separate deployment; secrets/settings would leak across schools.
- Correction: One shared app + **platform DB** + **one MongoDB database per school** (ADR-001). All school-specific settings move into the tenant DB (`school_settings`) or encrypted platform records.
- Implication: Tenant connection manager, tenant-resolution middleware, platform onboarding service, tenant-aware Redis/Socket.IO/jobs.

**C-02 Razorpay multi-merchant model unverified / unsafe**
- Problem: Docs assume one global `RAZORPAY_KEY_ID/SECRET`; master prompt requires school-owned merchant accounts. Collecting each school's `key_secret` is not an approved model — Razorpay states Technology Partners (ERP software) **must use OAuth** and merchants should not share API secrets.
- Docs: 06 §1, 08 §5, 09 §5.
- Impact: Funds/credentials could be mixed; policy non-compliance.
- Correction: Razorpay **Technology Partner + OAuth** (per-school access/refresh tokens, encrypted at rest). Test mode via development OAuth client with `mode=test`. A **dev-only** fallback strategy accepting `rzp_test_` keys for local testing (never live) (ADR-006).
- Implication: Platform must register as a Razorpay Technology Partner before production. **Business action required.**

**C-03 Annual fee rounding overcharges**
- Problem: `Spread /12` uses `Math.ceil` (e.g., ₹2,500 → ₹209 × 12 = ₹2,508, overcharge ₹8).
- Docs: 02 (IMG-10), 03, 05 FR-017, 09 §2.6.
- Impact: Systematic overbilling → disputes, audit failure.
- Correction: Integer split with remainder distribution so Σ installments == annual amount exactly (₹2,500 → 4 × ₹209 + 8 × ₹208). Display "≈ ₹209/mo" as a hint only (ADR-008).

**C-04 No payment idempotency**
- Problem: `POST /payments/collect` and Razorpay verify have no idempotency; double-click/retry creates duplicate payments & receipts.
- Docs: 08 §5, 07 `payments`.
- Correction: Mandatory `Idempotency-Key` header, `idempotency_keys` collection (unique key + request hash + stored response), unique `razorpay.paymentId`, unique webhook `eventId`, all within MongoDB transactions (ADR-009).

**C-05 Advance credit is a single mutable number**
- Problem: `students.advanceCreditBalance` only; no trace of additions/usages/reversals.
- Docs: 07 #14, #22.
- Impact: Unauditable money; void cannot be reversed correctly.
- Correction: Append-only `credit_ledger` (ADDED/USED/REVERSED/REFUNDED) with `balanceAfter`; cached balance updated in the same transaction.

**C-06 Cross-tenant attack surfaces beyond the DB**
- Problem: Separate DBs alone do not isolate Redis keys, BullMQ jobs, Socket.IO rooms, backup files, webhooks, or tokens.
- Correction: JWT carries `tid`; token tenant must equal host tenant; Redis keys prefixed `t:{tenantId}:`; jobs carry validated `tenantId`; socket rooms `t:{tenantId}:*`; backups stored per tenant path and restore validates namespace (ADR-002/003/004).

### HIGH

**H-01 Platform vs School Superadmin role conflict** — Docs 05 §3, 07 `users.role`, 08: `SUPERADMIN` means the school owner; there is no platform operator. Correction: `PLATFORM_SUPER_ADMIN` (platform DB only) vs `SCHOOL_SUPER_ADMIN` / `SCHOOL_ADMIN` (tenant DB). See `05_ROLES_AND_PERMISSIONS.md`.

**H-02 Missing student enrollment / academic history** — Docs 07 #14/#15: `students` stores current `academicYearId/classId/sectionId/rollNo`; promotion overwrites them. Correction: `student_enrollments` (one per student per academic year) referenced by invoices, attendance, marks, report cards; promotion creates new enrollments and never edits past ones.

**H-03 Shared class password** — Docs 03 FEAT-A06, 05 FR-005: one password (`@class1`) for a whole class. Risk: any parent can log in as any other child's parent if phone is known. Correction: allowed only as an *initial* password with `mustChangePassword=true`, per-account lockout and login rate-limit. **Business confirmation requested (Q-03).**

**H-04 Parent vs Student authentication** — Docs 01 Seg 05/22, 05 §3: unified portal logs in via a *student* phone. Correction: `PARENT` account keyed by guardian phone, linked to many children (`Children` card already anticipates this); optional read-only `STUDENT` account. Payments only via `PARENT`.

**H-05 Backup/restore isolation** — Docs 06 §1.7, §3: `mongodump` of the whole server; restore by DB-name match. Correction: per-tenant `mongodump --db <tenantDb>`, encrypted archives, per-tenant storage path, restore restricted to the same tenant namespace, automatic pre-restore snapshot, executed by a background job.

**H-06 Bill lock incomplete** — Docs 07 `isLocked` flag only. Correction: lock derived server-side from non-voided allocations; all invoice mutations go through a service that checks lock inside the transaction; authorized reversal = void/refund workflow only.

**H-07 Payment voiding consistency** — Void must reverse allocations, credit ledger entries, receipt status (receipt marked VOID, never deleted), and analytics; refund for Razorpay is a separate flow (`REFUNDED`), not void.

**H-08 Public receipt URL enumeration** — `/receipt/:id` and QR "verify" expose sequential/guessable IDs. Correction: receipt verification uses a signed, unguessable token; full receipt only for authenticated, authorized users.

**H-09 Cheque clearance workflow undefined** — Docs 07 `PENDING_CLEARANCE`, 09 Q9. Must decide whether a cheque settles invoices before clearance. **Business decision (Q-05).** Default proposal: record as `PENDING_CLEARANCE`, allocate on clearance; bounce → no allocation reversal needed.

**H-10 Server-authoritative amounts** — Razorpay order amount, late fees, and allocation must be computed server-side; client sends only invoice IDs / amount intent.

### MEDIUM

- **M-01 PRD requirement count mismatch:** README says `FR-001–FR-046`; PRD defines `FR-001–FR-042`. Resolution: 42 is authoritative; new FRs added as `FR-043+` in `01_FINAL_PRD.md`.
- **M-02 Collection count mismatch:** 07 says "30 collections" but lists ~40 logical models (note says 36). Resolution: corrected inventory in `03_DATABASE_DESIGN.md`.
- **M-03 Analytics tab mismatch:** `Analytics` = 5 tabs (transcript) vs `Advanced Analytics / P&L` = 6 sub-tabs (screenshots). They are two different pages; both preserved.
- **M-04 Screenshot mapping errors:** In 02, IMG-25/26/27 descriptions are shifted — file `part6` is *Exam Schedule*, `part7` is *Exam Schedule + Payment History*, `part8` is the standalone `/receipt/:id` page. 09/10 cite IMG-11 for report cards (actually IMG-12), IMG-12 for admit cards (IMG-13), IMG-22 for conduct (IMG-24), IMG-05 for the payment modal (IMG-05 is a duplicate of the Students page). Corrected mapping in `06_UI_UX_SPECIFICATION.md`.
- **M-05 Exam grading rules undefined:** only Pass/Fail + % visible; weightage formula for final result unspecified; rank tie-break unspecified. **Q-06.**
- **M-06 "Concession-only for new admissions (deducted, never charged)" semantics ambiguous** (transcript says waiver for new admissions only). **Q-07.**
- **M-07 Late fee policy:** ₹10/day from `.env`, no cap, no rule for partial payments or when it materialises. Correction: per-school setting; computed server-side; cap and accrual rule **Q-08.**
- **M-08 Unclear `Register` button** (public navbar). **Q-01.**
- **M-09 Unclear `Undo Services`** button. **Q-02.**
- **M-10 Mid-session joiner + spread-by-12:** how annual heads apply to students joining in e.g. October. **Q-09.**
- **M-11 Money representation:** floats implied. Correction: integer **paise** everywhere (ADR-007).
- **M-12 Time zone & periods:** IST business dates, `YYYY-MM` billing periods, Apr–Mar academic year must be explicit (ADR-010).
- **M-13 Stack conflicts:** scaffold is React 19 + TS + Vite 8 + Tailwind 4; master prompt mandates React 18 + JavaScript. Resolved: new `client/` in React 18 JS; scaffold archived under `legacy/`.
- **M-14 WhatsApp per-school accounts:** original single Meta number/token. Correction: Meta Cloud API, sandbox/test first, school-owned WABA later (Embedded Signup) — ADR-012.
- **M-15 Recycle-bin restore of a student whose admissionNo was reused** — unique-index conflict on restore must be handled.

### LOW

- **L-01** `? मदद` help content undefined (Q-10) — ship a per-page help drawer placeholder.
- **L-02** Obscured 9th dashboard quick action and `Net Billed` card — build symmetric slots, do not guess.
- **L-03** Biometric integration — deferred (webhook stub later).
- **L-04** SMTP provider unspecified — use pluggable transport; dev uses console/ethereal.
- **L-05** PWA SW must never cache authenticated API responses.
- **L-06** Teacher Attendance tab screenshot missing — design from transcript.
- **L-07** Docs reference Hostinger + AWS — deployment deferred per master prompt.

---

## 3. Classification of Functionality

| Class | Items |
|---|---|
| Confirmed | FEAT-A01–A44 (03), FR-001–FR-042 (05) |
| Proposed (original) | 07 schemas, 08 endpoints, 06 module layout |
| Recommended (ours) | ADR-001…ADR-014, enrollment model, credit ledger, idempotency, OAuth Razorpay |
| Unverified | Register flow (decided Q-01), help content, 9th quick action, grade bands |
| Deferred | AWS deployment, biometric, live Razorpay, live WhatsApp, Google Drive sync |

## 4. Business Decisions

All 12 questions (Q-01 … Q-12) were answered on 2026-12-31 and are recorded in `07_DEVELOPMENT_ROADMAP.md` §"Business Decisions", `01_FINAL_PRD.md` §4 and `architecture_decisions.md` (ADR-016…ADR-022). Q-02 (`Undo Services`) was decided later the same day: it undoes a Promote Class batch (ADR-027).
