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

---

## Business-driven decisions (recorded 2026-12-31)

**ADR-016 Pilot-school-first delivery.** Build the complete ERP for one pilot school first, while keeping database-per-school (ADR-001) intact. Test suites always include a second school so isolation never regresses. No school-specific code paths; pilot-specific data lives only in that school's DB/settings.

**ADR-017 Authentication policy.** Public `Register` redirects to Apply for Admission (Q-01). All provisioned accounts, including shared class passwords, have `mustChangePassword=true` and cannot use other APIs until the password is changed (Q-03). Help: basic contextual Help drawer (Q-10).

**ADR-018 Configurable fee policies per school (no hardcoded rules).** Tenant `school_settings.feePolicies`:
- `lateFee: { enabled, perDayPaise, graceDays, maxCapPaise }` — no default ₹10/day; late fee is **disabled** until the school configures it, and a cap is mandatory when enabled (Q-08).
- `midSessionAdmission: { defaultPolicy: 'FULL_ANNUAL' | 'REMAINING_MONTHS' | 'PRORATED' }` with optional per-fee-head override; PRORATED only for heads where proration is meaningful (Q-09).
- `newAdmissionConcession`: configured by School Admin per fee head (flat/percentage), applied as `concessions` records linked to invoices + audit log — never as silent price reductions (Q-07).
Every policy change is audited; invoices store a snapshot of the policy used.

**ADR-019 Cheque allocation on clearance.** Cheque payments are recorded `PENDING_CLEARANCE` with no invoice allocation; clearance allocates FIFO in a transaction and issues the receipt; bounce marks `BOUNCED` with no financial effect on invoices (Q-05).

**ADR-020 Grading policy per school.** Initial: Pass/Fail + percentage. `school_settings.grading` holds pass criteria (per-subject pass marks, overall pass %) and optional grade bands for later use (Q-06).

**ADR-021 Restore approval split.** "Bring back deleted data" — School Super Admin. "Replace everything" — School Super Admin creates a restore request; Platform Super Admin approves; the job runs only after approval with a pre-restore snapshot (Q-04).

**ADR-022 External integrations stay in test/sandbox.** Razorpay TEST MODE only; production Technology Partner onboarding deferred (Q-11). WhatsApp sandbox/test mode; production model = school-owned WhatsApp Business accounts with per-school encrypted credentials (Q-12). `Undo Services` (Q-02) — see ADR-027.

---

## Phase 2 decisions

**ADR-023 Session design: two auth realms, cookie-only tokens.** School users and platform admins are separate realms with different JWT secrets (`JWT_SCHOOL_SECRET` ≠ `JWT_PLATFORM_SECRET`, enforced by config), audiences (`school` / `platform`), cookie names (`erp_at`/`erp_rt` vs `erp_pat`/`erp_prt`) and cookie paths. Access JWT (HS256, 15 min) carries `sub`, `tid`, `role`, `sv` (session version). Cookies are host-only (no `Domain`), so a school subdomain's cookies are never sent to another school; `tid` must still equal the host tenant (`403 TENANT_MISMATCH`). The user is re-loaded on every request so deactivation, role change and password change (`sessionVersion++`) take effect immediately. Refresh tokens are opaque 48-byte random values stored only as SHA-256 hashes in the school's own `refresh_sessions` (platform: `platform_sessions`), rotated on every use (the successor is inserted *before* the old token is conditionally revoked, so a family is never momentarily without an active session — found by code review, covered by a deterministic interleaving test); replaying a rotated token revokes the whole session family, except within a 10 s grace window where a parallel tab gets `200 {rotated:false}` and no new tokens. Consequences: one DB read per authenticated request (acceptable for school scale); no token is ever readable by JavaScript.

**ADR-024 CSRF and login abuse controls.** Double-submit CSRF: readable `erp_csrf` cookie echoed in `X-CSRF-Token` for every state-changing request on auth and authenticated routers (including login, to prevent login CSRF); anonymous public endpoints are exempt. Login: per-IP and per-identifier fixed-window Redis limits (tenant-namespaced keys, identifiers hashed), account lockout after `LOGIN_MAX_FAILURES` (default 5) for `LOGIN_LOCK_MINUTES` (15); locked accounts are refused even with the right password and answer exactly like a wrong password (`401 INVALID_CREDENTIALS`, dummy bcrypt, no `Retry-After`) so lockout cannot be used to discover which emails/phones have accounts (found by code review). Unknown accounts run a dummy bcrypt compare and return the same `401 INVALID_CREDENTIALS` as wrong passwords. Phone identifiers are normalised to E.164 (`+91…`).

