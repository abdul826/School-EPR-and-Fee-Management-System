# Development Progress

Status values: Planned · In Progress · Implemented · Tested · Completed · Blocked.
Roadmap: `docs/implementation/07_DEVELOPMENT_ROADMAP.md`. Test evidence: `test_results.md`.

## Phase 0 — Documentation & architecture — **Completed**
| Item | Status |
|---|---|
| Read all 11 docs + master prompt + 27 screenshots | Completed |
| Analysis & corrections register (`docs/implementation/00`) | Completed |
| Final PRD addendum, SaaS architecture, DB design, API spec, roles, UI/UX corrections, roadmap (`01`–`07`) | Completed |
| Razorpay multi-merchant verification (official docs → Technology Partner + OAuth) | Completed |
| `architecture_decisions.md` (ADR-001…015) | Completed |

## Phase 1 — Foundation & multi-tenant core — **Completed**
| Milestone | Status | Notes |
|---|---|---|
| M1.1 Monorepo, Docker Compose (Mongo rs0 + Redis, volumes), scaffold archived to `legacy/` | Completed | |
| M1.2 Express ESM skeleton (Zod config, pino, requestId, helmet, CORS, errors, health) | Completed | |
| M1.3 Platform DB, bounded tenant connection manager, model registry, tenant resolver, `/tenant/context` | Completed | |
| M1.4 Onboarding service + CLI, school status lifecycle, Redis tenant namespacing, platform audit | Completed | 33/33 tests |
| M1.5 Client scaffold (React 18 JS, Vite, Tailwind v4, shadcn/ui, Router, RTK, Axios, Staff Console shell, Help drawer, tenant branding/error states) | Completed | 14 client tests + browser verification |

**Phase 1 status: Completed.**

## Phase 2 — Authentication, platform console, public site — **Completed** (merged to `main` via PR #1)
| Milestone | Status | Notes |
|---|---|---|
| M2.1 School auth core (JWT + rotating refresh, cookies, CSRF, rate limit, lockout, guards, forced password change, audit) | Completed | 61 server tests; ADR-023/024 |
| M2.2 Platform auth + Platform API (platform host only, admins/sessions, CLI bootstrap, schools list/onboard/status, audit list) | Completed | 76 server tests |
| M2.3 Office Logins (create with one-time temp password, list, deactivate/reactivate, reset password; SCH_SUPER only) | Completed | 85 server tests. Deactivate/reset are recommended additions to FR-004 |
| M2.4 Public site + admissions API (honeypot, per-IP limit, admissions-open check, per-school APP numbers), admissions queue workflow, branding/public-site settings | Completed | 98 server tests. Convert-to-student → Phase 3 |
| M2.5 Client auth (login email/phone, forced change-password, RequireAuth + role guards, role homes, role-filtered menu, CSRF header + single-flight refresh, logout, Teacher/Parent portal placeholders) | Completed | 32 client tests + browser E2E |
| M2.6 Client public site (landing IMG-01/02, Apply form, Register → Apply), Dashboard (real admission counts), Admissions queue, Office Logins, Settings (branding + public site) | Completed | 45 client tests + browser E2E; route-level code splitting |
| M2.7 Client Platform Console (platform.<base>: neutral branding, platform login/forced change, schools list/search/filter, onboarding with auto address + one-time password, suspend with reason / activate, audit log) | Completed | 54 client tests + browser E2E |
| M2.8 Phase 2 verification (authorization matrix, independent code review → 2 fixes, settings GET→PUT round-trip fix, docs) | Completed | 111 server + 54 client tests |

Scope change: Give Access → Phase 3 (ADR-025).

