# 09 — Claude AI Development Handoff (v3.0 — Transcript & Screenshot Verified)

**Source Reference:** `https://youtu.be/NgqRWqiO5ls` (`0:00`–`45:32` full transcript + 27 video screenshots analyzed, 26 unique frames)  
**Primary Specs:** Read `02_SCREENSHOTS_AND_VISUAL_REFERENCES.md`, `03_COMPLETE_FEATURE_LIST.md`, `04_UI_UX_DOCUMENTATION.md`, `05_SCHOOL_MANAGEMENT_PRD.md`, `06_TECHNICAL_ARCHITECTURE.md`, `07_DATABASE_DESIGN.md`, and `08_API_DOCUMENTATION.md` before writing code.

---

## 0. CRITICAL VISUAL REFERENCE RULE — IGNORE VIDEO PRESENTER

> **MANDATORY:** Several source screenshots from the YouTube recording contain a **presenter webcam overlay** (person, face, body, microphone, room background) and a **`SMALL TOWN CODER`** corner watermark.
> - **Completely ignore** the presenter, webcam frame, room, and watermark when building the UI.
> - Never recreate any webcam overlay, presenter box, or watermark as part of the application.
> - Areas covered by the webcam in screenshots are explicitly marked `[OBSCURED]` in `02_SCREENSHOTS_AND_VISUAL_REFERENCES.md`; do not guess hidden controls—implement clean, symmetrical grid slots matching adjacent UI.
> - Demo brand/URL observed in screenshots (`School Three (Demo)`, `test.schoolmix.in`) are sample seed data only—keep the app **white-label / school-configurable**.

---

## 1. Verified Visual Design System & Shell Tokens

Match the warm, crisp, high-contrast SaaS aesthetic observed across `IMG-01`–`IMG-27`:

| Token | Verified Value | Usage |
|---|---|---|
| **App Canvas** | `#FAF9F6` | Warm alabaster cream main workspace background |
| **Card / Surface** | `#FFFFFF` | Elevated rounded cards, modals, table surfaces |
| **Sidebar Background** | `#181B20` | Dark charcoal fixed Staff Console left sidebar |
| **Primary Accent** | `#2563EB` | Royal blue active nav pill, primary CTA buttons, parent due hero card |
| **Warm Hover Tint** | `#F3F0E3` | Quick-action card / subtle cream hover highlight |
| **Success** | `#10B981` / `#DCFCE7` | `Active`, `PASS`, `Paid`, free-teacher pills |
| **Warning** | `#D97706` / `#FEF3C7` | `Left`, pending/due amber pills, `Optional` fee badge |
| **Danger** | `#E11D48` / `#FEE2E2` | `Unpaid`, `Fail`, delete trash, report-to-office icon |
| **Secondary Accents** | `#6366F1` / `#7C3AED` | Indigo/purple accents (`Daily Homework & Diary` left border, P&L charts) |
| **Currency Format** | Indian (`₹14,37,554`) | Always use `en-IN` lakh/crore grouping everywhere |
| **Top Header Help Pill** | **`? मदद`** | Bilingual Hindi help button rendered on Staff Console & Teacher Portal headers |

### Exact Visible Staff Sidebar Menu Order (Top to Bottom)
1. `Dashboard` (`IMG-03`)
2. `Students`
3. `Collect Fee`
4. `Fee Setup`
5. `Fee Generation`
6. `Reports`
7. `Detailed Concessions`
8. `Admissions`
9. `Teachers`
10. `Staff`
11. `Attendance`
12. `Subjects`
13. `Transport`
14. `Exams & Results` (`IMG-11`)
15. `Timetable`
16. `Analytics`
17. `Advanced Analytics` (Detailed Profit & Loss)
18. `WhatsApp`
19. `Audit Log`
20. `Office Logins` *(additional items such as Store, Salaries, Expenses, Recycle Bin, Messages, Backup live below the scroll fold in the demo recording)*

---

## 2. Critical Real-World Product Facts & Verified Rules

