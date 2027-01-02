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

## 2026-12-31 — Milestone M1.5 (Client scaffold & Staff Console shell)

**Stack verified:** React 18.3.1, react-dom 18.3.1, react-router 7.18.8 (v8 requires React 19 → rejected), Vite 8.4.6, Tailwind 4.3.5, radix-ui 1.10.1, Redux Toolkit 2.17, Axios 1.23.
**Command:** `npm test` (root → both workspaces), `npx vite build`.

| Suite | Tests | Result |
|---|---|---|
| `client/src/lib/format.test.js` — `en-IN` currency from paise, monogram | 4 | ✅ Pass |
| `client/src/App.test.jsx` — branding load, verified menu order, active link, placeholder honesty, Help drawer (+ no React ref warnings), root redirect, single request under StrictMode, invalid colour ignored, TENANT_NOT_FOUND / SUSPENDED / REQUIRED screens, network retry | 10 | ✅ Pass |
| Server suites (re-run, unchanged) | 33 | ✅ Pass |
| **Total** | **47** | **47 passed, 0 failed** |

Production build: ✅ `dist/` 387.6 kB JS (129.8 kB gzip), 22.3 kB CSS.

### Defects found and fixed in this milestone
1. **React 18 ref bug in shadcn components** (found in browser console): upstream shadcn templates assume React 19 ref-as-prop; `Button` (as Radix trigger) and `SheetOverlay` (inside Radix Portal) did not receive refs. Fixed with `forwardRef`; regression test fails without the fix (verified by temporarily reverting).
2. **Duplicate `/tenant/context` request** under React StrictMode (found via browser network check). Fixed with a thunk `condition` guard; covered by test.
3. **Mobile menu close button invisible** on the dark sidebar and light scrollbar on dark nav — styling fixed (visual check).
4. **Root workspace `package.json` written with a UTF-8 BOM** by PowerShell broke npm workspace detection — rewritten without BOM.

### Manual browser verification (API + Vite dev server)
- `http://school-a.localhost:5173/` → redirects to `/console/dashboard`, title "Alpha Public School", sidebar monogram "AS", 27 menu items in the documented order.
- `http://school-b.localhost:5173/console/students` (1366×800) → "Beta Convent School" branding, Students active, desktop sidebar layout matches screenshot tokens.
- Mobile width: hamburger opens the menu sheet; Help (मदद) drawer shows page-specific help and moves focus to Close.
- `http://no-such-school.localhost:5173/` → "School not found" screen with request reference.
- Network: exactly 1 `/api/v1/tenant/context` request per page load.

## 2026-12-31 — Milestone M2.1 (School authentication core)

**Command:** `npm test` (root → server + client). Branch `phase-2/auth`. New dependency: `jsonwebtoken@9.0.3`.

| Suite | Tests | Result |
|---|---|---|
| `server/tests/unit.auth.test.js` — Indian phone normalisation (E.164), email/phone identifier parsing, secret length/distinctness, production guards (bcrypt cost, Secure cookies) | 6 | ✅ Pass |
| `server/tests/auth.integration.test.js` — CSRF required on login; email login + cookie attributes (HttpOnly, SameSite=Lax, scoped paths); identical error for wrong password / unknown account + audit; phone login; same email in two schools stays separate; lockout (even with correct password) + unlock; per-identifier and per-IP rate limits with tenant-namespaced Redis keys + `Retry-After`; forced password change gate (Q-03); change-password validation; password change revokes other sessions and stale access tokens; role guard; deactivated user rejected immediately; refresh rotation; parallel-tab grace; refresh reuse → family revoked + audit; logout; refresh tokens stored only as hashes; School A access token on School B host → `403 TENANT_MISMATCH`; School A refresh token on School B → 401; platform-realm / wrong-audience / tampered / `alg:none` tokens → 401 | 22 | ✅ Pass |
| Existing server suites (config tests updated to supply secrets; bcrypt-cost assertion now follows config) | 33 | ✅ Pass |
| **Server total** | **61** | **61 passed** |
| Client suites (unchanged) | 14 | ✅ Pass |

### Mutation check (tests proven to catch regressions)
Temporarily removed each control and re-ran `auth.integration.test.js` (restored afterwards):
| Removed control | Result |
|---|---|
| `tid` vs host tenant check | 2 tests failed ✅ |
| Session-family revocation on refresh reuse | 1 test failed ✅ |
| `mustChangePassword` gate | 1 test failed ✅ |
| Account lockout check | 1 test failed ✅ |

### Other verification
- `npm run tenant:sync-indexes -w server` against local Docker MongoDB → `refresh_sessions` created in `erp_t_school_a` / `erp_t_school_b` with indexes `userId_1, tokenHash_1 (unique), familyId_1, expiresAt_1 (TTL)`.
- Fixed during the milestone: Mongoose 9 deprecation of `findOneAndUpdate({ new })` → `returnDocument`.
## 2026-12-31 — Milestone M2.2 (Platform authentication & Platform API)

**Command:** `npm test -w server`.

| Suite | Tests | Result |
|---|---|---|
| `server/tests/platform.integration.test.js` — platform API only on `platform.localhost` (404 on school/bare hosts); school APIs not served on platform host; CSRF on login; uniform bad-credential error; platform cookies scoped to `/api/v1/platform`; refresh rotation + logout; school token rejected on platform routes and platform token rejected on school routes; forced password change for provisioned platform admins; duplicate admin 409; schools API requires session; onboarding via API with one-time temporary password (school owner logs in with it, `mustChangePassword=true`); platform audit carries actor, actorId, requestId; validation (bad slug 400, duplicate 409); list filter/search/pagination incl. regex-injection-safe search; suspend → school host `403 TENANT_SUSPENDED` → reactivate; invalid status/unknown id; audit list + tenant filter; platform audit immutable | 15 | ✅ Pass |
| All server suites | 76 | ✅ 76 passed |

Mutation check: removing `requirePlatformHost` → 1 test failed ✅ (restored).
Refactor: school login now uses the shared `verifyLoginAttempt` helper (same lockout/timing rules for both realms); all M2.1 tests still green.
## 2026-12-31 — Milestone M2.3 (Office Logins)

**Command:** `npm test` (root).

| Suite | Tests | Result |
|---|---|---|
| `server/tests/officeLogins.integration.test.js` — 401 unauthenticated; `PASSWORD_CHANGE_REQUIRED` for pending owner; 403 for SCHOOL_ADMIN/TEACHER/PARENT; CSRF; create Principal with one-time temp password → phone login → forced change; owner-chosen password; list never leaks hashes; validation (name/email/phone/password); duplicate email/phone 409; per-school separation (same email allowed in another school); deactivate ends sessions + blocks login, reactivate; reset password unlocks + ends sessions + forces change + audit; cannot change self / another super admin / teacher / unknown / malformed id; School B owner cannot touch School A admin by id | 9 | ✅ Pass |
| All server suites | 85 | ✅ 85 passed |
| Client suites | 14 | ✅ 14 passed |

Mutation check: removing `requireRole('SCHOOL_SUPER_ADMIN')` → 1 test failed ✅ (restored).
## 2026-12-31 — Milestone M2.4 (Public site API, admissions queue, branding settings)

