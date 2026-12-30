# 03 — Complete Feature Inventory (Transcript + Screenshot Verified v3.0)

**Sources:** `0:00–45:32` Transcript + **27 analyzed screenshots** (26 unique frames; presenter/webcam completely excluded)  
**Rule:** Strict separation of **Category A** (confirmed visually and/or in transcript), **Category B** (partially seen / below scroll / needs capture), and **Category C** (recommended production enhancements).

---

## Newly Discovered / Clarified Features From Screenshot Analysis

| Discovery | Screenshot | Detail |
|---|---|---|
| Public Navbar Solved (`1:41`) | `IMG-01`, `IMG-02` | Exact links: **`About` · `Why us` · `Fees` · `Contact` · `Apply for Admission` · `Register` · `Login`** (previously ASR-garbled; **`Register`** is newly spotted!) |
| Bilingual Help Button **`? मदद`** | `IMG-04`, `IMG-11`, `IMG-15`, `IMG-19` | Header includes Hindi-labeled Help button (`मदद`) on Staff/Admin & Teacher consoles |
| **`Update roll numbers`** Toolbar Button | `IMG-04` | Dedicated action next to `Give class access` & `+ Add Student` on Students page |
| **`Undo Services`** Toolbar Button | `IMG-04` | Dedicated undo action next to `Promote Class` |
| Extra Student Filters | `IMG-04` | **`All sub-categories`**, **`All admissions`**, **`All Buses`**, **`All sessions`**, **`EWS`** category |
| **`SCHOOL_UPI_VPA`** Env Var | `IMG-06` | Exact env var name verified from UI notice (`Set SCHOOL_UPI_VPA in the server .env`) |
| Receipt **QR Verification Code** | `IMG-08`, `IMG-25` | Half-A4 receipts (`148mm max height`) already include QR verification code + FIFO multi-month settlement breakdown! |
| **4th Conduct Metric: `Discipline`** | `IMG-24` | Conduct ratings are **`/10`** across **4 metrics**: `Studies`, `Dress`, **`Discipline`**, `Hygiene` |
| Parent Portal Exact UX | `IMG-20`–`24`, `IMG-26`, `IMG-27` | Includes `Good to know` office-pay info card, `Children` count card, **`Daily Homework & Diary`**, **`Overall rank` + `Pass/Fail` badges**, **`Exam Schedule`**, **`Payment History`** |
| **3 Analytics Range Modes** + **`Store Sales (Tie/Belt/Books)`** | `IMG-15`, `IMG-17`, `IMG-18` | `From – To Range`, `Specific Month`, `Upto Month (Cumulative)`; `Operating Guide (PDF)`; Recharts Bar + Donut charts; **6 tabs** |
| **Math.ceil Rounding on Spread /12** | `IMG-10` | `₹2,500 / 12` displays **`₹209/mo`** (rounded up to whole rupee) |
| **Teacher Portal Compact 7-Tab Bar** | `IMG-19` | `Attendance`, `Homework`, `Students`, `Conduct`, `Results`, `Timetable`, `Messages` |

---

## Category A: Confirmed Features (`[CONFIRMED-SCREENSHOT]` + `[CONFIRMED-TRANSCRIPT]`)

