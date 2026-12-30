# 05 — Product Requirements Document (PRD)

**Product Name:** School ERP & Fee Management System (`Small Town Coder` reference implementation)  
**Document Version:** 3.0 (Updated From Full `0:00–45:32` Transcript + 27 Analyzed Screenshots)  
**Source Video:** `https://youtu.be/NgqRWqiO5ls`  
**Status Legend:** `[CONFIRMED-SCREENSHOT]` | `[CONFIRMED-TRANSCRIPT]` | `[CONFIRMED-META]` | `[ASSUMPTION]` | `[RECOMMENDED]`

---

## 1. Product Overview

- **Product Description:** A production-ready, **PWA-enabled** (desktop & mobile installable) full-stack School ERP & Fee Management System deployed in **2 live schools** and engineered for small-to-medium schools (up to ~1,000–1,200 students per school). It combines a public admission website with 4 authenticated portals covering Students, Admissions, Promotion, Certificates/ID Cards, Fees & Advance Credit, UPI QR/Cash/Cheque Collection, WhatsApp Cloud API, Attendance & Register PDFs, Holidays, Exams/Ranks/Report Cards/Admit Cards, Timetable & Substitution Cover, Homework, Conduct, Store & Sales, Staff Salaries & Operational Expenses, Profit & Loss Analytics, Audit Logs, Real-Time Staff Chat, Recycle Bin, and Automated Backup/Restore.
- **Problem Statement:** Small/mid-size Indian schools struggle with manual fee registers, delayed defaulter follow-ups, billing mistakes on thousands of students, missing thermal printers, teacher timetable clashes/absences, certificate paperwork (TC, Bonafide, Admit Cards), and risk of database loss on cheap shared plans.
- **Business Objectives:**
  1. Generate 12,000+ monthly invoices across thousands of students in seconds.
  2. Prevent financial tampering via Bill Lock, Void audit trails, and Advance Credit auto-settlement.
  3. Reduce payment gateway fee loss (allow schools to disable Razorpay UI and collect UPI/Cash + UTR).
  4. Automate fee receipts & defaulter follow-ups through Meta WhatsApp Cloud API (Tier 1: 250 msgs/day).
  5. Deliver printable PDF outputs for every operational report on standard A4 printers (including Half-A4 fee receipts & 2-per-page Admit Cards).
  6. Protect school data with nightly 2:00 AM `mongodump` backups, Google Drive off-site sync, and in-app 2-mode restore.

---

## 2. Project Scope

### In-Scope (Confirmed From Transcript + Metadata)
- React **PWA** (installable Desktop & Mobile web app) `[CONFIRMED-TRANSCRIPT]`
- Public landing website + **"Apply for Admission"** form → Admin Admissions queue `[CONFIRMED-TRANSCRIPT]`
- **4 Primary Dashboards** (Superadmin, Admin/Principal, Teacher, Unified Parent/Student) + Email/Phone login + **Office Login** + **Give Access** bulk class password login `[CONFIRMED-TRANSCRIPT]`
- Full Student Lifecycle: Directory, filters, JSON/CSV import, CSV/JSON/PDF export, Bulk Add, Promotion (+ Max Class Pass-Out, Retain, Undo), Transport fields, Mark as Left + TC (+ dues wipe & Undo), Recycle Bin + Restore, Bonafide, Bulk ID Cards (Front/Back), **Report to Office** `[CONFIRMED-TRANSCRIPT]`
- Smart Fees: Custom heads, Bulk Setup, Divide-by-12, New-Admission-Only Concession, Bulk Transport Update, Single/Multi-Month/Single-Student Generation + Undo, `.env` ₹10/day Late Fee, Extra Charges, Write Off Dues (→ Concession), Advance Credit wallet, Bill Lock anti-fraud rule `[CONFIRMED-TRANSCRIPT]`
- Payments & Receipts: Cash, Cheque (filter), UPI QR (`.env` UPI ID) + UTR, Backdated entry, Half-A4 Printable Receipt, **Razorpay** (backend implemented, UI gated behind env flag due to ~2.5% fee) `[CONFIRMED-TRANSCRIPT]` / `[CONFIRMED-META]`
- Messaging: Meta WhatsApp Cloud API (auto receipts + bulk defaulter reminders), Defaulter Email / Email All `[CONFIRMED-TRANSCRIPT]`
- Reports & Finance: Payments (+ Void), Receipt-range Collection PDF, Items Sold, Defaulters PDF, Detailed Concession, 5-tab Analytics + PDF, **Detailed P&L Analysis** (w/ Operating Guide & PDF), **Store & Sales**, **Salaries (Bulk Pay)**, **General Expenses** `[CONFIRMED-TRANSCRIPT]`
- Operations: Teachers (+ Give Access), Staff directory, Student/Staff Attendance (fast rate-limited toggle + Mark All Present + Register PDF), Class/School Holidays + Sunday Weekly Off, Subjects Master, Transport Master `[CONFIRMED-TRANSCRIPT]`
- Academics: Exams (w/ Final Weightage), Publish/Unpublish Lock, Auto 1st/2nd/3rd Rank (section/class), Bulk Report Cards (fee-due hold checkbox), 2-per-page Admit Cards (due-month cutoff), Clash-free Class Timetable, Teacher Timetable, **Substitution Cover**, Exam Timetable, **Homework**, **Conduct** + Principal PTM Quick View `[CONFIRMED-TRANSCRIPT]`
- Real-time **Staff Chat (`Socket.IO`)** + **School Announcement** unread badge `[CONFIRMED-TRANSCRIPT]`
- **Audit Log**, **Recycle Bin**, **Backup & Restore UI** (download, Google Drive sync, 2 AM nightly, 2-mode restore), Docker MongoDB on **Hostinger KVM 2 VPS** (AWS EC2 alternative in metadata) `[CONFIRMED-TRANSCRIPT]` / `[CONFIRMED-META]`