**Command:** `npm test` (root).

| Suite | Tests | Result |
|---|---|---|
| `server/tests/admissions.integration.test.js` — SCH_SUPER updates branding + public-site content (normalised phone/email/short code; audit lists only changed fields; `/tenant/context` reflects it); settings validation (colour, https-only logo URL, ≤8 highlights, phone); SCH_ADMIN read-only, TEACHER 403; anonymous `/public/school-info` without internal fields; `409 ADMISSIONS_CLOSED`; anonymous submission without CSRF, per-school numbering `APP-YYYY-00001`…; stored phone E.164, email lowercased, IP only as hash; validation (name, phone, future DOB, email, gender); honeypot silently dropped; 5/hour per IP per school (School B unaffected); queue requires staff role; search by name/phone digits, status filter, `byStatus` counts, regex-safe search; workflow NEW→CONTACTED→APPROVED with history + audit, illegal moves 409, rejection needs a reason; School B cannot read/update School A's application by id | 13 | ✅ Pass |
| All server suites | 98 | ✅ 98 passed |
| Client suites | 14 | ✅ 14 passed |

Mutation check: removing the status-transition guard → 1 test failed ✅ (restored).
`npm run tenant:sync-indexes -w server` → `counters` and `admission_applications` created in both local school DBs.
## 2026-12-31 — Milestone M2.5 (Client authentication)

**New client deps:** `react-hook-form@7.94`, `@hookform/resolvers@7.1.2`, `zod@4.6.7` (React 18 peer range verified; all resolver peers optional).
**Command:** `npx vitest run` (client), `npx vite build`.

| Suite | Tests | Result |
|---|---|---|
| `client/src/api/client.test.js` — CSRF header only on unsafe methods; `ensureCsrf` fetches only when missing (school/platform prefix); concurrent 401s → exactly one refresh then retries; platform requests use `/platform/auth/refresh`; failed refresh notifies listeners without looping; no refresh for login failures; no refresh when the browser never had a session | 7 | ✅ Pass |
| `client/src/auth.test.jsx` — anonymous → login → back to the originally requested page; client-side validation with `aria-invalid`; INVALID_CREDENTIALS / RATE_LIMITED messages; open-redirect target ignored; Teacher → `/teacher`, Parent → `/portal`, both kept out of the console; forced password change (validation, success → dashboard); wrong current password; School Admin menu hides Office Logins / Recycle Bin / Backup / Audit Log and direct URL redirects; sign out | 11 | ✅ Pass |
| `client/src/App.test.jsx` (updated for sessions: StrictMode → exactly one `/tenant/context` and one `/auth/me`) | 10 | ✅ Pass |
| `client/src/lib/format.test.js` | 4 | ✅ Pass |
| **Client total** | **32** | **32 passed** |

Build: ✅ (warning: main chunk > 500 kB after adding forms/validation — route-level code splitting planned in M2.8).

### Defect found and fixed
- **Post-login redirect lost** (found by test): React Router 7 runs navigations in a transition, so the login page re-rendered once more and its "already signed in" redirect overrode the requested page. Fixed by a single declarative redirect that honours a validated `from` path.
- **Useless refresh call for first-time visitors** (found in browser console): `/auth/me` 401 triggered a refresh that could only fail (no CSRF cookie ⇒ no session). Interceptor now skips it; covered by test.

### Live end-to-end (API :5000 + Vite :5173, local Docker Mongo/Redis)
1. `npm run platform:create-admin` → local platform admin (credentials kept outside the repo).
2. Platform API over `platform.localhost`: CSRF → login 200 → `GET /platform/schools` lists `school-a`, `school-b` → `POST /platform/schools` onboarded `demo-school` → `erp_t_demo_school` with a one-time temporary password.
3. Browser `http://demo-school.localhost:5173/console/admissions` → redirected to `/login` (Demo Public School branding) → temp password → forced **Set a new password** → dashboard.
4. `document.cookie` exposes only `erp_csrf` (session cookies are HttpOnly). Reload keeps the session; full 27-item menu for Super Admin; Sign out → `/console/settings` redirects to `/login`.
## 2026-12-31 — Milestone M2.6 (Public site & console pages)

**Command:** `npm test` (root), `npx vite build` (client).

| Suite | Tests | Result |
|---|---|---|
| `client/src/pages.test.jsx` — landing shows only configured sections (no Fees link without a fees note), highlights, Register/Login links; nothing invented for an unconfigured school; `/register` → Apply form, client validation, submission → application number; closed-admissions notice; "Go to dashboard" for signed-in users; admissions counts, drawer, rejection needs a note, workflow call; search + status filter params; office login creation → one-time temporary password → pending badge; deactivate with confirmation; 409 conflict message; settings save (empty repeater rows dropped, sidebar branding updated live); School Admin read-only settings; settings validation; dashboard real counts + role-specific quick actions | 13 | ✅ Pass |
| All client suites | 45 | ✅ 45 passed |
| All server suites (logout now also clears the CSRF cookie — assertion added) | 98 | ✅ 98 passed |

Build: ✅ route-level code splitting — main chunk 604 kB → 402 kB (no size warning); pages load as separate chunks.

### Live end-to-end (demo-school, API + Vite)
1. Owner signs in → Settings: short code, colour `#0F766E`, tagline, admissions open, 2 highlights, Principal card, phone `98000 11111` (stored `+919800011111`), address, About, Why-us point → saved; sidebar monogram + colour update instantly.
2. `/` shows the configured landing (About · Why us · Contact; no Fees link) — screenshot matches IMG-01 layout.
3. Register → `/apply` → application `APP-2026-00001`; honeypot not visible.
4. Admissions → drawer → "Mark contacted" with note → tabs `All 1 · New 0 · Contacted 1`.
5. Office Logins → create "Prakash Rao" (mobile `98111 22233`) → one-time temporary password shown → row shows *Password change pending*.
6. Sign out → Principal signs in **by mobile number** with the temp password → forced change → dashboard "Welcome back, Prakash"; menu 23 items (Office Logins, Recycle Bin, Backup, Audit Log hidden); `/console/office-logins` redirects to dashboard; Settings read-only.
7. Sign out → public page makes no session calls (CSRF cookie cleared on logout).

### Defects found and fixed
- API dev server restarted mid-test because `node --watch` reacts to `node_modules` changes during `npm install` (one 502) — environmental, no code change.
- Redundant `/auth/me` + refresh 401s after logout — fixed by clearing the CSRF cookie on logout and skipping session checks without it.
## 2026-12-31 — Milestone M2.7 (Platform Console client)

**Command:** `npx vitest run` (client), `npx vite build`.

| Suite | Tests | Result |
|---|---|---|
| `client/src/platform/platform.test.jsx` — platform host detection; platform host never requests `/tenant/context`; neutral branding; platform login (wrong password message, `ensureCsrf('/platform/auth')`); schools table with database name and school URL; onboarding with auto-suggested address, exact request payload, one-time password + school link; reserved address rejected client-side; suspension requires a reason (PATCH payload checked); audit log rendering; sign out; slug suggestion (30-char cap) | 9 | ✅ Pass |
| All client suites | 54 | ✅ 54 passed |

