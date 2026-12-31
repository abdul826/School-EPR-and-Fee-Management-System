# 04 — API Specification (Corrected)

Base `/api/v1`. Envelope: `{ success: true, data, meta? }` / `{ success: false, error: { code, message, details?, requestId } }`.
Original endpoint catalogue in `docs/08_API_DOCUMENTATION.md` remains the functional reference; this document records **changes** and the **multi-tenant contract**. Status column: Planned / Implemented (milestone).

## 1. Cross-cutting contract

| Concern | Rule |
|---|---|
| Tenant | Resolved from host `{slug}.<base>` (dev header `X-Tenant-Slug` only if `ALLOW_TENANT_HEADER=true`). Never from body/query. |
| Auth | Cookies `erp_at` (access, 15m), `erp_rt` (refresh, path `/api/v1/auth`), HttpOnly, SameSite=Lax, Secure in prod. |
| CSRF | Cookie `erp_csrf` (readable) + header `X-CSRF-Token` must match on POST/PUT/PATCH/DELETE for cookie-authenticated requests. |
| Idempotency | `Idempotency-Key` header **required** on payment-creating endpoints (`/payments/collect`, `/payments/online/orders`, `/payments/:id/void`, `/payments/:id/refund`). Replays return the stored response; key reuse with a different body → `409 IDEMPOTENCY_KEY_REUSED`. |
| Money | All amounts in paise (`amountPaise`) in API; server recomputes payable amounts. |
| Errors | `400 VALIDATION_ERROR`, `401 UNAUTHENTICATED`, `403 FORBIDDEN / TENANT_MISMATCH / TENANT_SUSPENDED`, `404 NOT_FOUND / TENANT_NOT_FOUND`, `409 BILL_LOCKED / CONFLICT / TIMETABLE_CLASH / EXAM_PUBLISHED`, `429 RATE_LIMITED`. |

## 2. Endpoint groups