### Out-of-Scope (Unless Explicitly Requested Later)
- Biometric hardware SDK (mentioned as custom integration for 1 school only — keep optional webhook stub `[FEAT-B02]`)
- Native App Store / Play Store builds (PWA covers mobile/desktop install)
- GPS live bus tracking, Hostel, Library barcode, Tally/GST statutory filing

---

## 3. User Roles & Permissions Matrix (Updated to Match Transcript)

| Module / Capability | SUPERADMIN | ADMIN (Director / Principal) | TEACHER | PARENT / STUDENT (Unified) |
|---|---|---|---|---|
| Public Website / Apply Admission | Public | Public | Public | Public |
| Office Login (Create Admins) | CRUD | — | — | — |
| Give Access (Bulk/Single Logins) | Students & Teachers | Students & Teachers | — | — |
| Students Directory / Edit / Export | CRUD + Import/Export | CRUD + PTM Quick View | R (Assigned) + **Report to Office** | — |
| Promotion / Retain / Undo | Full | Optional* | — | — |
| Mark Left + TC / Bonafide / ID Cards | Full | TC / PTM* | — *(Report to Office only)* | — |
| Recycle Bin & Restore | Full | — *(Superadmin)* | — | — |
| Public Admissions Queue | CRUD | CRUD | — | — |
| Fee Setup / Generation / Bulk Update | Full | Full | — | — |
| Collect Fee / Write-Off / Extra Charges | Full | Full | — | View Dues *(Razorpay if enabled)* |
| Void Payment / Collection Reports / Defaulters | Full | Full | — | Reprint Own Receipts PDF |
| Attendance & Holidays & Register PDF | Full | Full | Assigned Class Fast Toggle + Holiday + Register PDF | View Own Attendance |
| Exams, Results, Ranks, Bulk Cards, Admit Cards | Full | Full | Edit Marks *(only when Unpublished)* | View/PDF Own Merged Report Card |
| Timetables & Substitution Cover | Full | Full | View My Timetable | View Class & Exam Timetable |
| Homework | View/Manage | View/Manage | Create / Manage | View Own Homework |
| Conduct (Studies, Dress, Hygiene) | Full | View (PTM) | Rate Students | View Own Conduct |
| Analytics (5 Tabs) & Detailed P&L | Full | Full | — | — |
| Store & Sales / Salaries / Expenses | Full | Full | — | — |
| Real-Time Chat + School Announcements | Full | Full | Full | **DENIED (`403`)** |
| Audit Log & Backup / Restore | Full | — *(Superadmin)* | — | — |