Build: ✅ Platform console is a separate lazy chunk (`PlatformApp` 7.4 kB) — school users never download it.

### Live end-to-end
- `http://platform.localhost:5173` → "School ERP Platform" sign-in → Schools: `demo-school`, `school-b`, `school-a` with their database names.
- Suspend *Demo Public School* with a reason → `http://demo-school.localhost:5173` shows **School account suspended** (with request reference) → Activate → public site back.
- Audit log lists `SCHOOL_STATUS_CHANGED` (both directions, with reason), `PLATFORM_LOGIN`, `SCHOOL_ONBOARDED`, `PLATFORM_ADMIN_CREATED` with actor and IP.
## 2026-12-31 — Milestone M2.8 (Phase 2 verification)

**Command:** `npm test` (root).

| Suite | Tests | Result |
|---|---|---|
| `server/tests/authz-matrix.integration.test.js` — 10 endpoints × 9 callers (anonymous, pending-password owner, SCHOOL_SUPER_ADMIN, SCHOOL_ADMIN, TEACHER, PARENT, STUDENT, School B session on School A host, platform token as school cookie) against the roles matrix in `05_ROLES_AND_PERMISSIONS.md`; platform routes accept only platform sessions and do not exist on school hosts; settings GET→PUT round-trip | 11 | ✅ Pass |
| `server/tests/auth.integration.test.js` (+2: deterministic rotation interleaving; 5 rounds of truly parallel two-tab refresh) | 24 | ✅ Pass |
| **Server total** | **111** | **111 passed** |
| **Client total** | **54** | **54 passed** |
| **Grand total** | **165** | **165 passed, 0 failed** |

### Independent code review (read-only review agent over `main...phase-2/auth`) — 2 findings, both fixed
1. **Refresh rotation race (Medium):** old token was revoked before its successor existed; a parallel refresh in that gap was treated as theft (family revoked) and the successor inserted afterwards stayed active in a "revoked" family. Fix: insert successor first, then conditionally revoke the old token (delete successor if the revoke loses). Proof: new deterministic test fails on the previous code (`REUSED` instead of `RACE`) and passes now. A purely timing-based parallel test did *not* reproduce it locally — hence the deterministic test.
2. **Account enumeration via lockout (Medium):** locked accounts returned `429` + `Retry-After` while unknown identifiers returned `401`. Fix: locked accounts now return the same `401 INVALID_CREDENTIALS` with a dummy bcrypt compare; the login screen explains that repeated failures lock the account.

### Also fixed in this milestone
- **Settings round-trip (found by the matrix test setup):** `GET /settings/branding` returns `null` for empty fields, which `PUT` rejected. Optional fields now accept `null`.
## 2026-12-31 — Milestone M3.1 (Academic masters) — branch `phase-3/students`

Baseline: PR #1 merged to `main` (`b674b44`); `npm test` on merged main → 111 + 54 passed.
**Command:** `npm test` (root), `npx vite build`.

| Suite | Tests | Result |
|---|---|---|
| `server/tests/academics.integration.test.js` — session dates from start month (incl. leap year, January start); first session auto-current, switching keeps exactly one current + audit; duplicate / overlapping (after start-month change) / out-of-range sessions rejected; bulk classes in order with shared sections; later classes appended; case/space-insensitive duplicates (409) and duplicates inside one request (400, nothing written); section add/rename/deactivate with per-class uniqueness; reorder requires every class once; final class cannot be deactivated; subjects create/edit/clear code/deactivate with unique name and code; teacher 403 / anonymous 401; academic settings Super-Admin-only and validated; School B cannot see or change School A's classes/sections or point its final class at them; unknown routes still 404; every change audited | 13 | ✅ Pass |
| `client/src/academics.test.jsx` — first session + classes with sections + final class saved (exact payloads); move-up reorder and make-current; server conflict message; rules read-only for School Admin; Subjects add / duplicate error / edit / deactivate | 4 | ✅ Pass |
| **Totals** | **124 server + 58 client = 182** | **182 passed** |

Live check (demo-school): session 2026-27 (current), 13 classes Nursery → Class 10 each with sections A, B, final class = Class 10, subjects English/Hindi/Mathematics. `tenant:sync-indexes` created the new collections in all 3 local school DBs.
## 2026-12-31 — Milestone M3.2 (Teachers & staff)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/staff.integration.test.js` — auto `EMP-0001` codes, custom codes unique (case-insensitive), validation (type, phone, paise integer, real date); type filter, regex-safe search, edit + clear optional field; teacher Give Access → one-time password → phone login with `mustChangePassword`, `users.staffId` link, changing the staff mobile moves the login, re-issuing ends old sessions; refused for non-teaching / no contact / mobile used by another login; cannot drop the last contact or switch to non-teaching while a login is active; deactivating ends sessions immediately; revoke; class teacher must be an active teacher; admins only; School B cannot read or grant School A staff | 7 | ✅ |
| `client/src/staff.test.jsx` — add teacher (₹35,000.50 → 3500050 paise), Give Access one-time password, login badges; client validation | 2 | ✅ |
| **Totals** | **131 server + 60 client** | **all passed** |
## 2026-12-31 — Milestone M3.3 (Transport masters)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/transport.integration.test.js` — buses (registration upper-cased, driver mobile normalised, capacity bounds, duplicate name 409, clearing optional fields); stoppages linked only to active buses, fee as non-negative integer paise, unlinking; modes as master list (duplicate 409, sorted); admin-only; School B isolation | 4 | ✅ |
| `client/src/transport.test.jsx` — add bus, invalid fee message, stoppage with ₹800 → 80000 paise and bus link | 1 | ✅ |

Decision: the demo says modes of transport are *added* in the master, so modes are a per-school list (not a hard-coded enum as in `docs/07`).
## 2026-12-31 — Milestone M3.4 (Students & enrollments)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/students.integration.test.js` — create with first enrollment in the current session; generated `ADM-2026-0001` (short-code / configured prefix `APS`), manual numbers unique case-insensitively, generator skips manually taken numbers; validation incl. class–section pairing and other-school section ids; transport references + fee defaulted from stoppage; `NO_CURRENT_SESSION`; list ordered by class/section/roll with Boys/Girls summary; filters class, gender, category, sub-category, transport, name/guardian/phone/full-name/admission-no search, regex-safe, new/old admissions; pagination; teacher sees only own section (list, detail 404, writes 403); edit + clear fields, audited admission-number change, duplicate 409, required guardian fields; section move + per-section unique roll number 409; class without that section 400; alphabetical roll numbers 1..n; academic history; approved application → student once (pre-filled name split, DOB, guardian), not before approval, not twice; School B cannot read/change School A students | 15 | ✅ |
| `client/src/students.test.jsx` — list + summary, filter params, details drawer with history; add-student validation, server field error mapping, payload (₹1500.50 → 150050 paise, no admission no. when empty); teachers kept out of the console | 3 | ✅ |
| **Totals** | **150 server + 64 client** | **all passed** |
## 2026-12-31 — Milestone M3.5 (Import / export / bulk add)

New server dependency: `pdfkit@0.21.0` (mandated stack; ESM import smoke-tested).

