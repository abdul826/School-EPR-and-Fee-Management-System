# 06 — Technical Architecture (MERN Stack + PWA — Transcript-Updated)

**Source Reference:** `https://youtu.be/NgqRWqiO5ls` (`0:00` – `45:32`)  
**Target Build Stack (Requested):** React.js + Vite + **JavaScript** + **PWA** (`vite-plugin-pwa`) + Tailwind CSS + `shadcn/ui` + Redux Toolkit + React Router + Axios + React Hook Form + Zod | Node.js + Express.js + MongoDB (Replica Set) + Mongoose + Socket.IO + PDFKit + Razorpay SDK  
**Original Deployment Verified in Transcript (`36:11–39:38`):** **Hostinger KVM 2 VPS** (2 years ₹22,500; 8GB RAM, 2 CPU cores, 100GB storage, 8TB bandwidth) running **Docker** + self-hosted MongoDB + `mongodump` nightly 2 AM backups + Google Drive sync. *(Video metadata also lists AWS EC2, Nginx, PM2, Docker, Certbot SSL — Nginx/PM2/Certbot apply identically on Hostinger VPS or AWS EC2.)*

---

## 1. Key Transcript-Driven Architectural Updates

1. **PWA Desktop & Mobile Shell (`0:49–1:28`):** Add `vite-plugin-pwa` with Web App Manifest (`standalone`, icons `192/512`, `registerType: 'autoUpdate'`), offline shell fallback (never cache private API responses containing PII/fees in Service Worker!).
2. **Environment-Driven Razorpay Toggle (`43:15–43:35`):** Keep full Razorpay backend endpoints (`/payments/razorpay/*` + raw webhook) implemented, controlled by `ENABLE_RAZORPAY_UI=false` on frontend/settings so schools declining ~2.5% gateway fees use Call/UPI + UTR entry seamlessly.
3. **Environment-Driven Fee Parameters (`10:25`, `13:50`):**
   - `SCHOOL_UPI_VPA` / `UPI_MERCHANT_NAME` (verified exact env name in `IMG-06` modal alert; or `school_settings.upiVpa`) drives dynamic UPI QR generation.
   - `LATE_FEE_PER_DAY=10` drives automated overdue penalty calculation.
4. **High-Throughput Fee Generation (`14:45–15:22`):** Avoid row-by-row `await Model.create()` loops. Use in-memory lookup maps + `FeeInvoice.bulkWrite(..., { ordered: false })` in chunks of `500` so **12,000+ monthly invoices** (1,000 students × 12 months) generate in **under 5–10 seconds**. Store a `generationBatchId` on created invoices to support instant **`Undo Last Generation`**.
5. **Fast Attendance Persistence & Rate-Limit Safety (`41:53–42:22`):** Use a dedicated higher-limit rate limiter (`attendanceWriteLimiter`, e.g., 180 req/min per staff user) + idempotent `bulkWrite` upsert keyed by `(studentId, date)` so rapid teacher clicking never triggers `429` or race conditions.
6. **Print & PDF Architecture (`10:55`, `23:55`, `24:45`, `35:05`, `42:25`):**
   - **Server-side `PDFKit` streams** for official receipts (**Half-A4** layout), TC, Bonafide, Student/Class lists, Collection Reports, Defaulters, Detailed P&L, Analytics, Attendance Register (`P/A` grid), and Merged Report Cards.
   - **Dedicated Print Layouts (`@media print`)** option for 2-per-page Admit Cards & Front/Back ID Cards (or `PDFKit` exact grid coordinates).
7. **In-App Backup & Restore Engine (`36:11–38:10`):**
   - Scheduled `node-cron` (`0 2 * * *` server local time / IST) executes `mongodump --archive=... --gzip` into protected `/var/backups/school_erp` and triggers `rclone copy` to Google Drive remote when configured.
   - Superadmin Restore endpoint validates: (a) archive integrity, (b) matching database name, (c) explicit typed `"RESTORE"` confirmation, and supports mode `'MERGE_MISSING'` (*"Bring back deleted data"*) vs `'REPLACE_ALL'` (*"Replace everything"*). Restrict strictly to `SUPERADMIN`, execute via `spawn` with array args (**never** string-interpolated shell commands — prevents command injection!), and log to `audit_logs`.
8. **Multi-School Scale Readiness (`39:30`):** Because Prashant plans 8–10 small schools (1,000–1,200 students each) on one KVM 2 VPS, deploy either **one Docker compose stack / separate Mongo DB per school** (strongest isolation, matches DB-name backup rule!) OR add `schoolId` tenancy scoping if moving to single-DB SaaS.

---

## 2. Updated Module Structure (Frontend & Backend)