*\*Optional policy note: exact Admin vs Superadmin boundaries on Promotion, Bonafide, and ID Cards should be confirmed via screenshots.*

---

## 4. Functional Requirements

### A. Platform, Public Site & Authentication
- **FR-001 (PWA Installability)** `[CONFIRMED-TRANSCRIPT]`: App must serve valid Web App Manifest & Service Worker enabling standalone install on Desktop & Mobile browsers.
- **FR-002 (Public Website & Admission Form)** `[CONFIRMED-SCREENSHOT]` `[CONFIRMED-TRANSCRIPT]`: Logged-out root serves school landing site (`About`, **`Why us`**, **`Fees`**, `Contact`, **`Apply for Admission`**, **`Register`**, **`Login`**) with Director/Principal leadership cards and school highlight badges (`Nursery – Class 12`, `English Medium`, `Co-educational`, `Sections A – G`). Submitting admission form persists record into Admin `admissions` queue. (`IMG-01`, `IMG-02`)
- **FR-003 (Multi-Role Auth — Email & Phone)** `[CONFIRMED-TRANSCRIPT]`: Login supports Email (Superadmin/Admin) or Phone (Teachers/Students/Parents) + Password issuing HttpOnly JWT cookies. Staff & Teacher top bars include bilingual **`? मदद`** help trigger. (`IMG-04`, `IMG-19`)
- **FR-004 (Office Login Provisioning)** `[CONFIRMED-TRANSCRIPT]`: Superadmin creates Admin (Principal/Director) accounts with `fullName`, `email`, optional `phone`, `password`.
- **FR-005 (Give Access — Bulk Class Password & Individual)** `[CONFIRMED-TRANSCRIPT]`: Admin selects Class & Section to provision logins using either **one shared password** (e.g., `@class1`) or individual passwords; same utility works for Teachers. Active accounts display green badge.

### B. Student Lifecycle, Certificates & Recycle Bin
- **FR-006 (Student Directory & Multi-Criteria Filtering)** `[CONFIRMED-SCREENSHOT]`: Search/filter across 3 toolbar rows by `Name/Admission No/Phone`, `Session`, `Class`, `Status`, `Transport`, **`Category` (`General`, `OBC`, `EWS`, `SC`)**, `Gender`, **`Bus`**, `Stop`, `Transport Mode`, **`Sub-Category`**, and **`Admissions` (new vs old)**. (`IMG-04`)
- **FR-007 (Import / Export CSV, JSON, Filtered PDF)** `[CONFIRMED-TRANSCRIPT]`: Import students from JSON/CSV; export current filtered set as CSV (Excel), JSON, or **PDF** containing summary header (`Boys`, `Girls`, `Total`).
- **FR-008 (Bulk Add & Update Roll Numbers)** `[CONFIRMED-SCREENSHOT]`: Support multi-row bulk student creation and dedicated **`Update roll numbers`** utility on the Students toolbar. (`IMG-04`)
- **FR-009 (Session Promotion, Retain, Undo & Undo Services)** `[CONFIRMED-SCREENSHOT]` `[CONFIRMED-TRANSCRIPT]`: Configure school `maxClass` (e.g., `10` → auto `PASSED_OUT`). Promote class/section to next session, allow marking individuals `RETAINED`, and provide **`Undo`** / **`Undo Services`** controls. (`IMG-04`)
- **FR-010 (Student Transport Fields)** `[CONFIRMED-TRANSCRIPT]`: Store `usesTransport`, `transportFee`, `previousSessionDues`, `address`, `busNo`, `stoppageId/Name`, `transportMode`.
- **FR-011 (Mark as Left, Undo & Transfer Certificate)** `[CONFIRMED-TRANSCRIPT]`: Capture leave date + reason; auto-generate printable **TC** displaying remaining dues (with option to wipe/clear dues first), editable `remarks`, and Principal signature. Provide **`Undo/Redo`** icon on Left rows to revert accidental leave marking. (`IMG-04`)
- **FR-012 (Soft Delete & Recycle Bin Restore)** `[CONFIRMED-TRANSCRIPT]`: Deleting a student moves record to **Recycle Bin**; Superadmin can restore cleanly to active Students list.
- **FR-013 (Teacher "Report to Office" Workflow)** `[CONFIRMED-TRANSCRIPT]`: Teachers cannot mark students left directly; submitting a report note flags the student and displays an alert banner + row highlight in Admin Students list.
- **FR-014 (Bonafide Certificate)** `[CONFIRMED-TRANSCRIPT]`: Generate printable Bonafide certificate with live-editable purpose text.
- **FR-015 (Bulk Student & Teacher ID Cards)** `[CONFIRMED-TRANSCRIPT]`: Generate single or class-wide Student/Teacher ID cards with **`Front Only` / `Front + Back`** toggle and batch print preview.
- **FR-016 (PTM Quick View)** `[CONFIRMED-TRANSCRIPT]`: Admin/Principal opens any student to view **Performance (Results)**, **Conduct**, and **Timetable** in one click.