| Suite | Tests | Result |
|---|---|---|
| `server/tests/studentTransfer.integration.test.js` — CSV parser (quotes, escaped quotes, CRLF, BOM, unterminated quote) and formula-injection neutralisation on export; import reports every row problem (duplicate in file, unknown class/section, invalid date/phone/dues) with CSV line numbers and writes nothing; dry run then import in one transaction with normalisation (`F`→FEMALE, `gen`→GENERAL, DD/MM/YYYY dates, rupees→paise, class/section names case-insensitive); duplicates against existing admission/roll numbers; own JSON export re-imports; malformed JSON/CSV 400; >1000 rows 400; bulk add to a section; CSV export headers/filters/filename; PDF export starts with `%PDF-`; export audited; teacher 403; other school sees nothing | 11 | ✅ |
| `client/src/studentTransfer.test.jsx` — check → errors → clean check → import (dryRun true/true/false, file content sent); export with current filters; bulk add payload | 3 | ✅ |

Fixed: client tests could time out on the first lazy-loaded page compile (flaky) → Testing Library `asyncUtilTimeout` 3 s.
Decision: transport details are not part of import (set per student after import); documented in the import dialog columns.
## 2026-12-31 — Milestone M3.6 (Give Access — parents)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/access.integration.test.js` — weak common password (`@class1`) rejected; one PARENT login per guardian mobile, `mustChangePassword`, parent blocked from staff APIs; sibling in another class linked to the same login without changing its password; repeat grant idempotent; per-family one-time passwords; mobile owned by a teacher login skipped with reason; single grant + second grant 409; reset ends sessions for all siblings; revoke one child keeps the login, last child disables it and ends sessions; re-grant re-activates with a new password (no duplicate user); guardian mobile change unlinks + disables; teacher 403; School B cannot grant for School A; same mobile independent in another school; audited | 10 | ✅ |
| `client/src/access.test.jsx` — weak common password stopped client-side; individual mode shows printable credentials; Give access from the drawer shows the one-time password | 2 | ✅ |

Decision recorded: the demo's `@class1` style password is not accepted; the common password follows the same policy as every account (≥10 chars, letters + digits) and must be changed at first sign-in (Q-03, H-03).
## 2026-12-31 — Milestone M3.7 (Promotion & Undo Services)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/promotion.integration.test.js` — preview (students by roll, next class, same-name target section; target session must be later); promote with one retained (new enrollments, old ones PROMOTED/RETAINED, history kept, `isNewAdmission` false next year); second promotion of the same students 409; retained id outside section 400; final class → PASSED_OUT; `NO_NEXT_CLASS` without a final class; explicit target section when no same-name section; undo requires a reason; undo blocked (`UNDO_BLOCKED`) by a new-session record in a collection with `enrollmentId`; undo blocked by a later promotion until that one is undone; exact undo (back to ENROLLED with original roll numbers, new-year enrollments removed), only once; pass-out undo restores ACTIVE; audited; teacher 403; School B isolation | 10 | ✅ |
| `client/src/promotion.test.jsx` — Promote Class modal (final class shown, preview, retain checkbox, exact payload); Undo Services list, reason required, blocked reasons listed, retry | 2 | ✅ |
| **Totals** | **181 server + 71 client** | **all passed** |

Mutation check: disabling the dependent-records check → the blocking test failed ✅ (restored).
## 2026-12-31 — Milestone M3.8 (Leaving, TC & Bonafide)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/leaving.integration.test.js` — leave validation (reason, no future date, not before admission); mark left + TC `TC/2026-27/0001` with frozen snapshot (class, session, conduct, reason, student details); enrollment closed as LEFT; status filters; second leave / second valid TC 409; certificate content cannot be edited or deleted at the model level; undo left (reason required) restores ACTIVE + ENROLLED and cancels the TC with reason; TC issued later continues numbering; bonafide only for active students, `BC/2026-27/0001`, fetch + cancel once; teacher 403; School B isolation; audited | 7 | ✅ |
| `client/src/leaving.test.jsx` — Mark left from the drawer (reason required, TC defaults); TC print view from the snapshot with CANCELLED notice | 2 | ✅ |
| **Totals** | **188 server + 73 client** | **all passed** |

## 2026-12-31 — Milestone M3.9 (Recycle Bin & Report to office)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/recycle.integration.test.js` — delete requires a reason, hidden from list/detail; recycle bin Super Admin only; restore with full history; restore when the admission no. was reused → `ADMISSION_NO_CONFLICT`, then with a new number; teacher reports only own-section students (other section 404), duplicate report 409; office resolves with a note (teacher 403, twice 409); School B isolation | 6 | ✅ |
| `client/src/recycle.test.jsx` — delete from drawer (reason required, drawer closes); recycle bin restore asks for a new admission no.; teacher My class report to office | 3 | ✅ |
| **Totals** | **194 server + 76 client** | **all passed** (lint clean) |

## 2026-12-31 — Milestone M3.10 (ID cards)

| Suite | Tests | Result |
|---|---|---|
| `client/src/idcards.test.jsx` — back-side mirroring per row (odd row padded); ID cards dialog opens the print preview with class + Front + Back; student cards (class–section, session, initials, address on back, `status=ACTIVE&limit=500`); truncation warning for > 500 students; teacher cards front only | 5 | ✅ |
| **Totals** | **194 server + 81 client** | **all passed** (lint + production build clean) |

## 2026-12-31 — Milestone M3.11 (Phase 3 verification)

