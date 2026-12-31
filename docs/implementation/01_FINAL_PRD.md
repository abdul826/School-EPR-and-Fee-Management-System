# 01 — Final Product Requirements (Addendum to PRD v3.0)

`docs/05_SCHOOL_MANAGEMENT_PRD.md` (FR-001 … FR-042) remains the authoritative functional baseline. **Requirement count is 42** (README's "FR-046" is incorrect). This addendum lists modifications (MOD) and new requirements (FR-043+) required by the commercial SaaS decisions in `Development-Prompt.md`.

## 1. Modified requirements

| FR | Modification | Reason |
|---|---|---|
| FR-003 | Login is tenant-scoped (host). Phone uniqueness is per school. Parent logs in with guardian phone; student login optional. | H-04, ADR-002 |
| FR-005 | Shared class password = initial password only, `mustChangePassword=true` (decided Q-03), lockout after repeated failures. | H-03 |
| FR-009 | Promotion creates new `student_enrollments`; history never overwritten; undo removes the new enrollments only if no dependent records (fees/attendance) exist in the new year. | H-02 |
| FR-012 | Restore checks unique conflicts (e.g. reused admission no). | M-15 |
| FR-017 | Spread-by-12 uses exact integer split (Σ = annual). UI hint shows "≈". | C-03 |
| FR-018 | Late fee configured per school (`school_settings.feePolicies.lateFee`: enabled, per-day amount, grace days, max cap — Q-08), computed server-side; disabled by default. | M-07 |
| FR-021 | Bill lock derived from active allocations inside transactions; only void/refund unlocks. | H-06 |
| FR-022 | UPI VPA per school setting; `Idempotency-Key` mandatory; server recomputes FIFO. | C-01, C-04 |
| FR-023 | Advance credit backed by append-only credit ledger. | C-05 |
| FR-024 | Receipt QR uses signed verification token; full receipt needs auth. | H-08 |
| FR-025 | Razorpay per-school via OAuth (Technology Partner); TEST MODE ONLY; live blocked by platform flag. | C-02 |
| FR-026 | Void reverses allocations, credit, receipt status atomically; refunds separate. | H-07 |
| FR-027 | WhatsApp via Meta Cloud API per school, sandbox/test first. | M-14 |
| FR-042 | Backups per school DB, encrypted, per-tenant storage, restore namespace-checked, pre-restore snapshot. | H-05 |

## 2. New requirements

- **FR-043 Platform onboarding:** Platform admin creates a school (slug, name, contact) → system provisions `erp_t_<slug>` DB, indexes, default settings and first `SCHOOL_SUPER_ADMIN`; no code change needed.
- **FR-044 School lifecycle:** activate / suspend / archive; suspended schools receive `403` on every API, jobs and sockets refuse them.
- **FR-045 Tenant isolation:** no API, job, socket, cache key, backup or webhook may read/write another school's data; covered by automated tests.
- **FR-046 Student academic history:** per-year enrollment with class, section, roll no, status; attendance/marks/fees reference enrollment.
- **FR-047 Payment idempotency & reconciliation:** duplicate requests/webhooks never create duplicate payments/receipts; a reconciliation job resolves pending online payments.
- **FR-048 Credit ledger:** every credit addition/usage/reversal traceable.
- **FR-049 Online payment states:** pending, success, failed, refunded, partially refunded; merchant-specific reporting.
- **FR-050 Cheque lifecycle:** pending clearance → cleared / bounced (rule per Q-05).
- **FR-051 Encrypted integration credentials:** gateway/messaging secrets encrypted at rest; never returned by APIs.
- **FR-052 School branding configuration:** name, logo, tagline, leadership, highlights, colors.

## 3. Deferred

AWS deployment, live Razorpay (production partner onboarding), live WhatsApp, Google Drive sync, biometric integration, SaaS subscription billing, custom domains, `Undo Services` (scope unverified — Q-02).

## 4. Business decisions applied (2026-12-31)

| Q | Requirement impact |
|---|---|
| Q-01 | FR-002: `Register` → Apply for Admission. |
| Q-02 | FR-009: `Undo Services` removed from scope until verified in Student Management phase. |
| Q-03 | FR-005 / FR-003: forced password change on first login for all provisioned accounts. |
| Q-04 | FR-042: full replace restore = School Super Admin request + Platform Admin approval. |
| Q-05 | FR-022 / FR-050: cheques allocate only after clearance. |
| Q-06 | FR-032–034: Pass/Fail + %; **FR-053** grading policy configurable per school. |
| Q-07 | FR-017: **FR-054** new-admission concessions configurable by School Admin, recorded as concession entries. |
| Q-08 | FR-018: **FR-055** late fee enable/disable, per-day amount, grace days, max cap per school; nothing hardcoded. |
| Q-09 | **FR-056** mid-session admission fee policy per school: FULL_ANNUAL / REMAINING_MONTHS / PRORATED. |
| Q-10 | **FR-057** basic contextual Help drawer. |
| Q-11 | FR-025: Razorpay test mode only. |
| Q-12 | FR-027: WhatsApp sandbox; production supports school-owned WABA. |

**Delivery:** complete ERP for one pilot school first; multi-school onboarding capability preserved (FR-043–045).