### C. Smart Fee Management, Payments, Receipts & Messaging
- **FR-017 (Custom Fee Setup & Bulk Config)** `[CONFIRMED-SCREENSHOT]`: Create custom fee heads (`Tuition`, `Exam`, `Lab`, optional `Transport`). Support bulk multi-class setup, **`Spread / Divide by 12`** (uses `Math.ceil`, e.g., `₹2,500/12 → ₹209/mo`), **`Concession Only New Admission`** auto-detection toggle (`deducted, never charged`), and **`Update Transport Fees`** bulk tool. (`IMG-09`, `IMG-10`)
- **FR-018 (Optimized Monthly & Multi-Month Fee Generation + Undo)** `[CONFIRMED-TRANSCRIPT]`: Generate single-month or multi-month range invoices (validate `end >= start`) using batch `insertMany`/bulkWrite optimized for **12,000+ bills in seconds**. Apply configurable `.env` late fee (default **₹10/day** after due date). Support **`Undo Last Generation`**.
- **FR-019 (Single-Student Mid-Session Regeneration)** `[CONFIRMED-TRANSCRIPT]`: Regenerate unpaid future months (e.g., Aug–Mar) for one student while excluding dropped heads (e.g., Transport).
- **FR-020 (Ad-Hoc Extra Charges)** `[CONFIRMED-SCREENSHOT]` `[CONFIRMED-TRANSCRIPT]`: Append mid-session charges (`Add charge` button — `Tie/Belt`, `Class 9/10 Registration Fee`, `Admission Charge`) to a student's ledger. (`IMG-06`)
- **FR-021 (Bill Lock Anti-Fraud Rule)** `[CONFIRMED-TRANSCRIPT]`: Once any invoice has a recorded (non-voided) payment, edits to that invoice are strictly blocked until payment is **Voided**.
- **FR-022 (Collect Fee, Write-Off, UPI QR, UTR & Backdating)** `[CONFIRMED-SCREENSHOT]`: Search by Student, Parent Name, Class, Section; `Show dues up to` selector; **`Write Off Dues / % Concession`**; **FIFO oldest-first spread** across dues; Cash, Cheque, or **`UPI (scan QR)`** (URI generated from **`SCHOOL_UPI_VPA`** env var); optional `UTR`, `Note`, and backdatable `Payment Date`; submit via **`Record & Get Receipt`**. (`IMG-06`, `IMG-07`)
- **FR-023 (Advance Credit Auto-Settlement)** `[CONFIRMED-SCREENSHOT]` `[CONFIRMED-TRANSCRIPT]`: Overpayments store surplus as **Advance Credit** and auto-apply against future generated bills. (`IMG-06`)
- **FR-024 (Half-A4 Branded Fee Receipt PDF w/ QR Verification)** `[CONFIRMED-SCREENSHOT]`: Standalone `/receipt/:id` view (`Print Receipt (A4 Half-Page)`, **`148mm max height`**) showing student/bill details, `AMOUNT PAID`, FIFO **`SETTLEMENT BREAKDOWN`**, `Balance Due`, **QR verification code**, and `AUTHORIZED SIGNATORY`. (`IMG-08`, `IMG-25`)
- **FR-025 (Razorpay Integration Behind Feature Flag)** `[CONFIRMED-SCREENSHOT]` `[CONFIRMED-TRANSCRIPT]`: Backend Razorpay order/verify/webhook remains ready, UI hidden by default (`ENABLE_RAZORPAY_UI=false`). Parent Portal **`Good to know`** box directs counter payment (cash/cheque/UPI QR). (`IMG-20`)
- **FR-026 (Void Payment & Reporting Suite)** `[CONFIRMED-TRANSCRIPT]`: Voiding marks payment **`VOIDED`** and restores invoice balance atomically. Reports support Date From/To, Mode, Class, **Receipt Number Range (`100–200`)**, Date/Serial sorting, direct receipt search, **Collection Report PDF**, **Items Sold**, **Detailed Concession Report**, and **Defaulters List PDF**.
- **FR-027 (Meta WhatsApp Cloud API & Defaulter Email Blast)** `[CONFIRMED-TRANSCRIPT]`: Auto-dispatch digital receipts via Meta WhatsApp Cloud API (respecting **Tier 1: 250 msgs/day** with queue/sandbox fallback). Defaulters view supports **Bulk WhatsApp Blast**, **Single Email**, and **Email All**.