| Check | Tests | Result |
|---|---|---|
| `server/tests/authz-matrix.integration.test.js` — Phase 3 matrix: 22 endpoints (masters, staff, transport, students, import/export, enrollment, leave, delete, report/resolve, give access, promotions/undo, certificates, recycle bin) × 9 callers (anonymous, pending password, super admin, admin, teacher, parent, student, other school's cookies, platform token) | +22 (33 total) | ✅ |
| Code-review fixes — `leaving`: corrected TC after cancelling + two concurrent TC requests → exactly one 201 / one 409; `students`: renumbering keeps a left student's roll number and skips it; teacher asking for another session still gets the current one; `studentTransfer`: generated admission number skips one given earlier in the same file | +4 | ✅ |
| Mutation checks — removing the TC slot claim → TC test failed; reading admission numbers outside the transaction → import test failed (both restored) | — | ✅ |
| Browser E2E on demo-school (`npm run tenant:sync-indexes -w server` first): CSV import of 5 students (`DPS-2026-0001…0005`), Students toolbar incl. ID cards, ID cards print preview (front + mirrored back with real branding), delete from drawer with reason → drawer closes → Recycle Bin → Restore | — | ✅ |
| **Totals** | **220 server + 81 client** | **all passed** (lint clean) |
## 2026-12-31 — Milestone M4.1 (Fee heads & fee policies)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/unit.money.test.js` — exact annual spread (₹2,500 → 4 × ₹209 + 8 × ₹208, Σ = annual; every amount ₹1…₹5,000 adds up; odd paise amounts), percent and proration rounding | 4 | ✅ |
| `server/tests/feeSetup.integration.test.js` — heads: duplicates in any case/spacing 409, list by name, one transport head (optional, never spread/concession), edit/deactivate, audited; policies: defaults (late fee off, FULL_ANNUAL), enabled late fee needs per-day amount + cap + integer paise + grace ≤ 365, per-head overrides validated (unknown policy/head, duplicates), audit before/after; teacher 403; School B isolation | 7 | ✅ |
| **Totals** | **231 server + 81 client** | **all passed** (lint clean) |
## 2026-12-31 — Milestone M4.2 (Fee structures & transport fee update)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/feeStructures.integration.test.js` — preview: ₹2,500 spread → 4 × ₹209 + 8 × ₹208 (Σ exact), per-item spread override, compulsory totals exclude transport and concessions; validation (empty, zero/fractional amount, duplicate head, unknown/inactive head, percentage on a charge, spread transport, concession without amount); save/replace (201 then 200), list, audited with before/after totals; bulk setup (created / updated / skipped, overwrite, empty/unknown classes); delete (404 second time); transport bulk update (preview by default, only students paying the old fee, per-stoppage, stoppage defaults optional, audited, no-op and invalid amounts 400); teacher 403, School B isolation | 11 | ✅ |
| **Totals** | **242 server + 81 client** | **all passed** |
## 2026-12-31 — Milestone M4.3 (Fee generation engine)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/unit.billing.test.js` — month ranges across a year end, session indexing; late fee (grace, per-day, cap, disabled, nothing owed, before due date); `planInvoice`: exact installments, own transport fee vs structure fallback, excluded heads, new-admission concession as entry (percent rounded to the rupee, flat capped so a bill never goes negative), mid-session FULL_ANNUAL / REMAINING_MONTHS / PRORATED (16 of 31 days) / per-head override, first-month and earlier-session admissions are not mid-session | 14 | ✅ |
| `server/tests/feeGeneration.integration.test.js` — input validation (end before start, outside session, bad format, due day, unknown class); preview by default writes nothing and names classes without a structure; generation (spread installments, ₹900 transport fee, previous dues on one bill only, concession entries, due dates, sequential `INV-2026-27-000001…`, policy snapshot); left students and classes without a structure skipped; idempotent (same months → `NOTHING_TO_GENERATE`, longer range adds only the new month); listing (filters, pagination, totals, 400 for limit 500); late fee off → 0, on → capped; undo (reason, cancelled not deleted, month regenerable, blocked by payment and by hand-made write-off, previous dues move to the new first bill); mid-session policies end to end; two simultaneous generations → one 201 / one 409, never two bills for a student-month; teacher 403, School B isolation | 18 | ✅ |
| `server/tests/feePerformance.integration.test.js` — 1,000 students × 12 months: preview, generate **12,000 bills in 5.1 s** (the original app took 15 minutes), unique bill numbers, lab fee adds up to exactly ₹2,500 per student, repeat request answered in 0.3 s | 2 | ✅ |
| **Totals** | **276 server + 81 client** | **all passed** (lint clean) |
## 2026-12-31 — Milestone M4.4 (Regeneration, extra charges, write-off, bill lock, ledger)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/feeAdjustments.integration.test.js` — regeneration: preview writes nothing; Aug–Mar without Transport turns ₹3,209 into ₹2,109 (old bills cancelled and kept, earlier months unchanged, batch not undoable); months with a payment or hand-made write-off are never touched (`lockedPeriods`); previous dues stay on one live bill; unknown head / left student / class without structure / reversed range rejected; extra charges: separate `EXTRA` bill, optional fee head, validation (zero, fractional, empty, unknown head, left student, unknown student); write-off & concessions: fixed amount, percentage of balance, whole-balance write-off → status PAID with a record, limited to what is owed, reason required, allowed on a part-paid bill, reverse once (not twice, not new-admission); cancel: reason, once only, `BILL_LOCKED` 409 for a paid bill; student ledger: totals billed / paid / remaining up to a month, late fee under the current policy; teacher 403 on every route, School B gets 404 | 16 | ✅ |
| **Totals** | **292 server + 81 client** | **all passed** |
## 2026-12-31 — Milestone M4.5 (Client: Fee Setup & Fee policies)

| Suite | Tests | Result |
|---|---|---|
| `client/src/fees.test.jsx` — exact spread parity with the server (₹2,500 → 4 × ₹209 + 8 × ₹208; every amount ₹1…₹3,000 adds up); heads list with Optional / Spread /12 / New admissions badges; add head (flags in payload); remove head; new structure: live "≈ ₹209/mo" hint, monthly total excludes transport and concessions, exact PUT payload (spread, transport fallback, percentage concession); edit keeps class fixed and shows current amounts; invalid amount shows a row error and sends nothing; bulk setup payload + skipped classes message; Update Transport Fees preview → apply (two calls: dryRun true, then false); Fee policies: late fee hidden until enabled, example sentence, payload in paise; mid-session default + per-head rule; server validation message shown | 13 | ✅ |
| `client/src/App.test.jsx` — placeholder check now uses Collect Fee (Phase 5) because Fee Setup is implemented | 10 | ✅ |
| **Totals** | **292 server + 94 client** | **all passed** (lint + production build clean) |
## 2026-12-31 — Milestone M4.6 (Client: Fee Generation & student fee ledger)

| Suite | Tests | Result |
|---|---|---|
| `client/src/feeGeneration.test.jsx` — Fee Generation: preview shows bills / total / concession / already-billed / classes without a structure, Generate stays disabled until a preview, exact payloads (months, due day, classes, dryRun), success message; end before start and due day 31 refused without calling the server; earlier generations (Undone badge with reason, one-student runs not undoable), undo needs a reason, blocked undo shows the server's reasons; student ledger: totals up to a month, Locked and late-fee notes, hand-made write-off line, Cancel only on unpaid bills; add charge (payload with fee head); write off whole balance and % concession (percentBp 1250); reverse a concession and cancel a bill with reasons; regenerate without Transport shows the preview (before → after, locked months) before confirming; session months across the year end | 10 | ✅ |
| **Totals** | **292 server + 104 client** | **all passed** (lint + production build clean) |
## 2026-12-31 — Milestone M4.7 (Phase 4 verification)

| Check | Tests | Result |
|---|---|---|
| Authorization matrix — 21 fee endpoints (heads, policies, structures, bulk, transport update, generate, regenerate, undo, batches, invoices, concessions, cancel, revoke, extra charges, ledger) × 9 callers (anonymous, pending password, super admin, admin, teacher, parent, student, other school's cookies, platform token) | +21 (54 total) | ✅ |
| Mutation checks — removing the bill-lock guards → cancel-paid test failed; removing the write-off ≤ balance check → limit test failed; dropping the unique index → concurrent generation test failed (all restored from git) | — | ✅ |
| Independent code review (6 findings, all fixed with regression tests): previous dues can no longer be billed twice (second unique partial index `hasPrevDue`); regeneration refuses to cancel the bill carrying the previous dues without a replacement, names months whose unpaid bills would be cancelled, and cancels bills only if unchanged (`version`); hand-made concessions counted on the bill (`manualConcessionCount`) so undo is not falsely blocked after a reversal and needs no 144k-id lookups; extra-charge due date must be a real date, late fee never NaN; an unfinished generation shows as Incomplete and can be undone; undo re-checks inside its transaction | +5 server, +1 client assertions | ✅ |
| Browser E2E on demo-school (`npm run tenant:sync-indexes -w server` first): 4 fee heads, bulk setup for Class 1–3 (live ≈ ₹209/mo hint, ₹1,209/mo, ₹14,500/year), late fee ₹10/day grace 2 cap ₹500, generate Apr–Jun → 15 bills ₹18,135 with 15 concession entries, student Fees section: write-off of April → PAID with record, extra charge ₹350, regenerate May–Jun without Lab Fee (preview ₹2,176 → ₹1,800) | — | ✅ |
| **Totals** | **318 server + 104 client** | **all passed** (lint + production build clean) |

Note: one full server run timed out two suites because the laptop slept (test clock jumped ~10 h); both suites passed when re-run.
## 2027-01-01 — Milestone M5.1 (Payment engine: cash / UPI, FIFO, credit wallet, receipts)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/payments.integration.test.js` — `planAllocation` (oldest dues first, surplus → advance credit, credit used before cash, money conserved for many amounts, late fee of the payment date frozen on first settlement, never twice); collect: `Idempotency-Key` required, validation (zero / negative / fractional amount, bad method, future or impossible date, reference on cash, cheque without details, unknown student); ₹1,500 over ₹1,000 + ₹1,000 bills → April PAID, May PART, numbered receipt `RCP-00001` with frozen snapshot; replay returns the first result (200, `replayed`), different body with the same key → 422; overpayment becomes advance credit and the next bills use it, append-only credit ledger with running balance; cash received = paid on bills + wallet; late fee added as `LATE_FEE` line for a backdated payment, none before due + grace; three simultaneous payments never overpay a bill; double submit with one key processed once; receipts cannot be edited or deleted; payment settings (UPI ID and prefix validated, prefix used on the next receipt); teacher 403, School B isolation | 15 | ✅ |
| **Totals** | **333 server + 104 client** | **all passed** (lint clean) |
## 2027-01-01 — Milestone M5.2 (Void, cheque clearance, credit settlement)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/paymentsVoid.integration.test.js` — void needs a reason, restores bills (unlocked again), stamps the receipt VOID, keeps the payment on record, second void 409, audited; the late fee a payment froze onto a bill is removed; payments on the same bill must be voided newest first (`VOID_BLOCKED`); advance credit is taken back, but not if already used; advance credit settles new bills automatically after generation (CREDIT payment + receipt, wallet and ledger updated, dry run does not settle), voiding that settlement restores the credit, ledger keeps REVERSED entries; two simultaneous voids → one wins; cheque: recorded as PENDING_CLEARANCE with no bill change and no receipt, clearing applies it FIFO on the clearance date and issues the receipt, cleared twice / bounced after clearing 409, cleared cheque can be voided, bounce needs a reason and changes nothing, cleared after bounce 409, cheque details required, cash cannot be cleared, future clearance date 400; teacher 403, School B 404 | 9 | ✅ |
| **Totals** | **342 server + 104 client** | full run at M5.3 |
## 2027-01-01 — Milestone M5.3 (Receipt PDF, QR verification, UPI QR)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/receipts.integration.test.js` — signed receipt token (changed id / signature / secret / junk rejected); Half-A4 PDF (`/MediaBox [0 0 595.28 419.53]`, `%PDF`, file name = receipt no.) also for a voided receipt, staff only, School B 404; public verification without login returns receipt no., date, amount, mode and school name only (no student name or admission no.), `Cache-Control: no-store`; forged / foreign / junk token 404, other school's host 404; voided receipt shows `valid:false`; UPI link: "not configured" until the school sets its UPI ID, then the exact `upi://pay?pa=…&pn=…&am=1500.50&cu=INR&tn=…`, amount and student validated, teacher 403, School B 404 | 8 | ✅ |
| **Totals** | **350 server + 104 client** | full run at M5.4 |
## 2027-01-01 — Milestone M5.4 (Reports: payments, collection PDF, defaulters, items sold, detailed concessions)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/reports.integration.test.js` — payments report: all payments newest first with class / section, money split by mode (cash / UPI / cheque), advance credit used, voided and waiting cheques shown apart; filters (mode, dates, class, status, receipt number range with sort by serial), search by name / admission no. / receipt no., pagination, impossible filters 400; collection report PDF (landscape A4); defaulters: class by class, largest dues first, students who left excluded, narrows by month and class, late fee accrued today added, PDF; items sold: one-off charges grouped by item ignoring case and cancelled bills, date filter; detailed concessions: write-offs and concessions with bill, reason and approver, reversed ones only on request, filters and pagination; teacher 403 on every report, School B sees only its own | 12 | ✅ |
| **Totals** | **362 server + 104 client** | full run at M5.5 |
## 2027-01-01 — Milestone M5.5 (Client: Collect Fee, receipt page, verify page, Settings → Payments)

| Suite | Tests | Result |
|---|---|---|
| `client/src/collectFee.test.jsx` — find a student by parent name and see dues and advance credit; collect cash with an `Idempotency-Key` header (no reference sent for cash); a failed request retried unchanged keeps the same key; cheque needs a cheque number and is recorded as pending; UPI shows a Settings link when no UPI ID is set; payments list with VOIDED badge, void with a reason, clear a pending cheque; printable Half-A4 receipt with breakdown, advance credit line, VOID mark and QR; public verify page shows only receipt facts (no student name) and a clear message for a bad code; Settings → Payments saves UPI ID, payee name and prefix | 10 | ✅ |
| `client/src/App.test.jsx` — the honest-placeholder test now uses Analytics, since Collect Fee is built | 10 | ✅ |
| **Totals** | **362 server + 114 client** | client full run, lint and production build passed; full server run at M5.7 |
## 2027-01-01 — Milestone M5.6 (Client: Reports and Detailed Concessions)

| Suite | Tests | Result |
|---|---|---|
| `client/src/reports.test.jsx` — payments report with totals by mode, VOID badge and filters sent to the server (mode, receipt range, search); end date before start date is refused without calling the server and the PDF link carries the same filters; defaulters class by class with late fee, month and class filters; items sold with collected / due; Detailed Concessions with bill, reason, approver and "Include reversed" | 5 | ✅ |
| **Totals** | **362 server + 119 client** | client full run, lint and production build passed; full server run at M5.7 |
## 2027-01-01 — Milestone M5.7 (Phase 5 verification)

| Check | Result |
|---|---|
| Authz matrix `server/tests/authz-matrix.integration.test.js`: 20 Phase 5 routes × 9 callers (anonymous, password change pending, super admin, admin, teacher, parent, student, other school, platform token); found that the payments list answered 200 for an unknown student — now 404 | ✅ 20 |
| Outdated M5.1 test (advance credit is settled automatically after generation since M5.2) corrected | ✅ |
| Mutation checks (code broken on purpose): idempotent replay removed, key re-use with another body allowed, FIFO reversed, void newest-first check removed, void with used credit allowed, bill version guard removed, reports open to any role, payments / receipts open to any role → all **caught**; wallet optimistic lock removed → survived (extra protection on top of the bill guards) | 8 of 9 caught |
| Independent code review (`git diff main...phase-5/collection`): 5 findings fixed with tests — wallet guard on students created before Phase 5 (409 on overpayment / void), idempotency key released after commit (now stored inside the money transaction), Items sold counted late fees as collected, collection PDF aggregation too large, default cash ignored advance credit. Reverting the wallet fix fails the new test | ✅ |
| Browser check on demo-school: Settings → Payments saved, Collect Fee search, ₹1,400 cash (May bill + frozen late fee) → receipt RCP-00001 and printable Half-A4 page with QR | ✅ |
| **Totals** | **385 server + 120 client**, lint clean, production build passed |

## 2027-01-01 — Milestone M6.1 (Razorpay gateway link) — branch `phase-6/razorpay`

| Suite | Tests | Result |
|---|---|---|
| `server/tests/gateway.integration.test.js` — Super Admin only (admin / teacher 403); key format, live keys refused (`LIVE_MODE_BLOCKED`), keys Razorpay rejects (400); secrets stored encrypted, never returned, bound to the school and the key (other school / other key cannot decrypt); one Razorpay account per school (409); online payments switch needs a connection, disconnect turns it off and wipes secrets, reconnect works; OAuth: needs the platform client, Razorpay authorize URL, callback stores tokens for the school in the signed state and redirects back, tokens renew before expiry, forged / tampered / expired state and live tokens refused | 9 | ✅ |

## 2027-01-01 — Milestone M6.2 (Online orders, verify, settlement, parent fee APIs)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/onlinePayments.integration.test.js` — amount worked out on the server (a client amount is ignored), order notes carry school / student, repeat tap reuses the open order, another month has its own amount, advance credit reduces the amount; staff / teacher 403, another parent's child 404, online switch off 409, nothing due 409, bad month 400; verify settles oldest dues, receipt shows online payment and Razorpay id, repeat verify returns the same payment (no second payment or audit entry); wrong / missing signature, another parent, payment of another order all refused with nothing settled; payment not captured refused, authorized payment captured through Razorpay; partial capture settles what Razorpay captured; 3 simultaneous verifies create one payment and one receipt; cash received = paid on bills + wallet; staff void of an online payment 409 `USE_REFUND`; parent portal: own children with dues, progress of an online payment, fees / payments / receipt PDF of own child only, other parent 404, staff 403, anonymous 401 | 13 | ✅ |

## 2027-01-01 — Milestone M6.3 (Razorpay webhook)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/webhook.integration.test.js` — captured payment settles, repeated event id answered from the stored result (one payment, one event record); payment.captured then order.paid for the same payment pays once; signature checked first (bad / missing / other school's secret / body changed after signing / no event id all 400, nothing stored); unknown or malformed account 404 / 400; School B's account cannot settle School A's order (ignored), School A's account with School B's secret refused, payment noted for another school ignored; verify + webhook + verify + webhook at the same moment give one payment and one receipt; failed attempt noted without closing the order and a later capture still settles; unhandled events ignored, payment not captured not settled; event that failed (gateway error 502) is forgotten and the retry settles | 9 | ✅ |

## 2027-01-01 — Milestone M6.4 (Refunds, reconciliation, online payments report)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/refunds.integration.test.js` — refund: Super Admin only (admin / teacher / parent 403), reason required, cash payment 409 `NOT_ONLINE`; refund calls Razorpay once with an idempotency header, bills unpaid and unlocked again, receipt VOID, payment kept as REFUNDED, audited, second refund 409; blocked by a later payment on the same bills (409, Razorpay never called); Razorpay refusing keeps everything and the refund can be retried; refund sent but not booked (forced database error) gives `REFUND_NOT_BOOKED`, stays REVERSAL_FAILED and the reconciliation completes it; refund made in the Razorpay dashboard booked from the webhook once, partial refund only noted, unknown payment ignored; reconciliation settles a captured payment nobody reported (not before 2 minutes, only once), expires an unpaid order and leaves a fresh one, staff only; online payments report with refunds and open orders, teacher 403, payments report filters by method / REFUNDED, PDF works | 10 | ✅ |
| Regression: payments, void, receipts, reports, authz matrix (104 tests across the re-run suites) | — | ✅ |

## 2027-01-01 — Milestone M6.5 (Client: Payment Gateway, parent Fees & receipts, Pay online, refunds, online report)

| Suite | Tests | Result |
|---|---|---|
| `client/src/gateway.test.jsx` — Payment Gateway tab hidden from School Admin; test keys connect (a rejected key shows Razorpay's message and keeps what was typed, success hides every secret); online switch, webhook URL and events, "check pending payments" result; disconnect needs a confirmation and the switch is disabled when not connected; Razorpay login button and a failed-return message; parent portal: children with dues, bills, receipt link; Pay online asks the server for the order without sending an amount, opens Checkout with the server's order, confirms and offers the receipt; an unconfirmed payment is not shown as paid and says not to pay twice; closing Checkout asks the server and is honest when nothing was paid; order errors shown, no online button when the school has not enabled it; parents only; staff: Refund only for the Super Admin and only for online payments (no Void), refund needs a reason; Reports → Online payments with refunds needing attention | 15 | ✅ |
| Client full run, lint, production build | 135 tests | ✅ |

## 2027-01-01 — Milestone M6.6 (Phase 6 verification)

| Check | Result |
|---|---|
| Authz matrix: 19 Phase 6 routes × 9 callers (gateway connection and refunds Super Admin only, paying online and parent fee screens parents only, reports staff, webhook / OAuth callback public but proven) | ✅ 19 |
| Mutation checks (code broken on purpose): webhook signature check removed, other-school payment note ignored, settlement race winner not returned, checkout signature not checked, verify by another parent, uncaptured payment settled, payment of another order accepted, refund pre-check removed, refund opened to School Admin, online payment voidable, live keys accepted, secrets not bound to the school, OAuth state signature not checked, parent sees any child's fees, order amount ignoring advance credit | all 15 **caught** |
| Independent code review (`git diff main...phase-6/razorpay`): 7 findings fixed with tests — refund whose answer was lost no longer allows a second attempt and is resolved by asking Razorpay, refund events from the webhook are re-fetched from Razorpay and partial refunds add up, account id no longer exclusive (webhook belongs to the school whose secret signed it; unknown account = wrong signature), nothing done before the webhook signature is proven and token refresh is locked, a stuck webhook event is taken over after 2 minutes, captured money that cannot be booked stays on a NEEDS_ATTENTION list, parent success banner kept and the Pay button shows exactly what the server will charge | ✅ |
| Config: production needs `INTEGRATION_ENCRYPTION_KEY`, Razorpay stays in test mode unless `RAZORPAY_ALLOW_LIVE` is set | ✅ |
| Browser check on demo-school (local stand-in for the Razorpay API; Razorpay's hosted Checkout cannot accept a fake order): Settings → Payment Gateway connects, parent login shows Fees & receipts, Pay online creates a ₹1,750 order at the gateway (same amount as the button), a signed `payment.captured` webhook settles it, all bills Paid and receipt RCP-00002 appears as Online | ✅ |
| **Totals** | **451 server + 137 client**, lint clean, production build passed |

## 2027-01-02 — Milestone M7.1 (Holidays and attendance) — branch `phase-7/academics`

| Suite | Tests | Result |
|---|---|---|
| `server/tests/attendance.integration.test.js` (clock pinned to 15 Jul 2026) — holidays: office only, validation (name, order, session), whole school vs class-specific, listed for teachers, audited; roll call by the class teacher with Mark all present + absentee, correction never duplicates; teacher limited to own section (404), office all sections, School B 404; Sunday / holiday (whole school, class-specific) refused 409, future date 400; teacher edit window 7 days (403), office any day; student of another section 400, empty roll call 400; holiday over taken attendance 409, other class allowed; monthly register P / S / H / blank, totals, working days, PDF, teacher scope, month outside session 400; staff attendance office only, leave, Sunday 409, unknown staff 400 | 9 | ✅ |
| Regression: promotion / Undo Services (new enrollment-linked records are recognised automatically) | 10 | ✅ |

## 2027-01-02 — Milestone M7.2 (Grading, exams, marks, results, publish lock)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/exams.integration.test.js` — grading defaults, Super Admin only, validation (percent, duplicate bands), bands sorted; exam setup office only, validation (no subjects, pass > max, duplicate subject, end before start), duplicate name 409, School B 404; teachers see only exams of classes they teach; marks: class teacher all subjects of own section, timetable subject teacher only that subject and section, subject outside exam 400; marks over max / two decimals / negative / absent with marks / other section refused; results: totals, %, grade bands, tie → rank 1 and 1 then 3, absent counts as failed, incomplete unranked, subject failure fails above overall %, switchable; teachers see own sections' results; publish needs complete marks (details name the student and subject), locks marks for teacher and office, exam edit / delete 409, unpublish needs a reason and the office; publish and save at the same moment never change marks after publishing; removing a subject with marks or lowering the maximum below entered marks refused | 10 | ✅ |

## 2027-01-02 — Milestone M7.3 (Report cards and admit cards)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/exams.integration.test.js` (added) — print list shows fees due per student up to a month (paid student 0, unpaid > 0), section filter, teacher 403; admit cards PDF: 4 students = 2 A4 pages, excluding two = 1 page, teacher 403; report cards: draft results 409 `RESULTS_NOT_PUBLISHED`, published = one page per student, section + exclude filters, other school 404 | 3 | ✅ |

## 2027-01-02 — Milestone M7.4 (Timetable and substitutions)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/timetable.integration.test.js` — slot editing office only, validation (day, period, non-teaching staff), replace not duplicate, audited; teacher clash 409 `TEACHER_CLASH` naming the class, same teacher other period / day allowed, no-teacher periods allowed; three simultaneous saves for one teacher and period leave exactly one; teacher reads own section / own timetable only, cover duties shown, other school 404; clearing a period; cover plan: free teachers per period with counts, absent and busy teachers left out, Sunday 400, teacher 403; assigning cover takes absent teacher, class and subject from the timetable; refusals: busy, absent teacher, already covered, no timetabled teacher, non-teacher, past date; covering teacher counts as busy; remove cover; cover is removed with its period | 10 | ✅ |

## 2027-01-02 — Milestone M7.5 (Homework, conduct, parent / student APIs)

| Suite | Tests | Result |
|---|---|---|
| `server/tests/homeworkPortal.integration.test.js` — homework: class teacher any subject, subject teacher only own subject and section, office, validation (title, due before given), other school 404, listing scoped to own sections, removal by author / class teacher / office and it disappears; conduct: week is Monday–Saturday, scores 0–10 whole numbers, future week 400, other section 404, correction never duplicates, subject teachers cannot rate; portal: linked children only (parent, student = self; sibling is not "self"), staff / teacher 403, another family's child 404 on every endpoint incl. report-card PDF, attendance month + session totals, bad month 400, homework with overdue flag, conduct with average, results hidden until published then Pass / Fail, %, ranks, report-card PDF, exam date sheet shows only upcoming papers, section timetable, anonymous 401, parent fee screens unchanged (student 403) | 10 | ✅ |

## 2027-01-02 — Milestone M7.6 (Client: Attendance, Exams & Results, Timetable, Settings → Results)

| Suite | Tests | Result |
|---|---|---|
| `client/src/attendanceUi.test.jsx` — roll call (Mark all present, one absent, one save request); Sunday / holiday message and read-only when the teacher window is closed; register with Sunday cell, % and PDF link; staff attendance with leave, add / remove holiday with class choice; holiday refused when attendance exists; Settings → Results saves pass rule and bands (Super Admin only, hidden from School Admin) | 7 | ✅ |
| `client/src/examsUi.test.jsx` — create exam (subjects, max / pass, date sheet); marks entry saves only changed rows, with Absent and decimals; results with Pass / missing marks and the publish refusal naming the student; published exam locks marks, unpublish needs a reason; print: fees-due badges, untick excludes, admit / report card links carry the exclude list, report cards disabled until published; timetable: set period, clash message then success, teacher's week, cover plan with free teachers, assign and remove cover | 9 | ✅ |
| Client full run, lint, production build | 153 tests | ✅ |

## 2027-01-02 — Milestone M7.7 (Client: Teacher and Parent portals)

| Suite | Tests | Result |
|---|---|---|
| `client/src/portals.test.jsx` — teacher: opens on roll call with the portal tabs; subject teacher told only the class teacher takes attendance / rates conduct; homework form offers only allowed subjects, posts, shows and removes; conduct needs all four scores (0–10) per row, saves with remark; marks entry for the class's exams only for that class's sections; own week and cover duties; no class yet message. parent: child, fees due with link to pay, attendance by day + session %; child switcher reloads data; homework, conduct, results with Pass / Fail, rank and report-card button, exam date sheet, timetable; empty states; student sees no fees link; no linked child; server error shown | 14 | ✅ |
| `server/tests/homeworkPortal.integration.test.js` (added) — teacher overview: class-teacher section with every subject, subject teacher's section with only their subject, admin / parent 403, anonymous 401 | 1 | ✅ |
| Existing tests adjusted: Report to office now sits on the Students tab | 3 | ✅ |
| Client full run, lint, production build | 167 tests | ✅ |

## 2027-01-02 — Milestone M7.8 (Phase 7 verification)

| Check | Result |
|---|---|
| Authorization matrix (`authz-matrix.integration.test.js`, Phase 7 block): every role against 45 Phase 7 routes (anonymous 401, wrong role 403, out-of-scope teacher / other family 404) | ✅ |
| Mutation checks (25): removing each guard (holiday over attendance, edit window, teacher scope, clash guard, publish completeness, publish / marks race, enrollment-based reads, portal child link, etc.) makes a test fail. 24 caught; the survivor ("exam editable while published") is intentional — a second guard (`status: DRAFT` in the update filter) still blocks it | ✅ |
| Independent code review: no authorization bug; 4 findings fixed and tested (history read by enrollment, publish vs marks race, exam edit vs marks race, future cover dropped when a period changes) | ✅ |
| Browser check on demo-school (owner): Attendance roll call (mark all present, one absent, save) and the monthly register with correct P / A / S cells and %; Exams and Timetable pages open; Settings → Results shows the pass rule and grade bands. Demo parent: Parent Portal and Fees & receipts | ✅ |
| **Full server run** (`npm test -w server`, 36 files) | **544 tests ✅** |
| **Full client run** (`npm test -w client`, 24 files) | **167 tests ✅** |
| `npm run lint` and `npm run build -w client` | ✅ clean |