| ID | Module | Feature | Verification Source | Screenshot / Time |
|---|---|---|---|---|
| `FEAT-A01` | Platform | **React PWA** (installable Desktop & Mobile standalone window) | Screenshot + Transcript | `IMG-01`, `0:49–1:28` |
| `FEAT-A02` | Public Site | Landing page (`About`, **`Why us`**, **`Fees`**, `Contact`, `Apply for Admission`, **`Register`**, `Login`, Director/Principal cards, 4 school highlights) | Screenshot + Transcript | `IMG-01`, `IMG-02`, `1:35` |
| `FEAT-A03` | Dashboard | Superadmin KPIs (`Active students`, `Left school`, `Teachers`, `Collected`, `Outstanding`) + 8+ **Quick Actions** grid | Screenshot + Transcript | `IMG-03`, `1:51` |
| `FEAT-A04` | Auth & RBAC | 4 primary views (`Superadmin`, `Admin/Principal`, `Teacher` `/teacher`, `Parent Portal` `/portal`) + Phone/Email login + **`? मदद`** help button | Screenshot + Transcript | `IMG-03`, `IMG-19`, `IMG-20` |
| `FEAT-A05` | Auth & RBAC | **Office Login** provisioning (create Admin/Principal) | Transcript + Sidebar | `IMG-14`, `32:08` |
| `FEAT-A06` | Auth & RBAC | **Give class access** (shared password e.g. `@class1` or individual; green active indicator; teachers too) | Screenshot + Transcript | `IMG-04`, `5:33`, `21:05` |
| `FEAT-A07` | Students | Directory w/ `Adm. No`, `Roll No`, `Name`, `Class`, `Session`, `Category` (`General/OBC/EWS/SC`), `Parent`, `Status` + 3-row filters (`session`, `class`, `status`, `transport`, `category`, `sub-category`, `gender`, `bus`, `stop`, `mode`, `admissions`) | Screenshot + Transcript | `IMG-04`, `2:05`, `9:07` |
| `FEAT-A08` | Students | **Import** (JSON/CSV), **Export CSV**, **JSON**, **Export PDF** (Boys/Girls/Total summary) | Screenshot + Transcript | `IMG-04`, `2:17–3:25` |
| `FEAT-A09` | Students | **Bulk add** students & **`Update roll numbers`** utility | Screenshot + Transcript | `IMG-04`, `4:58` |
| `FEAT-A10` | Students | **Promote Class** (max class → `Passed Out`, Retain, Undo) + **`Undo Services`** button | Screenshot + Transcript | `IMG-04`, `4:18–4:58` |
| `FEAT-A11` | Students | Edit Student + Transport (`usesTransport`, fee, prev dues, bus no, stop, mode) | Transcript | `6:37–7:10` |
| `FEAT-A12` | Students | **Mark as Left** + auto **TC** (dues wipe, remarks, Principal sign, Undo) | Screenshot Icon + Transcript | `IMG-04`, `7:10–8:08` |
| `FEAT-A13` | System | Soft Delete + **Recycle Bin** + Restore | Screenshot Icon + Transcript | `IMG-04`, `8:08`, `36:03` |
| `FEAT-A14` | Teacher → Admin | **Report to Office** student flag (person-minus red icon on Teacher Students tab) | Screenshot + Transcript | `IMG-19`, `41:02` |
| `FEAT-A15` | Certificates | **Bonafide Certificate** (live-editable purpose) | Transcript | `34:39` |
| `FEAT-A16` | Certificates | **ID Card Generator** (single/bulk, Students & Teachers, Front-only / Front+Back) | Transcript | `35:00` |
| `FEAT-A17` | Fee Setup | **Fee Heads** (3 flags: Optional, Spread 12 mo, New-Adms Concession) + **Fee Structures** (`Update Transport Fees`, `Bulk setup`, `+ New Structure`, `Edit` modal w/ `Math.ceil` `/12`) | Screenshot + Transcript | `IMG-09`, `IMG-10`, `11:45` |
| `FEAT-A18` | Fee Generation | Single/Multi-month batch gen (12k+ fast), Undo, `.env` ₹10/day late fee | Transcript | `13:34–15:25` |
| `FEAT-A19` | Fee Generation | Single-student mid-session regen (exclude dropped Transport) | Transcript | `18:56–19:49` |
| `FEAT-A20` | Fees | **Add charge** (ad-hoc Tie/Belt, Reg Fee, Admission Charge) | Screenshot + Transcript | `IMG-06`, `19:49` |
| `FEAT-A21` | Fee Collection | **Collect Payment** modal (FIFO oldest-first spread, surplus → Advance Credit, `UPI (scan QR)` w/ `SCHOOL_UPI_VPA`, UTR, Note, backdatable Date, `Record & Get Receipt`, `% Concession / Write Off`, Bill Lock) | Screenshot + Transcript | `IMG-06`, `IMG-07`, `9:48`, `18:50` |
| `FEAT-A22` | Receipts | **Half-A4 Printable Receipt (`148mm max height`)** at `/receipt/:id` with FIFO settlement breakdown, Balance Due, **QR verification code**, Authorized Signatory | Screenshot + Transcript | `IMG-08`, `IMG-25`, `10:55` |
| `FEAT-A23` | Fees | **Advance Credit Wallet** auto-settlement | Screenshot copy + Transcript | `IMG-06`, `15:52` |
| `FEAT-A24` | Payments | **Razorpay** backend code (UI hidden behind `ENABLE_RAZORPAY_UI=false`; Parent `Good to know` directs office/counter pay) | Screenshot + Transcript | `IMG-20`, `43:15` |
| `FEAT-A25` | Messaging | **Meta WhatsApp Cloud API** (Tier 1: 250/day; auto receipt + bulk Defaulters blast) | Transcript + Sidebar | `IMG-14`, `11:20`, `16:53` |
| `FEAT-A26` | Reports | Payments (+ Void), Receipt range `100–200`, Collection PDF, Items Sold, Defaulters (+ Email/Email All/WhatsApp/PDF), Detailed Concessions | Transcript + Sidebar | `IMG-03`, `15:25`, `20:49` |
| `FEAT-A27` | Staff & HR | **Teachers** (+ Give Access) & **Staff** directories | Transcript + Sidebar | `IMG-03`, `21:05` |
| `FEAT-A28` | Attendance | Student & Staff attendance (fast P/A, Mark All Present, **Attendance Register PDF**) | Transcript + Sidebar | `IMG-03`, `41:53–42:48` |
| `FEAT-A29` | Attendance | Whole-school / Class-specific Holidays + Sunday Weekly Off block | Transcript | `21:33–22:05` |
| `FEAT-A30` | Masters | **Subjects** & **Transport** (Buses, Stoppages, Modes) | Transcript + Sidebar | `IMG-03`, `22:45` |
| `FEAT-A31` | Exams | **Exams & Results** (`Admit cards`, `Print results`, Academic year/Class, Publish Lock, `Pass`/`Fail`, Class/Section Rank `X/Y`) | Screenshot + Transcript | `IMG-11`, `IMG-12`, `IMG-24` |
| `FEAT-A32` | Exams | **Bulk Report Card Print** (`18 pages`, 3 signs: `Class Teacher`, `Principal`, `Parent / Guardian`, fee-due checkbox) & Student `Report card` PDF | Screenshot + Transcript | `IMG-12`, `IMG-24`, `23:50` |
| `FEAT-A33` | Exams | **2-Per-Page Admit Card** (`Subject | Date | Day | Time`, instructions, `Class Teacher` & `Principal` signs, due-month cutoff badges) | Screenshot + Transcript | `IMG-13`, `24:15` |
| `FEAT-A34` | Timetable | Class Timetable (clash guard + print), Teacher Timetable, **Substitution / Cover** (`Free teachers by period` green pills + count), Exam Timetable | Screenshot + Transcript | `IMG-14`, `25:50–27:30` |
| `FEAT-A35` | Analytics | **Analytics** (5 tabs: Overview, Collection, Students, Services/Bus, Concessions/Fines) + PDF | Transcript + Sidebar | `IMG-14`, `27:30` |
| `FEAT-A36` | Finance | **Advanced Analytics / Detailed P&L** (3 range modes, **`Operating Guide (PDF)`**, `Export PDF Report`, 3 KPI cards, 3 progress cards, Month-by-Month table, Recharts Bar & Donut charts, 6 sub-tabs incl. `Store Sales (Tie/Belt/Books)` & `Operational Expenses`) | Screenshot + Transcript | `IMG-15`–`IMG-18`, `29:44` |
| `FEAT-A37` | Security | **Audit Log** viewer | Transcript + Sidebar | `IMG-14`, `31:50` |
| `FEAT-A38` | Communication | Real-Time Staff Chat (`Socket.IO`) + School Announcement unread badge | Transcript | `32:55–34:02` |
| `FEAT-A39` | Conduct / PTM | **4-Metric Conduct Ratings `/10`** (`Studies`, `Dress`, **`Discipline`**, `Hygiene`) + Principal PTM Quick View | Screenshot + Transcript | `IMG-24`, `34:02` |
| `FEAT-A40` | Academics | **`Daily Homework & Diary`** (Class, Subject pill, Homework tag, instructions, Given/Due dates, Teacher name) | Screenshot + Transcript | `IMG-23`, `41:42` |
| `FEAT-A41` | Store | Store & Sales (`Diary/Tie/Belt/Books`, POS bill, Sales PDF, feeds P&L) | Screenshot Tab + Transcript | `IMG-17`, `35:27` |
| `FEAT-A42` | Payroll & Ops | Salaries (Bulk Pay; Teaching vs Non-Teaching split in Donut!) & Operational Expenses (`Bus Fuel & Maintenance`, `Electricity & Utilities`) | Screenshot + Transcript | `IMG-18`, `35:40` |
| `FEAT-A43` | DevOps UI | Backup & Restore (`mongodump`, GDrive sync, 2 AM cron, 2-mode restore) | Transcript | `36:11–38:10` |
| `FEAT-A44` | Infra | Docker MongoDB on Hostinger KVM 2 VPS (AWS EC2 alternative in metadata) | Transcript + Meta | `36:11–39:38` |