## Phase 3 — Masters & student lifecycle — **Completed** (merged to `main` via PR #2)
| Milestone | Status | Notes |
|---|---|---|
| M3.1 Academic masters (sessions with one current, classes with promotion order, sections, subjects, final class + session start month) | Completed | 124 server + 58 client tests; Settings → Academic setup, Subjects page |
| M3.2 Teachers & staff directory (auto employee codes, salary in paise), teacher Give Access (one-time password, login follows staff record, revoke), class teacher per section | Completed | 131 server + 60 client tests |
| M3.3 Transport masters (buses with driver details, stoppages with bus + default monthly fee, modes of transport as a master list) | Completed | Transport page |
| M3.4 Students + per-year enrollments (history), generated/editable admission numbers (Q-13), 3-row filters + gender summary, teacher scope (class teacher), edit (guardian phone change unlinks parent login), section move, roll numbers, approved application → student | Completed | 150 server + 64 client tests |
| M3.5 Import (CSV/JSON, check-then-import, all-or-nothing, ≤1000 rows), export CSV/JSON (same columns → round-trip) and PDF (Boys/Girls/Total), bulk add | Completed | 161 server + 67 client tests; PDFKit 0.21 |
| M3.6 Give Access: class (common password or per-family one-time passwords) and individual, one parent login per guardian mobile with all siblings (Q-14), reset / revoke, staff-mobile clash skipped | Completed | Passwords hashed before the transaction |
| M3.7 Promote Class (preview, retain, pass-out from final class, target section), Undo Services (newest first, blocked by later promotions / changed students / new-session records, reason, exact restore) | Completed | ADR-027 |
| M3.8 Mark Left (date/reason, optional TC), Undo Left (TC cancelled, never deleted), TC later, Bonafide; numbered immutable certificates with frozen snapshot; A4 print view | Completed | |
| M3.9 Delete to Recycle Bin (reason), Super Admin restore (new admission no. if reused), teacher "My class" list with Report to office, office resolve | Completed | Restore keeps enrollments/history |
| M3.10 ID cards: bulk (class/section or whole school ≤500, teachers & staff) and single from drawer; Front only / Front + Back; CR80 cards, 10 per A4, backs mirrored for duplex | Completed | Client-only print view; photo placeholder (initials) until photo upload |
| M3.11 Phase 3 verification (authorization matrix +22 endpoints × 9 callers, independent code review → 5 fixes, mutation checks, browser E2E on demo-school, tenant index sync, docs) | Completed | 220 server + 81 client tests |

**Phase 3 status: Completed** (local commits on `phase-3/students`; push + PR after owner approval).

Code-review fixes (M3.11): cancelling a TC frees the TC slot so a corrected TC can be issued (and two concurrent TC requests can no longer both succeed); "Update roll numbers" keeps roll numbers of left/promoted enrollments as history and skips them; teachers are limited to the current session in the student list; generated admission numbers see numbers given earlier in the same import.

Phase 2 was merged to `main` via PR #1 (`b674b44`).

## Phase 4 — Fee engine — **Completed** (merged to `main` via PR #3)
Milestones (2026-12-31): M4.1 fee heads + fee policies · M4.2 fee structures (exact spread, bulk setup) + transport bulk update · M4.3 fee generation engine (monthly / multi-month, policies, concessions, batches, undo) · M4.4 regeneration, extra charges, write-off, bill lock, invoices API · M4.5 client Fee Setup + Fee Policies · M4.6 client Fee Generation + student fee ledger · M4.7 verification.

| Milestone | Status | Notes |
|---|---|---|
| M4.1 Money helpers (paise, exact spread, percent, proration), fee heads (optional transport head, spread, new-admission concession), fee policies (late fee with mandatory cap, mid-session policy with per-head override), all audited | Completed | 231 server tests |
| M4.2 Fee structures (exact monthly installments, per-item spread, new-admission concession items flat/percent), preview, bulk setup, delete, Update Transport Fees (preview first, bulk) | Completed | 242 server tests |
| M4.3 Fee generation engine: monthly / multi-month bills (preview first, due day per month), exact installments, own transport fee, previous dues once, new-admission concession entries, mid-session policies, generations list + Undo Last Generation, idempotent + race-safe, bills never deleted | Completed | 276 server tests; 12,000 bills in 5.1 s |
| M4.4 Single-student regeneration (exclude heads, preview, locked months skipped), extra charges (own bill), write-off / % concession as recorded concessions (+ reverse), cancel bill, bill lock (409 BILL_LOCKED), invoices list + student fee ledger with late fee | Completed | 292 server tests |
| M4.5 Client Fee Setup (heads with Optional / Spread / concession flags, class structures with live monthly hint and exact total, edit, bulk setup, delete, Update Transport Fees with preview) + Settings → Fee policies (late fee with mandatory cap, mid-session default + per-head rules) | Completed | 94 client tests |
| M4.6 Client Fee Generation (month range, due day, class filter, preview → generate, earlier generations with Undo and reasons for blocked undo) + student Fees section in the student drawer (totals up to a month, bills with lock / late fee, add charge, regenerate with preview, write-off / % concession, reverse, cancel bill) | Completed | 104 client tests |
| M4.7 Phase 4 verification: authorization matrix (+21 fee endpoints x 9 callers), mutation checks, independent code review -> 6 findings fixed (previous dues unique index, cancelled months + lost previous dues in regeneration, manual-concession counter, due-date validation, stale runs undoable, no big lookups on undo), browser E2E on demo-school | Completed | 318 server + 104 client tests |

