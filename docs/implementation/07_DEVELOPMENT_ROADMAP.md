# 07 — Development Roadmap (SaaS-adapted)

Adapted from the 8-phase roadmap in `docs/09_CLAUDE_DEVELOPMENT_HANDOFF.md` §6. One milestone at a time; each milestone ends with tests passing, docs updated and a **git commit**. AWS deployment stays deferred.

Milestone status values: Planned · In Progress · Implemented · Tested · Completed · Blocked.

---

## Phase 0 — Documentation analysis & architecture
- **Objective:** analyse docs, resolve inconsistencies, finalise SaaS architecture.
- **Output:** `docs/implementation/00–07`, `architecture_decisions.md`. **Status: Completed.**

## Phase 1 — Foundation & multi-tenant core
- **Objective:** runnable monorepo, local infra, secure tenant resolution and isolation primitives.
- **Dependencies:** Docker Desktop, Node ≥ 20.
- **Milestones:**
  - **M1.1** Monorepo + `docker-compose.yml` (MongoDB rs0 + Redis, persistent volumes) + archive scaffold.
  - **M1.2** Express ESM skeleton: Zod config, pino logger, requestId, helmet, CORS, error handler, `/health`, `/health/ready`.
  - **M1.3** Platform DB + `School` model, bounded tenant connection manager, tenant model registry, tenant-resolution middleware, `/tenant/context`.
  - **M1.4** Onboarding service + CLI (`npm run tenant:create`), Redis namespacing helper, platform audit log.
  - **M1.5** Client scaffold: React 18 + Vite + JS + Tailwind + shadcn/ui setup + Router + Redux Toolkit + Axios, design tokens, Staff Console shell, contextual Help drawer slot (Q-10), tenant branding fetch.
- **Backend:** config, db/platform, db/tenant, middleware, modules/tenant, services/onboarding, lib/redis.
- **Frontend:** M1.5 only.
- **DB:** `erp_platform.schools`, `platform_audit_logs`; tenant `school_settings`, `users` (seed), `audit_logs`.
- **API:** `/health`, `/health/ready`, `/tenant/context`.
- **Tests:** tenant resolution, unknown/suspended tenant, DB-name injection rejection, cross-school isolation, connection cache bound, onboarding, Redis key isolation.
- **Completion:** two schools onboarded locally; data written for A invisible to B; all tests green.

## Phase 2 — Authentication, platform console, public site
- **Objective:** secure login for all roles; platform onboarding UI; public site + admission form.
- **Backend:** platform auth, school auth (email/phone), refresh rotation + reuse detection, CSRF, login rate-limit/lockout, RBAC + tenant guard, Office Logins, public school-info + admissions.
- **Frontend:** login, platform console (schools list/onboard/suspend), public landing (IMG-01/02), admissions queue, change-password.
- **DB:** `platform_admins`, `platform_sessions`, `refresh_sessions`, `admission_applications`.
- **Tests:** authn, authz matrix, token-from-school-A on school-B host → 403, platform token on tenant route → 401/403, lockout, CSRF.
- **Completion:** each role can log in only to its own school; matrix tests green. **Status: Completed 2026-12-31** (see `test_results.md` M2.1–M2.8).
- **Milestones (planned 2026-12-31, branch `phase-2/auth`):**
  - **M2.1** School auth core (server): JWT access + rotating refresh with reuse detection, cookies, CSRF, login rate limit + lockout, `authenticate`/`requireRole`, forced password change, auth audit.
  - **M2.2** Platform auth + Platform API: `platform_admins`, `platform_sessions`, CLI bootstrap, `platform.<base>` host, schools list/onboard/status, platform audit list.
  - **M2.3** Office Logins (server).
  - **M2.4** Public site + admissions API, branding/public-site settings.
  - **M2.5** Client auth (login, change password, guards, CSRF/refresh interceptors, logout).
  - **M2.6** Client public site, Apply form, Admissions, Office Logins, Settings pages.
  - **M2.7** Client Platform Console.
  - **M2.8** Phase 2 verification (authz matrix, browser E2E, docs).
- **Scope change:** *Give Access* (bulk/individual student & teacher logins, FR-005) moved to **Phase 3** — it needs the `students` / `staff` collections created there. Q-03 (forced password change) is already enforced by the M2.1 auth core, so Give Access only has to set `mustChangePassword=true`.

