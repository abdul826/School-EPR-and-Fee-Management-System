# Test Results

Only results of commands that were actually executed are recorded here.

## 2026-12-31 — Milestones M1.1–M1.4 (Foundation & multi-tenant core)

**Environment:** Windows, Node v26.15.0, npm 11.21.3, Docker 29.10.1, `mongo:7.0` single-node replica set `rs0`, `redis:7-alpine`.
**Command:** `npm test -w server` (Vitest 5.1.2, Supertest 7.3.2) against real Docker MongoDB + Redis; each test file uses random DB/key prefixes and drops them afterwards.

| Suite | Tests | Result |
|---|---|---|
| `tests/unit.tenancy.test.js` — slug/host parsing, DB-name derivation, Redis key namespacing, config guards, CORS origin checker | 11 | ✅ Pass |
| `tests/tenancy.integration.test.js` — onboarding (+ rollback, duplicates, orphan-DB refusal), HTTP tenant resolution, header override rules, DB-name injection, suspension, cross-school isolation (incl. ObjectId), audit-log immutability, connection-cache bound, Redis isolation, health | 22 | ✅ Pass |
| **Total** | **33** | **33 passed, 0 failed** |

### Defects found by tests and fixed in this milestone
1. **Onboarding rollback race** — mongoose `autoCreate` recreated the tenant DB in the background after rollback dropped it. Fix: `autoCreate:false`, `autoIndex:false` on the base connection; collections/indexes created explicitly.
2. **Platform DB addressable as tenant DB** — a platform DB name starting with the tenant prefix passed tenant-DB validation. Fix: config refuses `PLATFORM_DB_NAME` that starts with `TENANT_DB_PREFIX` (+ unit test).
3. **Mongoose `useDb` leak** (found by source inspection, covered by test) — every handle is pushed to `otherDbs`; evicted LRU handles are now detached so the cache bound really bounds memory.

### Manual smoke test (running server)
- `npm run tenant:create` onboarded `school-a` → `erp_t_school_a` and `school-b` → `erp_t_school_b` (both ACTIVE).
- `GET /api/v1/health/ready` → `{mongo: up, redis: up}`.
- `GET /api/v1/tenant/context` with Host `school-a.localhost` → Alpha branding; `http://school-b.localhost:5000` → Beta branding.
- Host `unknown.localhost` → `404 TENANT_NOT_FOUND`; `X-Tenant-Slug: erp_platform` → `404 TENANT_NOT_FOUND`.