### Frontend (`client/src/features/`)
Add these transcript-confirmed feature folders to our earlier architecture:
- `publicSite/` — Public landing page, About, Contact, `ApplyForAdmissionPage.jsx`
- `admissions/` — Admin **Admissions** queue (`AdmissionsPage.jsx`)
- `students/` — + `PromotionModal.jsx`, `GiveAccessModal.jsx`, `TransferCertificateModal.jsx`, `BonafideModal.jsx`, `IdCardPrintModal.jsx`, `PtmQuickViewModal.jsx`, `ReportToOfficeModal.jsx`
- `fees/` — `FeeSetupPage.jsx` (bulk setup, divide-by-12, new-admission concession, bulk transport update), `FeeGenerationPage.jsx` (single/multi-month/single-student regen + undo), `CollectFeePage.jsx` (Write Off, Cash/UPI QR, UTR, backdate, extra charges), `ReportsPage.jsx` (Payments/Void, Items Sold, Defaulters w/ WhatsApp/Email blast, Detailed Concessions)
- `transport/` — `TransportMasterPage.jsx` (Buses, Stoppages, Modes)
- `timetable/` — `ClassTimetablePage.jsx` (clash prevention), `TeacherTimetablePage.jsx`, `SubstitutionCoverPage.jsx`, `ExamTimetablePage.jsx`
- `homework/` — `HomeworkPage.jsx`
- `conduct/` — `ConductRatingModal.jsx`
- `exams/` — + `AdmitCardPrintModal.jsx` (2-per-page, due-month cutoff), `BulkReportCardModal.jsx` (fee-due checkbox)
- `analytics/` — `AnalyticsPage.jsx` (5 tabs + PDF), `ProfitLossPage.jsx` (Operating Guide + From/To + PDF)
- `store/` — `StoreSalesPage.jsx` (Items CRUD, POS student bill, Sales PDF)
- `payroll/` — `SalariesPage.jsx` (Bulk Pay), `ExpensesPage.jsx` (General Expenses)
- `office/` — `OfficeLoginPage.jsx` (create Admin/Principal), `AuditLogsPage.jsx`, `RecycleBinPage.jsx`, `BackupRestorePage.jsx`
- `chat/` — Real-time `Socket.IO` staff DMs + **`School Announcement`** channel w/ unread badge

### Backend (`server/src/modules/`)
Match 1-to-1 with frontend modules above, plus:
- `public/` — unauthenticated school site info + admission submit (rate-limited)
- `admissions/`, `promotions/`, `certificates/` (TC, Bonafide, ID Card), `recycleBin/`, `transport/`, `timetable/`, `substitution/`, `homework/`, `conduct/`, `store/`, `salaries/`, `expenses/`, `analytics/` (5 tabs + P&L), `backup/` (download + 2-mode safe restore)

---

## 3. Hosting & Deployment Architecture

### Hostinger KVM 2 VPS (Verified Transcript Baseline) + AWS EC2 Equivalent
- **Specs Verified:** `8GB RAM | 2 vCPU | 100GB NVMe | 8TB Bandwidth` (`~₹22,500 / 2 yrs` at demo time).
- **Recommended Isolation:** Docker Compose with:
  - `nginx` reverse proxy (TLS via **Certbot SSL**, SPA fallback, `/api/` proxy, `/socket.io/` WS upgrade, `client_max_body_size 100M` for backup uploads)
  - `api` Node.js Express container (or PM2 on host) running single-threaded cron guard (or dedicated worker flag)
  - `mongo` self-hosted container with `--replSet rs0`, persistent named volume, **port `27017` bound strictly to internal Docker network** (never publicly exposed!)
- **Automated Backup Script (`server/scripts/backup_mongo_rclone.sh`):**
  ```bash
  #!/usr/bin/env bash
  set -euo pipefail
  BACKUP_DIR="/var/backups/school_erp"
  TS=$(date +"%Y-%m-%d_%H-%M-%S")
  ARCHIVE="school_erp_${TS}.archive.gz"
  mkdir -p "${BACKUP_DIR}"
  mongodump --uri="${MONGO_URI}" --archive="${BACKUP_DIR}/${ARCHIVE}" --gzip
  if command -v rclone >/dev/null 2>&1 && [[ -n "${RCLONE_REMOTE:-}" ]]; then
    rclone copy "${BACKUP_DIR}/${ARCHIVE}" "${RCLONE_REMOTE}"
    rclone delete "${RCLONE_REMOTE}" --min-age 30d
  fi
  find "${BACKUP_DIR}" -name "school_erp_*.archive.gz" -mtime +7 -delete
  ```
- **Nightly Cron:** `0 2 * * *` (2:00 AM IST matches transcript `37:28`).

---

## 4. Security & Anti-Fraud Controls

1. **Bill Lock Enforcement (Server-Side):** `fee_invoices` update/regen endpoints reject any invoice where `paidAmount > 0` or an active non-voided payment exists (`409 BILL_LOCKED`).
2. **Command-Injection-Free Backup Restore:** Use `child_process.spawn('mongorestore', [...args])` with validated whitelist paths and strictly authenticated `SUPERADMIN` guard.
3. **Shared Class Password Mitigation (`[RECOMMENDED]`):** Support transcript's `Give Access` shared password for school practicality, while flagging `mustChangePassword` option & enforcing rate limits on login.
4. **WhatsApp Tier 1 Guard (`11:27`):** Track daily outbound message counter against configured quota (`WHATSAPP_DAILY_LIMIT=250`) to prevent accidental Meta API blocking/bans.
5. **Public Admission Spam Guard:** Apply rate limiter + Zod sanitization + honeypot field on `POST /api/v1/public/admissions`.