## Phase 3 — Masters & student lifecycle with academic history
- **Backend:** Give Access (bulk shared class password / individual, students & teachers — moved from Phase 2), academic years, classes, sections, subjects, buses/stoppages, staff/teachers, students + enrollments, filters, import/export (CSV/JSON/PDF), bulk add, roll numbers, promotion/retain/pass-out/undo, mark left/undo/TC, recycle bin, report-to-office, bonafide, ID cards. **`Undo Services` (Q-02, decided 2026-12-31): undoes a Promote Class batch** — the toolbar button next to *Promote Class* reverts a promotion done by mistake (see Business Decisions).
- **Frontend:** Students page (IMG-04), modals, Teachers/Staff/Subjects/Transport pages.
- **Milestones (planned 2026-12-31, branch `phase-3/students`):** M3.1 academic masters (years, classes, sections, subjects, final class) · M3.2 teachers & staff + teacher access · M3.3 transport masters · M3.4 students + enrollments, filters, roll numbers, admission → student · M3.5 import/export/bulk add · M3.6 Give Access (students/parents) · M3.7 promotion/retain/pass-out/Undo Services · M3.8 mark left/undo/TC/bonafide · M3.9 recycle bin + report to office · M3.10 ID cards · M3.11 verification.
- **Tests:** promotion keeps history; undo; recycle-bin conflict; teacher scoping.
- **Status: Completed 2026-12-31** (M3.1–M3.11; 220 server + 81 client tests; see `development_progress.md`).

## Phase 4 — Fee engine (financial core, before payments)
- **Backend:** fee heads, structures (exact spread), bulk setup, transport bulk update, monthly/multi-month generation (bulkWrite chunks, batch undo), single-student regeneration, extra charges, concessions/write-off, **configurable new-admission concessions (Q-07)**, **configurable late-fee policy (enable, per-day amount, grace days, cap — Q-08)**, **configurable mid-session admission policy (FULL_ANNUAL / REMAINING_MONTHS / PRORATED — Q-09)**, bill lock service.
- **Frontend:** Fee Setup (IMG-09/10), Fee Generation, Settings → Fee Policies.
- **Tests:** rounding Σ = annual, generation idempotent per period, undo blocked when paid, bill lock 409, late-fee grace/cap/disabled, mid-session policy amounts, new-admission concession records, 12k invoices perf.
- **Status: Completed 2026-12-31** (M4.1–M4.7, branch `phase-4/fee-engine`; 314 server + 104 client tests; 12,000 bills in 5.1 s; see `development_progress.md` and ADR-030).

## Phase 5 — Manual collection, receipts, reports
- **Backend:** collect (Cash/UPI/Cheque) with FIFO + credit ledger + idempotency + transactions, cheque clear/bounce, void, receipts (Half-A4 PDFKit + signed QR), UPI QR from tenant VPA, payment reports, defaulters, concessions report.
- **Frontend:** Collect Fee (IMG-05/06/07), receipt page (IMG-08, part8), Reports, Defaulters, Detailed Concessions.
- **Tests:** FIFO, credit add/use/reverse, void consistency, idempotent replay, concurrent double-submit.
- **Status: Completed 2027-01-01** (M5.1–M5.7, branch `phase-5/collection`; 385 server + 120 client tests; see `development_progress.md` and ADR-031).

## Phase 6 — Razorpay TEST MODE (school-owned merchants)
- **Backend:** gateway link (OAuth test client or dev test keys), encrypted storage, order creation (server amount), verify, webhook (raw body HMAC, event dedupe, tenant via `account_id`), reconciliation job (BullMQ), refunds, merchant-specific reports, `RAZORPAY_ALLOW_LIVE=false` hard guard.
- **Frontend:** Settings → Payment Gateway (SCH_SUPER), Parent Portal "Pay Online".
- **Tests:** signature verify, duplicate webhook, verify+webhook race, wrong-tenant account_id, live key rejection, refund.
- **Blocker for production only:** Razorpay Technology Partner registration (business).
- **Status: Completed 2027-01-01** (M6.1–M6.6, branch `phase-6/razorpay`; see `development_progress.md` and ADR-032). The reconciliation job is a Redis-locked timer, not BullMQ (ADR-032).

