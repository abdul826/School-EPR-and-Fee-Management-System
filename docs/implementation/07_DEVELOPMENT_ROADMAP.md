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
  - **M1.5** Client scaffold: React 18 + Vite + JS + Tailwind + shadcn/ui setup + Router + Redux Toolkit + Axios, design tokens, Staff Console shell, tenant branding fetch.
- **Backend:** config, db/platform, db/tenant, middleware, modules/tenant, services/onboarding, lib/redis.
- **Frontend:** M1.5 only.
- **DB:** `erp_platform.schools`, `platform_audit_logs`; tenant `school_settings`, `users` (seed), `audit_logs`.
- **API:** `/health`, `/health/ready`, `/tenant/context`.
- **Tests:** tenant resolution, unknown/suspended tenant, DB-name injection rejection, cross-school isolation, connection cache bound, onboarding, Redis key isolation.
- **Completion:** two schools onboarded locally; data written for A invisible to B; all tests green.

## Phase 2 — Authentication, platform console, public site
- **Objective:** secure login for all roles; platform onboarding UI; public site + admission form.
- **Backend:** platform auth, school auth (email/phone), refresh rotation + reuse detection, CSRF, login rate-limit/lockout, RBAC + tenant guard, Office Logins, Give Access (bulk/individual), public school-info + admissions.
- **Frontend:** login, platform console (schools list/onboard/suspend), public landing (IMG-01/02), admissions queue, change-password.
- **DB:** `platform_admins`, `platform_sessions`, `refresh_sessions`, `admission_applications`.
- **Tests:** authn, authz matrix, token-from-school-A on school-B host → 403, platform token on tenant route → 401/403, lockout, CSRF.
- **Completion:** each role can log in only to its own school; matrix tests green.

## Phase 3 — Masters & student lifecycle with academic history
- **Backend:** academic years, classes, sections, subjects, buses/stoppages, staff/teachers, students + enrollments, filters, import/export (CSV/JSON/PDF), bulk add, roll numbers, promotion/retain/pass-out/undo, mark left/undo/TC, recycle bin, report-to-office, bonafide, ID cards.
- **Frontend:** Students page (IMG-04), modals, Teachers/Staff/Subjects/Transport pages.
- **Tests:** promotion keeps history; undo; recycle-bin conflict; teacher scoping.

## Phase 4 — Fee engine (financial core, before payments)
- **Backend:** fee heads, structures (exact spread), bulk setup, transport bulk update, monthly/multi-month generation (bulkWrite chunks, batch undo), single-student regeneration, extra charges, concessions/write-off, late fee, bill lock service.
- **Frontend:** Fee Setup (IMG-09/10), Fee Generation.
- **Tests:** rounding Σ = annual, generation idempotent per period, undo blocked when paid, bill lock 409, 12k invoices perf.

## Phase 5 — Manual collection, receipts, reports
- **Backend:** collect (Cash/UPI/Cheque) with FIFO + credit ledger + idempotency + transactions, cheque clear/bounce, void, receipts (Half-A4 PDFKit + signed QR), UPI QR from tenant VPA, payment reports, defaulters, concessions report.
- **Frontend:** Collect Fee (IMG-05/06/07), receipt page (IMG-08, part8), Reports, Defaulters, Detailed Concessions.
- **Tests:** FIFO, credit add/use/reverse, void consistency, idempotent replay, concurrent double-submit.

## Phase 6 — Razorpay TEST MODE (school-owned merchants)
- **Backend:** gateway link (OAuth test client or dev test keys), encrypted storage, order creation (server amount), verify, webhook (raw body HMAC, event dedupe, tenant via `account_id`), reconciliation job (BullMQ), refunds, merchant-specific reports, `RAZORPAY_ALLOW_LIVE=false` hard guard.
- **Frontend:** Settings → Payment Gateway (SCH_SUPER), Parent Portal "Pay Online".
- **Tests:** signature verify, duplicate webhook, verify+webhook race, wrong-tenant account_id, live key rejection, refund.
- **Blocker for production only:** Razorpay Technology Partner registration (business).

## Phase 7 — Academics & portals
- Attendance (student/staff, holidays, Sunday block, register PDF), exams/marks/publish lock/ranks/report cards/admit cards, timetable clash guard, substitution, homework, conduct, Teacher portal (IMG-19), Parent portal (IMG-20…27).
- **Tests:** publish lock, timetable clash, attendance holiday restriction, teacher scoping.

## Phase 8 — Operations, analytics & messaging
- Store & sales, salaries (bulk pay), expenses, Analytics (5 tabs), Advanced Analytics / P&L (6 tabs, IMG-15–18), WhatsApp Meta Cloud API (sandbox/test number, per-school credentials, daily quota), email, Socket.IO chat + announcements (tenant rooms), audit-log UI.
- **Tests:** socket isolation, WhatsApp quota, P&L totals.

## Phase 9 — Backup/restore, PWA, hardening
- Per-school encrypted backups (BullMQ + `mongodump --db`), scheduled 2 AM, restore modes with namespace check + pre-restore snapshot, PWA (no API caching), security review, performance pass.
- **Tests:** backup→restore round trip for school A leaves school B untouched.

## Phase 10 — Deployment (DEFERRED)
AWS EC2 + Nginx + PM2 + Docker + Certbot — not started until explicitly approved.

---

## Open Business Questions

| ID | Question | Default until answered | Blocks |
|---|---|---|---|
| Q-01 | Public `Register` button: parent self-registration, or alias of Apply for Admission? | Alias to Apply for Admission | Phase 2 (minor) |
| Q-02 | `Undo Services` exact scope? | Undo last bulk transport/service change batch | Phase 3 |
| Q-03 | Shared class password: force change on first login? | Yes (`mustChangePassword=true`) | Phase 2 |
| Q-04 | Who can run "Replace everything" restore? | School Super Admin requests, Platform Admin approves | Phase 9 |
| Q-05 | Cheque: allocate to invoices on receipt or on clearance? | On clearance | Phase 5 |
| Q-06 | Grading: Pass/Fail only or letter grades? Final-result weightage formula and rank tie-break? | Pass/Fail + %, dense ranking by % | Phase 7 |
| Q-07 | Meaning of "Concession-only for new admissions (deducted, never charged)" | Head shown as concession for new admissions only, never billed | Phase 4 |
| Q-08 | Late fee: cap? grace days? applies to partial payments? when materialised? | Per-school ₹10/day, cap = none, materialised at collection time | Phase 4 |
| Q-09 | Annual (spread) heads for mid-session joiners: full year or remaining months? | Remaining months only | Phase 4 |
| Q-10 | `? मदद` help content | Per-page help drawer placeholder | Phase 2 |
| Q-11 | Razorpay: will you register as Razorpay Technology Partner (needed for production OAuth)? | Dev test-keys strategy locally | Phase 6 (prod only) |
| Q-12 | WhatsApp: will each school own its WABA (Embedded Signup as Tech Provider)? | Sandbox/test number | Phase 8 (prod only) |