1. **PWA First (`0:49–1:28`):** Installable **React PWA** (`vite-plugin-pwa`, `display: "standalone"`).
2. **Public Website + Admissions (`IMG-01`, `IMG-02`):** Navbar links verified as `About` · **`Why us`** · **`Fees`** · `Contact` | `Apply for Admission` · **`Register`** · `Login`. Hero displays `Admissions open`, highlight chips (`Nursery – Class 12`, `English Medium`, `Co-educational`, `Sections A – G`), and Director/Principal cards.
3. **4 Primary Dashboard Views:** `SUPERADMIN`, `ADMIN` (Director/Principal via **Office Login**), `TEACHER` (light header, 7 pill tabs: `Attendance`, `Homework`, `Students`, `Conduct`, `Results`, `Timetable`, `Messages`), and unified **`PARENT / STUDENT`** portal (`Hi, <Parent Name>`, royal blue `Total amount due` hero card, `Children` card, `Good to know` office-pay info card, paginated `Fee Dues` 4 per page, `Daily Homework & Diary`, `Attendance & Conduct`, `Exam Results`, `Exam Schedule`, `Payment History`).
4. **Razorpay Toggle:** Backend order/verify/webhook routes implemented, **UI button hidden behind `ENABLE_RAZORPAY_UI=false`** (schools declined the ~2.5% gateway fee in favor of office Cash/Cheque/direct UPI + UTR).
5. **Students Toolbar & Filters (`IMG-04`):** Row 1 (`Import`, `Export CSV`, `JSON`, `Export PDF`, `Promote Class`, **`Undo Services`**, `Bulk add`); Row 2 (`Give class access`, **`Update roll numbers`**, `+ Add Student`). 3 filter rows including `All sessions`, `All Categories` (incl. **`EWS`**), `All Buses`, `All Stops`, `All Transport Modes`, **`All sub-categories`**, **`All admissions`**. Left row actions include TC doc & Undo Left circular arrow.
6. **Fee Setup & `Math.ceil` Spread (`IMG-09`, `IMG-10`):** 2-column layout (`Fee Heads` w/ 3 checkboxes left: *Optional*, *Spread across 12 months*, *Concession-only for new admissions*; `Fee Structures` right w/ `Update Transport Fees`, `Bulk setup`, `+ New Structure`). **`Spread /12` uses `Math.ceil`** (e.g., `₹2,500 / 12 → ₹209/mo`).
7. **FIFO Payment Collection & `SCHOOL_UPI_VPA` (`IMG-05`, `IMG-07`):** Exact env var name is **`SCHOOL_UPI_VPA`** (missing state text: *"Set SCHOOL_UPI_VPA in the server .env to show a scannable QR."*). Payments **spread across dues oldest-first (FIFO)**; any surplus auto-saves as **advance credit** for future months. Modal includes `UTR`, `Note`, optional backdatable `Payment Date`, `Record & Get Receipt`. Success modal shows `View Slip`, `Print Receipt`, and mobile/no-mobile status.
8. **Bill Lock Anti-Fraud Rule:** Invoices with ANY active (non-voided) payment reject edits (`409 BILL_LOCKED`) until payment is **Voided**.
9. **Half-A4 Printable Receipt (`IMG-08`, `IMG-25`):** Route `/receipt/:id`, button `Print Receipt (A4 Half-Page)`, **`148mm` max height**, `FEE RECEIPT`, `#RCP-00051` / `#RCP-00102`, FIFO `SETTLEMENT BREAKDOWN`, `Balance Due`, **QR verification code already rendered on receipt**, `AUTHORIZED SIGNATORY`.
10. **Exams Print Layouts (`IMG-11`–`IMG-13`):**
    - **Progress Report (Report Card):** `PASS` badge, `Class rank: X of Y`, **3 signature lines** (`Class Teacher`, `Principal`, `Parent / Guardian`).
    - **2-Per-Page Admit Card:** `Subject | Date | Day | Time`, exam instructions line, **2 signature lines** (`Class Teacher`, `Principal`), amber fee-due hold pills shown on selection modal.