### D. Staff, Attendance, Holidays & Masters
- **FR-028 (Teachers & Staff Directories)** `[CONFIRMED-TRANSCRIPT]`: Manage Teachers (with Give Access login provisioning) and non-teaching Staff Members.
- **FR-029 (Holiday Calendar & Sunday Weekly Off)** `[CONFIRMED-TRANSCRIPT]`: Add single-day holidays scoped to **specific classes or whole school**. Sundays auto-detect as Weekly Off. Holidays & Sundays block attendance marking (`No attendance today`).
- **FR-030 (Student & Staff Attendance + Register PDF)** `[CONFIRMED-TRANSCRIPT]`: Fast, rate-limit-safe 1-click `P`/`A` toggle persistence + **`Mark All as Present`**. Export traditional **Attendance Register PDF** grid showing daily `P`/`A` columns.
- **FR-031 (Subjects & Transport Masters)** `[CONFIRMED-TRANSCRIPT]`: Manage Subjects (feeds timetable & exams) and Transport (`Buses`, `Stoppages`, `Modes`).

### E. Exams, Rankings, Admit Cards, Timetable, Homework & Conduct
- **FR-032 (Exam Creation, Weightage & Publish Lock)** `[CONFIRMED-TRANSCRIPT]`: Create `Unit Test`, `Half Yearly`, `Annual` exams with subjects, max/pass marks, and **final exam weightage**. `PUBLISHED` locks teacher mark edits; `UNPUBLISHED` re-opens edits.
- **FR-033 (Auto Ranking — Section & Class Wise)** `[CONFIRMED-TRANSCRIPT]`: Automatically compute **1st, 2nd, 3rd rankings** both section-wise and class-wise.
- **FR-034 (Bulk Report Cards & Student Merged PDF)** `[CONFIRMED-SCREENSHOT]`: Bulk print class `Progress Report` cards (`Subject | Max | Pass | Marks | Result`, `Total`, `%`, `PASS`, `Class rank: X of Y`, **3 signature lines**: `Class Teacher`, `Principal`, `Parent / Guardian`) with **fee-due checkboxes**. Parent Portal provides combined `Report card` PDF + `Overall rank` (`Pass`/`Fail`, `Rank X/Y`). (`IMG-12`, `IMG-24`)
- **FR-035 (2-Per-Page Admit Card Generator)** `[CONFIRMED-SCREENSHOT]`: Filter dues up to cutoff month (amber due pills), uncheck defaulters, and print **2 Admit Cards per A4 page** (`Subject | Date | Day | Time`, exact instructions footer, `Class Teacher` & `Principal` signs). (`IMG-13`)
- **FR-036 (Clash-Free Timetables & Substitution Cover)** `[CONFIRMED-SCREENSHOT]` `[CONFIRMED-TRANSCRIPT]`: Class Timetable prevents teacher double-booking. **`Substitution / Cover`** displays `Free teachers by period` as emerald pill chips with count (`4 free`). (`IMG-14`)
- **FR-037 (Daily Homework & Diary Module)** `[CONFIRMED-SCREENSHOT]`: Teachers post homework per class/subject; Parent Portal renders **`Daily Homework & Diary`** cards with Subject pill, title, instructions, `Given`/`Due` dates, and Teacher attribution. (`IMG-23`)
- **FR-038 (4-Metric Student Conduct Ratings `/10`)** `[CONFIRMED-SCREENSHOT]`: Teachers record weekly Conduct across **4 numeric `/10` metrics**: `Studies`, `Dress`, **`Discipline`**, and `Hygiene` (+ remarks); visible in Principal PTM view and Parent Portal. (`IMG-24`)