**ADR-025 Give Access moved to Phase 3.** Provisioning student/parent/teacher logins needs the `students` and `staff` collections (Phase 3). Phase 2 delivers the auth core that already enforces Q-03 (`mustChangePassword` blocks every API except `/auth/me`, `/auth/change-password`, `/auth/logout`).

**ADR-026 Client session handling.** The SPA never sees tokens: it reads only the `erp_csrf` cookie and echoes it in `X-CSRF-Token` on unsafe requests. A 401 triggers one shared `POST /auth/refresh` (`/platform/auth/refresh` for platform calls) and a single retry; no refresh is attempted for auth endpoints or when the CSRF cookie is absent. Route guards (`RequireAuth`) enforce sign-in, `mustChangePassword` and roles; the server remains the authority (every API re-checks). Post-login redirects accept only same-app paths. Forms use React Hook Form + Zod mirroring server rules; server validation errors are mapped back onto fields.

**ADR-027 `Undo Services` = undo a promotion batch (Q-02, decided 2026-12-31).** The *Undo Services* button next to *Promote Class* (IMG-04) reverts a promotion done by mistake, as narrated in the demo (Segment 04). Each Promote Class action creates a `promotion_batches` record listing every student's old and new enrollment; undo works on the newest batch of a class/section first, runs in a transaction, deletes the batch's new enrollments and re-opens the previous ones (retained and passed-out students included), and is refused with `409` while any new-year record (invoice, payment, attendance, marks) references those enrollments. A reason is mandatory and the action is audited. Transport and fee changes are not part of this undo.

**ADR-028 Admission numbers and parent accounts (Q-13, Q-14).** Admission numbers come from a per-school `counters` sequence with a configurable prefix (default = school short code) and may be edited by School Admins; uniqueness is enforced per school among non-deleted students, and edits are audited. Parents get **one account per guardian mobile number** (E.164); Give Access links every sibling with that guardian phone to the same `PARENT` user, so one login shows all children.

**ADR-029 Student records keep their history (Phase 3 verification, 2026-12-31).** (1) Closed enrollments (left, promoted, retained, passed out) keep their roll number; *Update roll numbers* renumbers only enrolled students and skips numbers held by closed enrollments, so a section's history and an exact promotion undo stay intact. (2) A student has at most one valid TC: issuing claims `leftInfo.tcCertificateId` inside the transaction (a concurrent second request gets `409`); cancelling a TC frees the slot so a corrected TC can be issued — certificates themselves are never edited or deleted. (3) Teachers see only the current session's students of the sections where they are class teacher. (4) ID cards are a client print view (CR80 cards, 10 per A4, back sides mirrored per row for long-edge duplex) built from the student/staff list APIs; no server PDF is needed, and photos are shown as initials until secure file storage exists.

**ADR-030 Fee engine rules (Phase 4, 2026-12-31).** (1) *Money* is integer paise end to end; the client converts rupees/percent (×100 / basis points) and the server re-validates. (2) *Exact spread*: an annual amount is shared in whole rupees (ADR-008); every item stores its 12 installments on save, so bills never recompute. (3) *Bills copy amounts* from the fee structure at generation (lines + policy snapshot); later setup changes never alter old bills. (4) *Generation is idempotent and race-safe* via a unique partial index `{studentId, billingPeriod}` (MONTHLY, live) and a second one that lets only one live bill per student carry the previous dues; undo and regeneration **cancel** bills (`isLive:false`), they never delete them. Big runs write in 500-bill transactions with compensation on failure; a run that died half way shows as "Incomplete" and can be undone. (5) *Due date* is a due day (1–28) applied to every billed month. (6) *Late fee* (Q-08) is computed on read from the current policy (per-day, grace, mandatory cap); Phase 5 freezes the amount when a payment is collected. (7) *Mid-session admission* (Q-09, default FULL_ANNUAL): REMAINING_MONTHS bills from the admission month; PRORATED also charges that month by days, except heads spread over 12 months, which simply start in the admission month; a head can override the school default. (8) *New-admission concessions* (Q-07) are items of the fee structure (flat amount or percentage of that month's charges, rounded to the rupee) and become `concessions` records linked to each bill. (9) *Write-off and concessions* are records, allowed on part-paid bills, limited to the balance, reversible with a reason; a bill with a payment or a hand-made concession is never regenerated, cancelled or undone silently (bill lock, FR-021). (10) *Extra charges* are separate `EXTRA` bills so paid monthly bills are never touched. (11) Only one transport head exists; each student pays their own transport fee, with the structure amount as fallback. Optional heads other than transport need a per-student opt-in and are not offered yet.