---

## Category B: Partially Visible / Requires Clarification (`[UNVERIFIED-VISUAL]`)

| ID | Item | Reason |
|---|---|---|
| `FEAT-B01` | Public **`Register`** button flow (`IMG-01`) | Button is clearly visible next to `Login` — confirm whether it opens self-service school/student registration or redirects to admission inquiry |
| `FEAT-B02` | **`? मदद` (Help)** modal/drawer content | Visible on Staff & Teacher top bars (`IMG-04`, `IMG-19`) — confirm whether it opens Hinglish user guide, videos, or support contact |
| `FEAT-B03` | **`Undo Services`** exact behavior (`IMG-04`) | Button visible next to `Promote Class` — confirm if it undoes bulk transport/promotion/service batches |
| `FEAT-B04` | Sidebar items below `Office Logins` | Scroll cut off in `IMG-14` (`Store`, `Salaries`, `Expenses`, `Recycle Bin`, `Backup`) |
| `FEAT-B05` | Teacher **`Attendance`** & **`Conduct`** tab UIs | `IMG-19` showed the `Students` tab rather than `Attendance` marking grid |
| `FEAT-B06` | `Net Billed` card & 9th Dashboard Quick Action | Partially obscured by bottom-right recording overlay in `IMG-03` & `IMG-15` |
| `FEAT-B07` | Biometric hardware integration format | Mentioned for 1 school's teachers (`21:20`) |
| `FEAT-B08` | Exact grade boundaries (`A+/A/B` vs `Pass/Fail` only) | Report card `IMG-12` shows numeric Marks + `P`/`PASS`/`80%` — no letter grade column visible on `FA 1` card! Confirm whether letter grades are used on final/annual cards |
| `FEAT-B09` | Email SMTP provider for Defaulters `Email / Email All` | Not shown in UI screenshots |

---

## Category C: Recommended Production Enhancements (`[RECOMMENDED]`)

- Separate `PARENT` & `STUDENT` credentials (optional multi-child switcher — `IMG-20` shows `Children: 1` confirming multi-child design is already anticipated!).
- Force/prompt password change for bulk `@class1` shared passwords.
- Login rate-limiting, Helmet, CORS allowlist, refresh token rotation.
- Feature flag `ENABLE_RAZORPAY_UI` for clean gateway opt-in.
- Encrypted backup archives before Google Drive `rclone` upload.
- Multi-tenant `schoolId` isolation vs isolated DB-per-school on Hostinger VPS.
- Automated API integration tests covering FIFO payment allocation, Bill Lock, `Math.ceil` spread-by-12, timetable clash, and RBAC boundaries.
