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

## Phase 2 — Authentication, platform console, public site — **In Progress** (branch `phase-2/auth`)
| Milestone | Status | Notes |
|---|---|---|
| M2.1 School auth core (JWT + rotating refresh, cookies, CSRF, rate limit, lockout, guards, forced password change, audit) | Completed | 61 server tests; ADR-023/024 |
| M2.2 Platform auth + Platform API (platform host only, admins/sessions, CLI bootstrap, schools list/onboard/status, audit list) | Completed | 76 server tests |
| M2.3 Office Logins (create with one-time temp password, list, deactivate/reactivate, reset password; SCH_SUPER only) | Completed | 85 server tests. Deactivate/reset are recommended additions to FR-004 |
| M2.4 Public site + admissions API (honeypot, per-IP limit, admissions-open check, per-school APP numbers), admissions queue workflow, branding/public-site settings | Completed | 98 server tests. Convert-to-student → Phase 3 |
| M2.5 Client auth (login email/phone, forced change-password, RequireAuth + role guards, role homes, role-filtered menu, CSRF header + single-flight refresh, logout, Teacher/Parent portal placeholders) | Completed | 32 client tests + browser E2E |
| M2.6 Client public site (landing IMG-01/02, Apply form, Register → Apply), Dashboard (real admission counts), Admissions queue, Office Logins, Settings (branding + public site) | Completed | 45 client tests + browser E2E; route-level code splitting |
| M2.7 Client Platform Console (platform.<base>: neutral branding, platform login/forced change, schools list/search/filter, onboarding with auto address + one-time password, suspend with reason / activate, audit log) | Completed | 54 client tests + browser E2E |
| M2.8 Phase 2 verification | Planned | |

Scope change: Give Access → Phase 3 (ADR-025).

## Phase 3–9 — Planned
See roadmap. Phase 10 (AWS deployment) — Deferred.

## Business decisions — **Recorded 2026-12-31**
All 12 decisions recorded (roadmap §"Business Decisions", PRD §4, ADR-016…022). Delivery strategy: **pilot school first**, multi-school onboarding preserved.

## Deferred / waiting
| Item | Status |
|---|---|
| Production Razorpay partner onboarding | Deferred (Q-11) — test mode only |
| Production WhatsApp (school-owned WABA) | Deferred (Q-12) — sandbox only |
| `Undo Services` | Deferred (Q-02) — scope to be verified in Student Management phase |

## Known limitations (current)
- Staff Console pages are honest placeholders ("planned for Phase N"); no fake data is displayed.
- `/` redirects to `/console/dashboard` until the public website is built in Phase 2.
- The client uses `react-router@7` because `react-router@8` requires React 19 (React 18 is mandated).
- shadcn/ui components are hand-adapted with `forwardRef` for React 18 (upstream templates assume React 19 ref-as-prop).
- Tenant directory cache is per-process (≤30s staleness across instances); Redis pub/sub invalidation planned with multi-instance deployment.
- All tenant DBs share one MongoDB user; per-tenant DB users are an optional later hardening.
- Commits are local only; nothing pushed to `origin`.