| Group | Endpoints | Phase | Status |
|---|---|---|---|
| Health | `GET /health` (liveness), `GET /health/ready` (Mongo + Redis) | 1 | Implemented (M1.2) |
| Tenant context | `GET /tenant/context` → public branding of the resolved school (no secrets) | 1 | Implemented (M1.3) |
| Platform (host `platform.<base>` only; 404 elsewhere) | `GET /platform/auth/csrf`, `POST /platform/auth/login` ({email,password}), `POST /platform/auth/refresh`, `POST /platform/auth/logout`, `GET /platform/auth/me`, `POST /platform/auth/change-password`, `GET /platform/schools` (?status,q,page,limit), `POST /platform/schools` (onboard; `admin.password` optional → one-time `temporaryPassword` in response), `PATCH /platform/schools/:id/status` ({status: ACTIVE/SUSPENDED/ARCHIVED, reason}), `GET /platform/audit-logs` (?tenantId) | 2 | Implemented (M2.2) |
| Public site (anonymous, no CSRF) | `GET /public/school-info` (branding + publicSite content), `POST /public/admissions` (5/hour per IP per school, honeypot field `website`, `409 ADMISSIONS_CLOSED` unless `branding.admissionsOpen`; returns `APP-YYYY-NNNNN`) | 2 | Implemented (M2.4) |
| Admissions queue (SCH_SUPER, SCH_ADMIN) | `GET /admissions` (?status,q,page,limit; `meta.byStatus`), `GET /admissions/:id`, `PATCH /admissions/:id` ({status, note}; NEW→CONTACTED/APPROVED/REJECTED, CONTACTED→APPROVED/REJECTED, REJECTED→CONTACTED; note required for REJECTED; optimistic check → 409). Convert-to-student: Phase 3 | 2 | Implemented (M2.4) |
| Settings | `GET /settings/branding` (SCH_SUPER, SCH_ADMIN), `PUT /settings/branding` (SCH_SUPER; branding + publicSite; audited with changed fields) | 2 | Implemented (M2.4) |
| Auth | `GET /auth/csrf`, `POST /auth/login` (email or phone, tenant-scoped), `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password` | 2 | Implemented (M2.1) |
| Office Logins (SCHOOL_SUPER_ADMIN) | `GET /office-logins`, `POST /office-logins` ({fullName, email, phone?, password?} → SCHOOL_ADMIN, `mustChangePassword=true`, one-time `temporaryPassword` if password omitted), `PATCH /office-logins/:id` ({isActive}), `POST /office-logins/:id/reset-password` ({password?}). Only SCHOOL_ADMIN targets; never self or another SCHOOL_SUPER_ADMIN. Deactivate/reset = recommended additions | 2 | Implemented (M2.3) |
| Give Access (SCH_SUPER, SCH_ADMIN) | `POST /access/students/bulk` ({classId, sectionId, mode SHARED (common password) / INDIVIDUAL (one-time password per family), password?}), `POST /access/students/:id`, `DELETE /access/students/:id`, `POST /access/students/:id/reset-password`; one PARENT login per guardian mobile with all siblings (Q-14); `mustChangePassword=true`; staff-mobile clash skipped. Teachers: `POST/DELETE /staff/:id/access` | 3 | Implemented (M3.2, M3.6) |
| Academic masters (SCH_SUPER, SCH_ADMIN) | `GET/POST /academic-years` ({startYear, makeCurrent?}; dates from `sessionStartMonth`; first one becomes current; overlaps 409), `POST /academic-years/:id/make-current`, `GET /classes` (?includeInactive; sections embedded), `POST /classes` ({classes:[{name}], sectionNames:[]} bulk, appended in order), `PATCH /classes/:id` ({name?, isActive?}; final class cannot be deactivated), `PUT /classes/order` ({classIds} = every class once), `POST /classes/:id/sections`, `PATCH /sections/:id`, `GET/POST /subjects`, `PATCH /subjects/:id` ({name?, code? ('' clears), isActive?}), `GET /settings/academic`, `PUT /settings/academic` (SCH_SUPER; {sessionStartMonth, finalClassId}) | 3 | Implemented (M3.1) |
| Staff & transport (SCH_SUPER, SCH_ADMIN) | `GET/POST /staff`, `GET/PATCH /staff/:id`; `GET/POST /transport/{buses,stoppages,modes}`, `PATCH /transport/{buses,stoppages,modes}/:id` | 3 | Implemented (M3.2, M3.3) |
| Students & enrollments | `GET /students` (filters, `meta.summary`; TEACHER = own sections, current session only), `POST /students`, `GET/PATCH /students/:id` (detail includes `history`), `PATCH /students/:id/enrollment`, `POST /students/roll-numbers` (closed enrollments keep their numbers), `GET /students/export` (csv/json/pdf), `POST /students/import` (dryRun default true, all-or-nothing), `POST /students/bulk`, `POST /admissions/:id/convert` | 3 | Implemented (M3.4, M3.5) |
| Promotion & Undo Services (SCH_SUPER, SCH_ADMIN) | `GET /promotions/preview`, `POST /promotions`, `GET /promotions`, `POST /promotions/:id/undo` ({reason}; `409 UNDO_BLOCKED` with reasons) | 3 | Implemented (M3.7) |
| Leaving & certificates (SCH_SUPER, SCH_ADMIN) | `POST /students/:id/leave`, `/undo-leave`, `/tc` (one valid TC at a time; cancel frees the slot), `/bonafide`, `GET /students/:id/certificates`, `GET /certificates/:id`, `POST /certificates/:id/cancel` | 3 | Implemented (M3.8) |
| Recycle bin & report to office | `DELETE /students/:id` ({reason}; SCH_SUPER/ADMIN), `GET /recycle-bin/students`, `POST /recycle-bin/students/:id/restore` ({admissionNo?}; SCH_SUPER only; `409 ADMISSION_NO_CONFLICT`), `POST /students/:id/report` (TEACHER own section, staff), `POST /students/:id/report/resolve` (SCH_SUPER/ADMIN) | 3 | Implemented (M3.9) |
| ID cards | Client print view `/print/id-cards` built from `GET /students` (≤500) / `GET /staff`; the original `POST /id-cards/preview-pdf` is not needed | 3 | Implemented (M3.10) |
| Fees | as in 08 §5 + `GET /fees/structures/:id/preview` (exact installment split) | 4 | Planned |
| Payments (manual) | `POST /payments/collect` (Idempotency-Key), `POST /payments/:id/void`, `POST /payments/:id/cheque/clear`, `POST /payments/:id/cheque/bounce`, `GET /students/:id/credit-ledger` | 5 | Planned |
| Receipts | `GET /receipts/:id` (auth), `GET /receipts/:id/pdf` (auth), `GET /public/receipts/verify/:token` (minimal non-PII verification) | 5 | Planned |
| Razorpay (test mode) | `GET /integrations/razorpay/connect` (OAuth start, SCH_SUPER), `GET /integrations/razorpay/callback`, `DELETE /integrations/razorpay`, `POST /payments/online/orders` (PARENT), `POST /payments/online/verify`, `POST /webhooks/razorpay` (raw body; tenant from verified `account_id`), `POST /payments/:id/refund` | 6 | Planned |
| Remaining modules | as in 08 §4, §6–§9 with role names per `05_ROLES_AND_PERMISSIONS.md` | 7–9 | Planned |

## 3. Removed / changed from original

- `GET /payments/upi-qr/:studentId` now uses tenant `school_settings.upiVpa` (not `.env`).
- `/receipt/:id` public page → requires auth; QR encodes `/public/receipts/verify/:token`.
- `/backup/restore` → enqueues a job; `REPLACE_ALL` creates a restore request that requires Platform Admin approval (Q-04, ADR-021).
- `ENABLE_RAZORPAY_UI` env → tenant setting `paymentsOnline.enabled` (only togglable when a test/live gateway link is ACTIVE).