### F. Store, Payroll, P&L Analytics, Audit, Chat & Backups
- **FR-039 (Store & Sales)** `[CONFIRMED-TRANSCRIPT]`: Manage items (`Diary`, `Tie`, `Belt`, `Books`), record sales billed to students, export **Sales PDF**, feed revenue into P&L & `Store Sales (Tie/Belt/Books)` tab. (`IMG-17`)
- **FR-040 (Salaries & Operational Expenses)** `[CONFIRMED-SCREENSHOT]`: Manage **Teaching Staff** & **Non-Teaching Staff** salaries (`Bulk Pay`), plus **Operational Expenses** (`Bus Fuel & Maintenance`, `Electricity & Utilities`) feeding Donut chart & P&L Outflow. (`IMG-18`)
- **FR-041 (Analytics & Detailed P&L)** `[CONFIRMED-SCREENSHOT]`: `Analytics` (5 tabs) + **`Advanced Analytics / Detailed Analytics & Profit / Loss`** with 3 scope modes (`From – To Range`, `Specific Month`, `Upto Month (Cumulative)`), **`Operating Guide (PDF)`**, `Export PDF Report`, 3 hero KPI cards, 3 progress cards, Month-by-Month table w/ `TOTAL SCOPE`, `Recharts` Bar & Donut charts, and 6 sub-tabs. (`IMG-15`–`IMG-18`)
- **FR-042 (Audit Log, Real-Time Chat & Backup/Restore UI)** `[CONFIRMED-TRANSCRIPT]`:
  - **Audit Log:** Records PDF exports, attendance, concessions, generation, payments, voids, bulk actions.
  - **Real-Time Messaging (`Socket.IO`):** Staff-only live DMs + **School Announcement** channel w/ unread badge.
  - **Backup & Restore:** Manual `mongodump` download, Google Drive auto-sync (`rclone`), nightly **2:00 AM** cron, in-app Restore supporting **`Bring back deleted data`** (merge) and **`Replace everything`** (typed `"RESTORE"` confirmation + DB name match validation).

---

## 5. Non-Functional Requirements

- **Performance:** Optimize bulk monthly invoice generation with `bulkWrite`/`insertMany` (`12,000+` invoices in `< 10s`); fast attendance toggle endpoints resilient to rapid sequential clicks (safe per-user throttling/debouncing + idempotent upsert).
- **Security:** bcrypt cost 12, HttpOnly JWT cookies, strict RBAC + ownership checks, Razorpay raw-body HMAC verification, WhatsApp webhook signature check, Helmet/CORS/rate limiting, zero secrets in UI/repo.
- **Financial Integrity:** MongoDB Replica Set transactions for payments, Void reversals, Advance Credit settlement, and Receipt sequential counters.
- **Disaster Recovery:** Dockerized MongoDB on Hostinger KVM 2 VPS (or AWS EC2) with nightly 2:00 AM `mongodump` + `rclone` Google Drive backup and tested restore drill.
- **Accessibility & UX:** PWA mobile/desktop installable; clean A4/Half-A4 print CSS across receipts, TC, Bonafide, Admit Cards, Report Cards, ID Cards, Attendance Register, and Analytics PDFs.

---

## 6. Key Verified Business Rules

