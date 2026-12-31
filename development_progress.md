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

## Phase 1 — Foundation & multi-tenant core — **In Progress**
| Milestone | Status | Notes |
|---|---|---|
| M1.1 Monorepo, Docker Compose (Mongo rs0 + Redis, volumes), scaffold archived to `legacy/` | Completed | |
| M1.2 Express ESM skeleton (Zod config, pino, requestId, helmet, CORS, errors, health) | Completed | |
| M1.3 Platform DB, bounded tenant connection manager, model registry, tenant resolver, `/tenant/context` | Completed | |
| M1.4 Onboarding service + CLI, school status lifecycle, Redis tenant namespacing, platform audit | Completed | 33/33 tests |
| M1.5 Client scaffold (React 18 JS, Vite, Tailwind, shadcn/ui, Router, RTK, Axios, shell) | Planned | next |

## Phase 2–9 — Planned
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
- Tenant directory cache is per-process (≤30s staleness across instances); Redis pub/sub invalidation planned with multi-instance deployment.
- All tenant DBs share one MongoDB user; per-tenant DB users are an optional later hardening.
- Commits are local only; nothing pushed to `origin`.