Phase 3 was merged to `main` via PR #2 (`a8f301a`); Phase 4 via PR #3 (`234c571`).

## Phase 5 — Manual collection, receipts, reports — **Completed** (branch `phase-5/collection`, awaiting push / PR approval)
Milestones (planned 2027-01-01): M5.1 payment engine (cash / UPI, FIFO, credit wallet, idempotency, late fee frozen, receipts) · M5.2 void, cheque clear / bounce, credit settlement on generation · M5.3 receipt PDF (Half-A4) + signed QR verification + UPI QR · M5.4 reports (payments, collection PDF, items sold, defaulters, detailed concessions) · M5.5 client Collect Fee + receipt page · M5.6 client Reports · M5.7 verification.

| Milestone | Status | Notes |
|---|---|---|
| M5.1 Payments: Cash / UPI collect with `Idempotency-Key`, FIFO oldest-first, advance-credit wallet (append-only ledger) used first and topped up by surplus, late fee of the payment date frozen onto the bill, backdating, numbered immutable receipts, payment settings (UPI ID, receipt prefix) | Completed | 333 server tests |
| M5.2 Void (bills, late fee, credit and receipt reversed; newest first), cheque record / clear / bounce (applied only on clearance), advance credit auto-settles new bills after generation (CREDIT payment with receipt) | Completed | 342 server tests |
| M5.3 Half-A4 receipt PDF (PDFKit, QR, settlement breakdown, VOID watermark), signed QR token with public non-PII verification, UPI payment link from the school's own UPI ID | Completed | 350 server tests; qrcode 1.5 |
| M5.4 Reports: payments (filters, receipt range, serial / date sort, search, totals by mode) + collection PDF, defaulters (class-wise, late fee, PDF), items sold, detailed concessions | Completed | 362 server tests |
| M5.5 Client Collect Fee (search by student / parent / class, dues up to a month, Pay this month, Cash / UPI QR / Cheque, backdating, idempotent submit), payments list with Void and cheque clear / bounce, printable Half-A4 receipt, public QR verify page, Settings → Payments | Completed | 114 client tests |
| M5.6 Client Reports (Payments with filters, receipt range, void badge, PDF; Defaulters with PDF; Items sold) and Detailed Concessions page | Completed | 119 client tests |
| M5.7 Phase 5 verification: authz matrix for payments / receipts / reports (9 callers), 8 of 9 mutation checks caught (the survivor is a defence-in-depth wallet lock), independent code review (5 findings, all fixed, ADR-031), browser check on demo-school | Completed | 385 server + 120 client tests |

## Phase 6 — Razorpay TEST MODE — **Completed** (branch `phase-6/razorpay`, awaiting push / PR approval; Phase 5 was merged as PR #4)
Milestones (planned 2027-01-01): M6.1 gateway link, encrypted secrets, OAuth + test-key connection · M6.2 online orders, verify, idempotent settlement, parent fee APIs · M6.3 webhook · M6.4 refunds, reconciliation job, online report · M6.5 client (Settings → Payment Gateway, Parent portal Pay Online, Reports) · M6.6 verification.