## Phase 7 — Academics & portals
- Attendance (student/staff, holidays, Sunday block, register PDF), exams/marks/publish lock/ranks/report cards/admit cards (**Pass/Fail + % with per-school configurable grading policy — Q-06**), timetable clash guard, substitution, homework, conduct, Teacher portal (IMG-19), Parent portal (IMG-20…27).
- **Tests:** publish lock, timetable clash, attendance holiday restriction, teacher scoping.
- **Status: Completed 2027-01-02** (M7.1–M7.8, branch `phase-7/academics`; 544 server + 167 client tests; see `development_progress.md` and ADR-033). Student login creation is not built: STUDENT users need `linkedStudentIds` set by hand; messages are Phase 8.

## Phase 8 — Operations, analytics & messaging
- Store & sales, salaries (bulk pay), expenses, Analytics (5 tabs), Advanced Analytics / P&L (6 tabs, IMG-15–18), WhatsApp Meta Cloud API (sandbox/test number, per-school credentials, daily quota), email, Socket.IO chat + announcements (tenant rooms), audit-log UI.
- **Tests:** socket isolation, WhatsApp quota, P&L totals.

## Phase 9 — Backup/restore, PWA, hardening
- Per-school encrypted backups (BullMQ + `mongodump --db`), scheduled 2 AM, restore modes with namespace check + pre-restore snapshot, PWA (no API caching), security review, performance pass.
- **Tests:** backup→restore round trip for school A leaves school B untouched.

## Phase 10 — Deployment (DEFERRED)
AWS EC2 + Nginx + PM2 + Docker + Certbot — not started until explicitly approved.

---


## Delivery Strategy — Pilot School First (decided 2026-12-31)

Complete the full ERP for **one pilot school** first, phase by phase, while keeping the database-per-school architecture intact so additional schools can be onboarded without code changes. Every milestone keeps the cross-school isolation tests green (a second test school is always present in the test suite).

## Business Decisions (recorded 2026-12-31)

| ID | Decision | Implemented in |
|---|---|---|
| Q-01 | **Approved.** Public `Register` redirects to **Apply for Admission**. | Phase 2 |
| Q-02 | **Decided 2026-12-31.** `Undo Services` = undo a **Promote Class** batch done by mistake (owner's reading of the demo: the button sits next to *Promote Class* and the presenter says promotions done by mistake can be undone). Rules: newest batch first; only if no new-year records (fees, attendance, marks, payments) depend on the batch, otherwise `409` with the blocking records; restores previous enrollments exactly (incl. retained / passed-out); reason mandatory; audited. Not used for transport/fee changes. | Phase 3 |
| Q-03 | **Approved.** Force password change on first login for all provisioned accounts (incl. shared class passwords). | Phase 2 |
| Q-04 | **Approved.** School Super Admin requests full ("Replace everything") restore; Platform Admin approves. | Phase 9 |
| Q-05 | **Approved.** Cheque payments allocated to invoices **only after clearance**. | Phase 5 |
| Q-06 | Pass/Fail + Percentage initially; **grading policy configurable per school** (pass criteria, optional grade bands later). | Phase 7 |
| Q-07 | New-admission concessions **configurable by School Admin** and always recorded as financial records (concession entries linked to invoices + audit). | Phase 4 |
| Q-08 | Late fee **fully configurable per school**: enable/disable, amount per day, grace period, maximum cap. No hardcoded ₹10/day; no uncapped default. | Phase 4 |
| Q-09 | Mid-session admission fee policy **configurable per school**: `FULL_ANNUAL`, `REMAINING_MONTHS`, `PRORATED` (where applicable per head). | Phase 4 |
| Q-10 | **Approved.** Basic contextual Help drawer (`? मदद`) initially. | M1.5 shell slot, content Phase 2+ |
| Q-11 | Razorpay **TEST MODE only**; production partner onboarding deferred. | Phase 6 |
| Q-12 | WhatsApp **sandbox/test mode**; production design supports school-owned WhatsApp Business accounts. | Phase 8 |
| Q-13 | **Decided 2026-12-31.** Admission number is generated by the system (school prefix + running number, e.g. `DPS-2026-0001`) and **may be edited** by staff (unique per school; edits audited). | Phase 3 |
| Q-14 | **Decided 2026-12-31.** **One parent login per guardian mobile number**; siblings in the same school appear under that single login (`users.linkedStudentIds[]`). | Phase 3 |