1. **Bill Lock Rule (`18:50`):** Paid or partially-paid invoices CANNOT be edited until their payments are **Voided**.
2. **Advance Credit Rule (`15:52`):** Overpayment surplus automatically posts to student Advance Credit wallet and settles future generated bills.
3. **Write-Off Rule (`10:05`, `20:30`):** Written-off dues post transparently into **Concessions** (visible in Detailed Concession Report).
4. **TC Dues Rule (`7:28`):** Transfer Certificates show outstanding dues unless explicitly wiped/cleared first.
5. **Exam Lock Rule (`23:04`):** Published exams block teacher mark editing; unpublishing re-enables edits.
6. **Timetable Clash Rule (`25:55`):** Teachers assigned in Period `N` cannot be double-booked into another class in Period `N`.
7. **Holiday & Sunday Rule (`21:45`):** Sundays and configured Holidays (class/school-scoped) block attendance marking.
8. **Razorpay Toggle Rule (`43:15`):** Backend remains ready, UI hidden by default (`ENABLE_RAZORPAY_UI=false`) until school accepts gateway fees.
9. **Backup Restore Safety Rule (`37:50`):** Source archive DB name must match target DB name; `Replace everything` requires explicit confirmation string.

---

## 7. Complete Traceability Matrix (Transcript-Verified)

| Timestamp | Screenshot ID | Feature ID | PRD Req ID | Module |
|---|---|---|---|---|
| `0:49–1:28` | `SS-001` | `FEAT-A01` | `FR-001` | PWA Shell |
| `1:35–1:51`, `21:05` | `SS-002`, `SS-020` | `FEAT-A02` | `FR-002` | Public Site & Admissions |
| `1:51–2:05` | `SS-003` | `FEAT-A03` | — | Admin Dashboard |
| `5:08–6:37`, `32:08` | `SS-007`, `SS-031` | `FEAT-A04`–`A06` | `FR-003`–`005` | Auth, Office Login & Give Access |
| `2:05–4:18`, `9:07` | `SS-004`, `SS-005`, `SS-011` | `FEAT-A07`–`A09` | `FR-006`–`008` | Students Import/Export/Bulk |
| `4:18–5:08` | `SS-006` | `FEAT-A10` | `FR-009` | Promotion & Undo |
| `6:37–8:34` | `SS-008`–`SS-010` | `FEAT-A11`–`A13` | `FR-010`–`012` | Transport, TC & Recycle Bin |
| `41:02–41:38` | `SS-036` | `FEAT-A14` | `FR-013` | Report to Office |
| `34:02–35:27` | `SS-033` | `FEAT-A15`–`A16`, `A39` | `FR-014`–`016` | Bonafide, ID Cards, PTM View |
| `11:45–13:34` | `SS-015` | `FEAT-A17` | `FR-017` | Fee Setup |
| `13:34–15:25`, `18:56` | `SS-016`, `SS-019` | `FEAT-A18`–`A20` | `FR-018`–`020` | Fee Gen, Single Regen & Extra |
| `9:48–11:45`, `15:52`, `43:15` | `SS-012`–`SS-014`, `SS-037` | `FEAT-A21`–`A25` | `FR-021`–`027` | Collection, UPI QR, Half-A4, Credit, Razorpay, WhatsApp |
| `15:25–17:34`, `20:49` | `SS-017`, `SS-018`, `SS-020` | `FEAT-A26` | `FR-026`, `FR-027` | Reports, Void & Defaulters |
| `21:05–22:58`, `41:53` | `SS-021`–`SS-023`, `SS-036` | `FEAT-A27`–`A30` | `FR-028`–`031` | Staff, Attendance, Holidays, Masters |
| `22:58–25:50`, `43:48` | `SS-024`–`SS-026`, `SS-037` | `FEAT-A31`–`A33` | `FR-032`–`035` | Exams, Ranks, Report & Admit Cards |
| `25:50–27:30` | `SS-027`, `SS-028` | `FEAT-A34` | `FR-036` | Timetable & Substitution |
| `41:42`, `43:35–43:47` | `SS-036`, `SS-037` | `FEAT-A39`, `A40` | `FR-037`, `FR-038` | Homework & Conduct |
| `35:27–36:03` | `SS-034` | `FEAT-A41`, `A42` | `FR-039`, `FR-040` | Store, Salaries & Expenses |
| `27:30–31:50` | `SS-029`, `SS-030` | `FEAT-A35`, `A36` | `FR-041` | Analytics & Profit & Loss |
| `31:50–34:02`, `36:11` | `SS-031`, `SS-032`, `SS-035` | `FEAT-A37`, `A38`, `A43`, `A44` | `FR-042` | Audit, Chat, Backup/Restore & VPS |