| Milestone | Status | Notes |
|---|---|---|
| M6.1 Gateway link: platform `payment_gateway_links` (account id unique, routes webhooks), AES-256-GCM encrypted secrets bound to the school, connect with Razorpay TEST keys (checked against Razorpay) or OAuth (signed state, token refresh), live keys / live tokens refused (`RAZORPAY_ALLOW_LIVE=false`), disconnect wipes secrets, online payments switch, Super Admin only | Completed | 9 new server tests; fake Razorpay server for tests |
| M6.2 Online payments: server-computed order amount at the school's own Razorpay account (advance credit taken off, repeat tap reuses the open order), checkout verify (HMAC + confirmed with Razorpay, authorized payments captured), one idempotent settlement shared with webhook / reconciliation (unique Razorpay payment id), receipt marked online, staff cannot void an online payment, parent APIs: children with dues, fees, payments, receipt PDF, payment progress | Completed | 13 new server tests |
| M6.3 Webhook `POST /webhooks/razorpay`: raw-body signature checked with the school's own secret only after the school is found from the account id, each event id processed once (`webhook_events`), payment.captured / order.paid settle through the same idempotent path as verify, payment.failed noted, an event that failed is forgotten so Razorpay's retry works, other school's payments ignored | Completed | 9 new server tests |
| M6.4 Refunds (full, School Super Admin only; checked before money moves, idempotent at Razorpay, a refund sent but not booked stays visible and is completed by the job), dashboard refunds booked from the webhook (partial ones only noted), void now shares one reversal with refund, reconciliation job (settles captured-but-unreported payments, expires unpaid orders, completes stuck refunds; Redis-locked timer + support button), `/reports/online-payments` and Online totals in payment reports | Completed | 10 new server tests |
| M6.5 Client: Settings → Payment Gateway (Super Admin only: test keys / Razorpay login, secrets never shown, disconnect with confirmation, online payments switch, webhook details, check-pending button), Parent portal **Fees & receipts** (children, dues, bills, payments, receipt PDF) with **Pay online** through Razorpay Checkout (server-made order, verify, honest pending / dismissed states), Refund button for online payments (Super Admin only, no Void), Reports → Online payments (payments, refunds needing attention, open orders) | Completed | 15 new client tests (135 total) |
| M6.6 Phase 6 verification: authz matrix for 19 Phase 6 routes × 9 callers, 15 mutation checks (all caught), independent code review (7 findings, all fixed, ADR-032), browser check on demo-school (connect, parent Fees & receipts, order at the gateway, signed webhook settles, receipt RCP-00002) | Completed | 451 server + 137 client tests |

## Phase 7 — Academics & portals — **Completed 2027-01-02** (branch `phase-7/academics`, Phase 6 merged as PR #5)
Milestones (planned 2027-01-02): M7.1 holidays + student / staff attendance + register · M7.2 grading policy, exams, marks, publish lock, results and ranks · M7.3 report cards + admit cards · M7.4 timetable (clash guard) + substitutions · M7.5 homework, conduct, parent / student read APIs · M7.6 client staff console · M7.7 client Teacher and Parent portals · M7.8 verification.