11. **Substitution Cover (`IMG-14`):** `< Prev`, date, `Next >`, `Today`, date picker, `Teacher absent today:` dropdown, `Free teachers by period` rows with emerald teacher pills + `N free` count.
12. **4-Metric Weekly Conduct (`IMG-22`):** Teacher & Parent views display **4 `/10` metric pills**: **`Studies`**, **`Dress`**, **`Discipline`**, **`Hygiene`**.
13. **Detailed Analytics & Profit / Loss (`IMG-15`–`IMG-18`):** 3 scope modes (`From – To Range`, `Specific Month`, `Upto Month (Cumulative)`), `Export PDF Report`, **`Operating Guide (PDF)`**, 3 KPI cards, 3 progress cards, Gross/Concessions/Net strip, Month-by-Month table w/ `TOTAL SCOPE`, `Recharts` Bar (`Monthly Revenue vs Expense Progression`) + Donut (`Expenditure Breakdown`: **Teaching Salaries** vs **Non-Teaching Salaries** vs **Operational Expenses**), **6 sub-tabs**: `Profit & Loss Statement`, `Tuition & Facility, Transport`, `All Fee Heads Menu`, `Store Sales (Tie/Belt/Books)`, `Staff & Teacher Salaries`, `Operational Expenses`.
14. **High-Throughput Fee Generation:** `bulkWrite` chunks of 500 so `12,000+` monthly bills finish in seconds.
15. **Backup & Restore Safety:** Self-hosted Docker MongoDB (`rs0`), `mongodump` nightly **2:00 AM** + optional `rclone` Google Drive sync, safe `spawn` array args restore (`MERGE_MISSING` vs `REPLACE_ALL` w/ `confirmText === 'RESTORE'`). Hostinger KVM 2 VPS target (`8GB RAM | 2 vCPU | 100GB NVMe`).

---

## 3. Screenshot Reference Mapping (Pages → Verified Captures)

| Phase / Screen | Verified Image Refs (`02_SCREENSHOTS_AND_VISUAL_REFERENCES.md`) | Notes |
|---|---|---|
| Public Landing Page | `IMG-01`, `IMG-02` | Navbar (`Why us`, `Fees`, `Register`), hero, leadership cards |
| Superadmin Dashboard | `IMG-03` | 5 KPIs, sidebar top 13 items, 8 visible quick actions (9th `[OBSCURED]`) |
| Students Management | `IMG-04` *(duplicate in `IMG-06`)* | 2-row toolbar (`Update roll numbers`, `Undo Services`), 3 filter rows, `EWS`, TC/Undo Left row icons |
| Collect Fee & Payment Success | `IMG-05`, `IMG-07` | `SCHOOL_UPI_VPA` message, FIFO copy, backdate, `RCP-00102`, `View Slip` / `Print Receipt` |
| Half-A4 Fee Receipt (`/receipt/:id`) | `IMG-08`, `IMG-25` | `148mm` max height, FIFO settlement breakdown, QR verification code |
| Fee Setup & Spread-by-12 | `IMG-09`, `IMG-10` | 2-col layout, 3 Fee Head checkboxes, `Math.ceil` `/12` calculation |
| Exam Report Cards & 2-up Admit Cards | `IMG-11`, `IMG-12`, `IMG-13` | Scrolled sidebar (`Exams & Results`–`Advanced Analytics`), 3-sign report card, 2-sign admit card |
| Substitution Cover Grid | `IMG-14` | Date nav, absent teacher dropdown, emerald free-teacher pills |
| Advanced Analytics / Detailed P&L | `IMG-15`–`IMG-18` | 3 range modes, `Operating Guide (PDF)`, Recharts Bar + Donut, 6 sub-tabs |
| Teacher Portal (`/teacher`) | `IMG-19` | 7 pill tabs, `? मदद`, student cards (note: captures `Students` tab, not `Attendance` grid) |
| Parent / Student Portal (`/portal`) | `IMG-20`–`IMG-24`, `IMG-26`, `IMG-27` | Hero cards, `Good to know`, paginated dues, `Daily Homework & Diary`, 4-metric conduct, results, schedule, payment history |

---

## 4. Mandatory Stack

- **Frontend:** React.js + Vite + **JavaScript** *(confirm vs TS)* + `vite-plugin-pwa` + Tailwind CSS + `shadcn/ui` + Lucide Icons + Redux Toolkit + React Router + Axios + React Hook Form + Zod + Recharts + `qrcode.react` + `socket.io-client`
- **Backend:** Node.js + Express.js (ESM) + MongoDB (Replica Set `rs0`) + Mongoose + JWT (HttpOnly cookies + refresh rotation) + bcryptjs + Zod + Socket.IO + PDFKit + Razorpay SDK + `node-cron` + Helmet + CORS + rate-limit + Pino

