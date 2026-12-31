# 02 — Final SaaS Architecture (Database-per-School)

**Status:** Approved baseline (Phase 0). Supersedes `docs/06_TECHNICAL_ARCHITECTURE.md` where they conflict.
**Model:** One shared application codebase + one **platform database** + **one MongoDB database per school** + shared hosting + **school-owned Razorpay merchant accounts** (TEST MODE ONLY initially).

---

## 1. High-Level Topology

```
            Browser (school-a.<base>)        Browser (school-b.<base>)        Browser (platform.<base>)
                     │                                 │                                │
                     ▼                                 ▼                                ▼
   ┌─────────────────────────────── React 18 SPA (Vite, JS) ─────────────────────────────────┐
   └───────────────────────────────────────────┬─────────────────────────────────────────────┘
                                               │ /api/v1 (HttpOnly cookies, CSRF header)
                                               ▼
   ┌───────────────────────── Express API (Node.js ESM, single codebase) ─────────────────────┐
   │ requestId → helmet/cors → rateLimit → tenantResolver(host) → auth(JWT tid==tenant) → RBAC │
   │ → module routers (use req.tenant.db / req.tenant.models) → errorHandler                  │
   │ Socket.IO (/chat, rooms t:{tenantId}:*)    BullMQ workers (job.data.tenantId validated)   │
   └──────────────┬──────────────────────────────┬──────────────────────────────┬──────────────┘
                  │                              │                              │
         ┌────────▼────────┐          ┌──────────▼──────────┐          ┌────────▼────────┐
         │ erp_platform DB │          │ erp_t_<slug> DBs     │          │ Redis           │
         │ schools, admins │          │ (one per school)     │          │ t:{tenantId}:*  │
         │ razorpay links  │          │ students, fees, ...  │          │ bull:* queues   │
         └─────────────────┘          └──────────────────────┘          └─────────────────┘
                     MongoDB replica set (rs0) — transactions enabled
```

## 2. Platform Database (`erp_platform`)

| Collection | Purpose |
|---|---|
| `schools` | Tenant registry: `slug` (unique, `^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$`), `name`, `dbName` (server-generated `erp_t_<slug_underscored>`, unique, immutable), `status` (`PROVISIONING`/`ACTIVE`/`SUSPENDED`/`ARCHIVED`), `customDomains[]` (future), `plan`, `subscription` (future billing), `contact`, `onboardedBy`, timestamps |
| `platform_admins` | Platform operators (`PLATFORM_SUPER_ADMIN`), bcrypt hashes |
| `platform_sessions` | Refresh sessions for platform admins |
| `platform_audit_logs` | Onboarding, suspension, restore approvals, credential changes |
| `payment_gateway_links` | `tenantId` ↔ Razorpay `account_id` (unique), mode (`test`), encrypted OAuth tokens, status — used to route Razorpay application webhooks to the correct school |
| `messaging_links` | (future) WhatsApp WABA/phone-number-id ↔ tenant mapping for webhook routing |

The platform DB **never** stores school operational data.

## 3. School (Tenant) Databases (`erp_t_<slug>`)

Each contains the school's own operational collections (see `03_DATABASE_DESIGN.md`): users, settings, academic years, classes, sections, students, enrollments, staff, admissions, attendance, exams, fees, invoices, payments, receipts, credit ledger, concessions, transport, timetable, homework, conduct, store, salaries, expenses, audit logs, idempotency keys, etc.

## 4. Tenant Resolution (Trusted Context)

1. **Host-based resolution (primary):** `{slug}.{APP_BASE_DOMAIN}` → `slug`. Local dev: `{slug}.localhost` (browsers resolve `*.localhost` to 127.0.0.1). Reserved subdomains: `platform`, `www`, `api`, `admin`.
2. **Dev-only fallback:** `X-Tenant-Slug` header accepted **only** when `ALLOW_TENANT_HEADER=true` and `NODE_ENV!=='production'` (needed for tools/tests).
3. Slug is validated by regex, then looked up in `schools` (Redis/in-memory cached with short TTL). **The DB name is always taken from the platform record — never from request input.**
4. `status !== ACTIVE` → `403 TENANT_SUSPENDED` / `404 TENANT_NOT_FOUND` (uniform response, no enumeration detail).
5. **Authenticated requests:** JWT contains `tid` (tenant ObjectId) and `aud` (`school` or `platform`). Middleware rejects if `token.tid !== req.tenant.id` (`403 TENANT_MISMATCH`). Platform tokens never work on tenant routes and vice-versa.
6. Webhooks (Razorpay/WhatsApp) have no host tenant: tenant is resolved from the **verified** payload (`account_id` → `payment_gateway_links`) only after signature verification.

## 5. Connection Manager