| Milestone | Status | Notes |
|---|---|---|
| M7.1 Holidays (whole school or some classes, cannot hide attendance already taken), student attendance (class teacher's own section or office; roll call with Mark all present; Sundays / holidays / future dates blocked; teachers correct only the last 7 days), monthly register (P / A / S / H, totals, %) + PDF, staff attendance (office; present / absent / leave) | Completed | 9 new server tests |
| M7.2 Grading policy (Q-06: overall pass %, every subject passed on / off, optional grade bands; Super Admin), exams per class (type, subjects with max / pass marks and date sheet, instructions), marks grid (class teacher all subjects, subject teacher via timetable; max / one decimal / absent), results (total, %, Pass / Fail / Incomplete, grade, competition ranks 1-2-2-4 in section and class), publish only when complete, locks marks and exam for everyone, unpublish with reason; marks and publishing serialised in a transaction | Completed | 10 new server tests |
| M7.3 Report cards (PDF, one page per student: subject marks, total, %, Pass / Fail badge, grade, class and section rank, three signatures; only for published results) and admit cards (PDF, two per A4 with date sheet, instructions, two signatures); print list with fees due up to a month so defaulters can be left out; both accept a section filter and an exclude list | Completed | 3 new server tests (13 in exams suite) |
| M7.4 Timetable (8 periods, Mon–Sat, office edits period by period; a teacher can never be double-booked in a period — checked, and backed by a unique index so simultaneous saves also cannot clash), section and teacher timetables (teachers read only own sections / own timetable, with their cover duties), cover plan per day (free teachers per period with counts; absent / busy / already covering excluded, using staff attendance), substitution assigned from the timetable, removed with the period | Completed | 10 new server tests |
| M7.5 Homework (class teacher any subject, subject teacher via timetable, office; removable by author / class teacher / office), weekly conduct (four 0–10 scores + remark per week, class teacher / office), read-only parent and student APIs under `/portal/academics` (children, attendance month + session, homework, conduct, **published** results with ranks, report-card PDF, upcoming exam date sheet, section timetable); a login sees only its linked children (student = themselves); parent fee screens unchanged | Completed | 10 new server tests |
| M7.6 Client staff console: Attendance page (roll call with P / A and Mark all present, monthly register + PDF, staff attendance with leave, holidays), Exams & Results page (create exam with date sheet, marks entry with Absent and range check, results with Pass / Fail and ranks, publish / unpublish with reason, print admit cards and report cards with fees-due column and untick-to-exclude), Timetable page (clickable weekly grid with clash message, teacher timetable, substitution plan with free teachers and assign / remove cover), Settings → Results (pass rule + grade bands, Super Admin only) | Completed | 16 new client tests (153 total) |
| M7.7 Teacher Portal (section picker, Attendance with register, Homework for allowed subjects, Students with Report to office, Conduct, Results = marks entry + results for own classes' exams, own Timetable with cover duties; class-teacher-only tabs say so for subject teachers) and Parent / Student Portal (child picker, fees due + link to pay, attendance by day and session %, homework, weekly conduct, published results with ranks + report-card PDF, exam date sheet, timetable); new `GET /portal/teacher/overview` | Completed | 14 new client tests (167 total), 1 new server test |
| M7.8 Phase 7 verification: authorization matrix (45 routes: each role x each Phase 7 route), 25 mutation checks (24 caught; the survivor is an intentional second guard), independent code review (4 findings fixed: history read by enrollment, publish vs marks race, exam edit vs marks race, cover dropped when a period changes), browser check on demo-school (owner login, roll call + register, Exams, Timetable, Settings → Results, parent portal), docs + ADR-033 | Completed | 45 matrix routes + review-fix tests; full run 544 server + 167 client |

## Phase 8–9 — Planned
See roadmap. Phase 10 (AWS deployment) — Deferred.

## Business decisions — **Recorded 2026-12-31**
All 12 decisions recorded (roadmap §"Business Decisions", PRD §4, ADR-016…022). Delivery strategy: **pilot school first**, multi-school onboarding preserved.

## Deferred / waiting
| Item | Status |
|---|---|
| Production Razorpay partner onboarding | Deferred (Q-11) — test mode only |
| Production WhatsApp (school-owned WABA) | Deferred (Q-12) — sandbox only |
| `Undo Services` | Decided (Q-02, ADR-027) — undo a Promote Class batch; built in Phase 3 |

## Working agreements
- Git: personal account abdul826 only; work on a phase branch, push only with the owner's approval, merge through a GitHub PR.
- **SETUP_GUIDE.md** (clone + setup + run, beginner steps in Hinglish) is updated in every phase (new setup steps, new features in the table, version history) and pushed with that phase's branch.

## Known limitations (current)
- Staff Console pages are honest placeholders ("planned for Phase N"); no fake data is displayed.
- The client uses `react-router@7` because `react-router@8` requires React 19 (React 18 is mandated).
- shadcn/ui components are hand-adapted with `forwardRef` for React 18 (upstream templates assume React 19 ref-as-prop).
- Tenant directory cache is per-process (≤30s staleness across instances); Redis pub/sub invalidation planned with multi-instance deployment.
- All tenant DBs share one MongoDB user; per-tenant DB users are an optional later hardening.
- Work happens on feature branches; merges to `main` go through a GitHub pull request after owner review.
- Dashboard shows only admission figures; student KPIs on the dashboard and fee KPIs arrive with Phases 4–5.
- Student/staff photos are not uploaded yet (needs secure file storage); ID cards show initials in the photo box.
- Fees: Collect Fee, receipts, advance credit and reports are built (Phase 5); online payment (Razorpay), WhatsApp receipts and the parent portal fee view come in Phase 6+. Optional fee heads other than Transport need a per-student opt-in (not built). Late fee is computed on read and frozen at collection in Phase 5.
- Teacher portal (Phase 7) is built: class teacher and subject teacher scopes. Messages and announcements arrive in Phase 8.
- No self-service *forgot password* (staff reset via Office Logins; owner via platform support). Email/SMS reset needs a messaging provider (Phase 8).
- Logo is a https URL; file upload arrives with secure file storage.
- Teacher / Parent portals are built (Phase 7); their logins are provisioned by Give Access. Student logins are not created by the app yet (STUDENT users need `linkedStudentIds` set by hand). Portal results are recomputed per request (no cache).
- Login lockout is per account (5 failures → 15 min) and answers like a wrong password, so users are told generically that repeated failures lock the account.
- New-admission concession (Q-07) treats a student as "new" when their first enrollment in the app is in the billed session (`admissionAcademicYearId`), not by `admissionDate`. When a school first moves to the app, every imported student is therefore "new" in that first session; the Functional Guide tells schools to add the concession head from the next session. A fix (e.g. derive "new" from the admission date, or an "existing student" flag on import) needs an owner decision. Found while building the sample data (2027-01-02).