---

## 5. Updated Environment Variables Contract (`.env.example`)

### `server/.env.example`
```env
NODE_ENV=development
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/school_erp?replicaSet=rs0
CORS_ORIGIN=http://localhost:5173

JWT_ACCESS_SECRET=replace_with_64_char_random_hex
JWT_REFRESH_SECRET=replace_with_64_char_random_hex
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# Fee & Payment Defaults (Transcript + Screenshot Verified)
SCHOOL_UPI_VPA=
UPI_MERCHANT_NAME=School ERP
LATE_FEE_PER_DAY=10
ENABLE_RAZORPAY_UI=false

RAZORPAY_KEY_ID=rzp_test_placeholder
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=

# WhatsApp Meta Cloud API (Tier 1: 250/day default)
WHATSAPP_MODE=sandbox
WHATSAPP_DAILY_LIMIT=250
WHATSAPP_API_VERSION=v21.0
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_WEBHOOK_VERIFY_TOKEN=
WHATSAPP_APP_SECRET=

# Email (Defaulters Email / Email All)
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=

# Backup & Google Drive Sync
BACKUP_DIR=/var/backups/school_erp
BACKUP_CRON=0 2 * * *
RCLONE_REMOTE=

UPLOAD_DIR=./uploads
MAX_UPLOAD_MB=2
LOG_LEVEL=info
```

### `client/.env.example`
```env
VITE_API_BASE_URL=http://localhost:5000/api/v1
VITE_SOCKET_URL=http://localhost:5000
VITE_ENABLE_RAZORPAY_UI=false
VITE_RAZORPAY_KEY_ID=
```

---

## 6. 8-Phase Build Roadmap for Claude AI

### Phase 1 — Foundation, Design System, PWA Shell & Infrastructure
- Set up `client/` (Vite React JS, `vite-plugin-pwa`, Tailwind tokens matching `#FAF9F6` / `#181B20` / `#2563EB` / `#F3F0E3`, `? मदद` help drawer/pill, `en-IN` currency formatter, Redux Toolkit, Axios w/ refresh interceptor) and `server/` (Express ESM, Mongoose Replica Set `rs0`, Zod env validator incl. `SCHOOL_UPI_VPA`, Pino, Helmet/CORS/rate limiters, `/api/health`).
- Dev `docker-compose.yml` launching MongoDB `--replSet rs0`.

### Phase 2 — Public Website, Auth, Office Login & Give Access
- Public landing page matching `IMG-01`/`IMG-02` (`About`, `Why us`, `Fees`, `Contact`, `Apply for Admission`, `Register`, `Login`) + `/api/v1/public/*`.
- Phone/Email login (HttpOnly JWT cookies + refresh rotation), `Office Login` (Superadmin creates Principal/Admin), `Give Access` bulk shared-password (`@class1`) & individual provisioning.

### Phase 3 — Core Masters, Student Lifecycle, Certificates & Recycle Bin
- `school_settings` (`maxClass`), `academic_years`, `classes`, `sections`, `subjects`, `buses`, `stoppages`, `teachers`, `staff_profiles`.
- `students` CRUD + **3 filter rows** (incl. `EWS`, `subCategory`, `isNewAdmission`, Bus/Stop/Mode) + JSON/CSV Import + CSV/JSON/PDF Export (Boys/Girls/Total) + Bulk Add + **`Update roll numbers`** + **`Undo Services`** + **Promotion / Retain / Pass-Out / Undo** + **Mark Left / Undo / Auto TC** + **Recycle Bin / Restore** + **Report to Office** flag + **Bonafide** + **Bulk Front/Back ID Cards**.

### Phase 4 — Smart Fee Setup, High-Speed Generation & FIFO Collection
- 2-column `Fee Setup` (`IMG-09`/`IMG-10`): 3 Fee Head checkboxes, **`Math.ceil` on `Spread /12`**, Bulk Setup, Bulk Update Transport Fees.
- Chunked `bulkWrite` Fee Generation + Undo + `LATE_FEE_PER_DAY=10` + Single-Student Regen + Extra Charges + Bill Lock (`409 BILL_LOCKED`).
- `Collect Fee` (`IMG-05`/`IMG-07`): **`SCHOOL_UPI_VPA`** dynamic QR, **FIFO oldest-first settlement**, surplus → advance credit, `UTR`/`Note`/backdate, **Half-A4 receipt (`148mm max height` + QR verification code, `IMG-08`/`IMG-25`)**, Razorpay routes gated by `ENABLE_RAZORPAY_UI`.

