# Architecture Decisions (ADR Log)

Format: ID — Decision — Context — Consequences. Status: Accepted unless noted.

**ADR-001 Database-per-school tenancy.** One shared codebase; platform DB `erp_platform`; each school gets `erp_t_<slug>`. Mandated by Development-Prompt §3. Consequences: strong data separation, per-school backup/restore; requires connection manager, per-tenant indexes at onboarding, cross-DB analytics only via platform jobs.

**ADR-002 Tenant resolution by host subdomain; token tenant must match.** `{slug}.<APP_BASE_DOMAIN>` (dev `*.localhost`). JWT includes `tid` + `aud`; mismatch → 403. Dev-only `X-Tenant-Slug` header behind `ALLOW_TENANT_HEADER`. DB names are server-generated and never accepted from requests.

**ADR-003 Shared pool + `useDb` handles in a bounded LRU cache.** One mongoose connection pool; per-tenant DB handles from `useDb(dbName, {useCache:false})` cached in an LRU (`TENANT_CONNECTION_CACHE_MAX`). Models compiled per handle via a schema registry. Avoids N connection pools for N schools.

**ADR-004 Tenant-namespaced Redis, jobs and sockets.** Keys `t:{tenantId}:…`; platform keys `p:…`; BullMQ jobs require `tenantId` and workers re-validate tenant status; Socket.IO rooms prefixed by tenant.

**ADR-005 JavaScript (ESM) only; React 18.** Per Development-Prompt §5. The AI Studio TS/React 19 scaffold is archived in `legacy/ai-studio-scaffold/` (preserved, not built).

**ADR-006 Razorpay via Technology Partner OAuth; TEST MODE ONLY.** Razorpay docs: ERP software = Technology Partner, must use OAuth; merchants should not share API secrets. Test via dev OAuth client (`mode=test`). Local fallback strategy `DEV_TEST_KEYS` accepts only `rzp_test_*`. `RAZORPAY_ALLOW_LIVE=false` platform guard. Tokens encrypted (AES-256-GCM). Webhooks routed by verified `account_id`; dedupe by `x-razorpay-event-id`. Sources: razorpay.com/docs/partners/technology-partners/…

**ADR-007 Money in integer paise.** Avoids float errors; matches Razorpay units.

**ADR-008 Exact annual spread.** `split(annual, 12)` → base = floor, remainder distributed +1 rupee to first N months (`spreadRemainderPolicy`, default `FIRST_MONTHS`). Σ always equals annual. Replaces `Math.ceil`.

**ADR-009 Idempotency for money-moving operations.** `Idempotency-Key` header + tenant `idempotency_keys` collection + unique constraints (Razorpay payment id, webhook event id) + MongoDB transactions.

**ADR-010 Time & periods.** Business timezone Asia/Kolkata; dates `YYYY-MM-DD`; billing `YYYY-MM`; academic year April–March (configurable per school).

**ADR-011 Student enrollments for academic history.** `students` = identity; `student_enrollments` = per-year class/section/roll/status. Promotions append, never overwrite.

**ADR-012 WhatsApp Meta Cloud API, sandbox first, school-owned WABA later.** Per-school encrypted credentials; daily quota per school; sandbox mode logs only.

**ADR-013 Testing stack.** Vitest + Supertest against the real Docker MongoDB replica set and Redis (separate `*_test_*` DB names, dropped after run). Rationale: transactions & isolation must be tested on a real replica set.

**ADR-014 Credentials encryption.** AES-256-GCM, key from `CREDENTIALS_ENCRYPTION_KEY` (32-byte base64) with `keyVersion` for rotation; secrets never serialized to API responses.

**ADR-015 Local infra.** Docker Compose runs only MongoDB 7 (rs0, single node) and Redis 7 with named volumes, bound to 127.0.0.1. API and client run on host. No AWS/Nginx/SSL now.