- One shared `mongoose` base connection (single connection pool) to the replica set.
- Tenant DB handles via `connection.useDb(dbName, { useCache: false })`, wrapped in a **bounded LRU cache** (`TENANT_CONNECTION_CACHE_MAX`, default 50, idle TTL) — evicted handles are simply dropped (they share the pool, so no socket leak).
- Tenant models are compiled per tenant handle from a **schema registry** (`registerTenantModel(name, schema)`), so code never uses global models for tenant data.
- `getTenantContext(tenantRecord)` returns `{ id, slug, dbName, db, models }`. Only the tenant middleware, job workers, and webhook router can call it, always with a platform record.
- Isolation guarantees and limits: Object IDs from School A queried in School B's DB return nothing (different DB). Separate DBs do **not** protect against code that picks the wrong handle — hence the single entry point and tests. Optional hardening (deferred): per-tenant MongoDB users with `readWrite` on their DB only.

## 6. Redis, Jobs, Sockets

- **Keys:** `tenantKey(tenantId, ...parts)` → `t:{tenantId}:part1:part2`. Platform keys: `p:*`. Raw `redis.get(userInput)` forbidden; a namespaced client wrapper is used.
- **Rate limiting:** login limiter keyed by `t:{tenantId}:login:{identifier}` + IP.
- **BullMQ:** shared queues (`fee-generation`, `whatsapp`, `email`, `backup`, `reports`); every job **must** have `tenantId`; workers re-load the tenant from the platform DB and refuse inactive/unknown tenants.
- **Socket.IO:** handshake authenticates cookie JWT + host tenant; sockets join `t:{tenantId}:user:{userId}` and `t:{tenantId}:room:{roomId}`; server never trusts a client-provided room name without tenant prefixing + membership check.

## 7. Security Architecture (summary)

- Auth: bcrypt (cost 12), short-lived access JWT (15m) + rotating refresh token (7d, hashed in DB, reuse detection), HttpOnly `Secure` `SameSite=Lax` cookies, CSRF double-submit token header for state-changing requests.
- RBAC + resource ownership (teacher → assigned sections; parent → linked children).
- Input validation with Zod on every route; centralized error handler with safe messages + `requestId`.
- Secrets: env only (never in repo); merchant credentials encrypted with AES-256-GCM using `CREDENTIALS_ENCRYPTION_KEY` (key versioned for rotation); never returned by any API.
- Rate limits: global, login, public admission, attendance writes.
- File uploads: size/type allow-list, stored outside web root, random names.
- Audit logs: tenant-level `audit_logs` (immutable) + `platform_audit_logs`.

## 8. Payments (see ADR-006)

- **Production target:** Razorpay **Technology Partner + OAuth** per school (school authorises the platform; platform stores the school's access/refresh tokens encrypted; orders created with `Authorization: Bearer <school_access_token>`; funds settle to the school's own bank account).
- **Test mode only (now):** development OAuth client + `mode=test`, **or** dev-only `DEV_TEST_KEYS` strategy accepting `rzp_test_*` keys for local testing. Live keys (`rzp_live_*`) are rejected by code while `RAZORPAY_ALLOW_LIVE=false` (default, cannot be enabled by school admins).
- Flow: parent selects invoice(s) → server computes payable → creates order (receipt = internal `paymentIntent` id, notes carry `tenantId`) → Checkout → `verify` (HMAC of `order_id|payment_id`) → webhook (`X-Razorpay-Signature` on raw body, dedupe `x-razorpay-event-id`) → idempotent settlement transaction (allocation FIFO / chosen invoices, receipt, credit ledger, audit) → reconciliation job polls orders stuck in `PENDING`.
- Manual Cash / UPI (school VPA QR + UTR) / Cheque collection preserved.

## 9. Local Development Infrastructure

- `docker-compose.yml`: `mongo:7` (`--replSet rs0`, healthcheck that initiates the replica set, named volume `mongo_data`, port bound to `127.0.0.1:27017`) and `redis:7-alpine` (AOF on, named volume `redis_data`, `127.0.0.1:6379`).
- React (`client/`, Vite on 5173) and Express (`server/`, 5000) run on the host; Vite proxies `/api` and `/socket.io` preserving the `Host` header so `school-a.localhost:5173` resolves the tenant.
- AWS / Nginx / PM2 / Certbot: **deferred**; code stays 12-factor (env-driven, stateless API, health endpoints).

## 10. Repository Layout

```
School-EPR-and-Fee-Management-System/
├─ docs/                    # original 11 reference docs (unchanged)
├─ docs/implementation/     # corrected specs (this folder)
├─ legacy/ai-studio-scaffold/  # archived original scaffold (preserved)
├─ public/assets/aistudio/  # original screenshots + transcript (unchanged)
├─ server/                  # Express API (ESM, JS)
├─ client/                  # React 18 + Vite (JS)
├─ docker-compose.yml
├─ architecture_decisions.md, development_progress.md, test_results.md
└─ package.json             # npm workspaces (server, client)
```