### Phase 5 — Reports, WhatsApp Cloud API, Store, Salaries & Expenses
- `payments` **Void** + `Reports` suite (Receipt range `100–200`, Date/Serial sort, PDF exports, Defaulters + WhatsApp Blast [Tier 1 250/day guard] + Email/Email All).
- Meta WhatsApp Cloud API async receipt dispatch + sandbox fallback + webhook.
- **Store & Sales**, **Salaries (Teaching vs Non-Teaching split + Bulk Pay)**, **General Expenses**.

### Phase 6 — Attendance, Holidays, Exams, Ranks, Admit Cards, Timetable, Homework & Conduct
- Holidays (whole school / class-specific + Sunday Weekly Off), fast **Student & Staff Attendance** + `Mark All Present` + **Attendance Register PDF (`P/A`)**.
- Exams (`finalWeightagePct`, Publish/Unpublish Lock, auto rankings), **Bulk Progress Reports (3 signatures, `IMG-11`)**, **Merged PDF**, **2-Per-Page Admit Cards (2 signatures, due-month cutoff, `IMG-12`/`IMG-13`)**.
- Clash-free **Class Timetable**, Teacher Timetable, **Substitution Cover grid (`IMG-14`)**, Exam Schedule, **`Daily Homework & Diary`**, **4-metric `/10` Conduct (`Studies`, `Dress`, `Discipline`, `Hygiene`, `IMG-22`)**, PTM Quick View.

### Phase 7 — Analytics, Detailed P&L, Audit Log, Real-Time Chat & Backup UI
- **5-Tab Analytics** + PDF export.
- **Detailed Analytics & Profit / Loss (`IMG-15`–`IMG-18`)**: 3 range modes (`range | month | cumulative`), `Operating Guide (PDF)`, Recharts Bar + Teaching/Non-Teaching/Operational Donut, **6 sub-tabs**.
- **Audit Log**, **Socket.IO Staff Chat** + **School Announcement** (`403` for Parents/Students), **Backup & Restore UI** (`mongodump`, 2 AM cron, `rclone` GDrive sync, safe `spawn` restore).

### Phase 8 — Verification, Security Audit & Hostinger KVM 2 VPS Deployment
- Integration tests covering: Promotion + Undo, Bulk Fee Gen + Undo, `Math.ceil` Spread/12, Bill Lock `409`, FIFO Advance Credit, Void Payment reversal, Timetable clash `409`, Exam publish lock, Razorpay webhook idempotency, Chat RBAC `403`, Backup restore smoke test.
- Production `Dockerfile`, `docker-compose.prod.yml`, Nginx (TLS + WS upgrade + `100M` restore upload), Certbot SSL, `backup_mongo_rclone.sh`.

---

## 7. Remaining Open Questions Before Starting Phase 1
1. **`Register` button flow (`IMG-02`):** Self-registration for parents/public applicants or alias to `Apply for Admission`?
2. **`? मदद` Help Pill content:** Static contextual Hindi/English guide modal per page or link to PDF guide?
3. **`Undo Services` exact scope (`IMG-04`):** Reverts last bulk transport/optional-service assignment, or also fee head removals?
4. **Obscured UI slots (`IMG-03`, `IMG-15`):** Confirm intended 9th Dashboard Quick Action tile & `Net Billed` right edge (hidden behind presenter webcam).
5. **Multi-School Deployment:** Single DB per school (recommended for 8–10 small schools on Hostinger VPS) OR shared multi-tenant DB with `schoolId`?
6. **Code Language:** Confirm **JavaScript** (per brief) vs **TypeScript** (per repo metadata).
7. **Final/Annual Exam Grade Scale:** Pass/Fail only (like `FA 1`) or letter-grade bands (A+/A/B/C/D/E/F) for consolidated annual report cards?
8. **Biometric Integration:** Needed in MVP or future plugin?
9. **Email Provider & Cheque Clearance:** Which SMTP provider for Defaulters Email All? Should cheques sit as `PENDING_CLEARANCE` or immediate `VERIFIED`?
