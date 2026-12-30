# 04 — Complete UI/UX Design Documentation (Screenshot-Verified v3.0)

**Visual Evidence Basis:** **27 analyzed screenshots** (26 unique frames) from `https://youtu.be/NgqRWqiO5ls` + `0:00–45:32` transcript.  
**Presenter Exclusion Rule:** Bottom-right webcam overlays, speaker, microphone, and channel watermarks visible in source video frames are **strictly excluded**. Do NOT recreate any overlay or video chrome.

---

## 4.1 Verified Design System (Derived Directly From Screenshots)

### Exact Color Palette (Visually Observed vs `[INFERRED]` Hex Equivalents)
| Token | Visual Observation | Approx Hex | Where Used |
|---|---|---|---|
| `--canvas` | Warm off-white / alabaster cream | `#FAF9F6` | Main workspace background, public site, Parent & Teacher portals |
| `--surface` | Pure crisp white | `#FFFFFF` | Cards, modals, DataTable, top header bar |
| `--sidebar-bg` | Dark charcoal slate | `#181B20` | Staff Console left navigation rail (`IMG-03`, `IMG-11`, `IMG-14`) |
| `--sidebar-text` | Muted cool gray / white active | `#A1A8B3` / `#FFFFFF` | Sidebar menu items |
| `--primary` | Vibrant Royal Blue | `#2563EB` | Active sidebar pill, `Login`, `+ Add Student`, `Record & Get Receipt`, `Print Receipt`, `Export PDF Report`, Parent `Total amount due` hero card |
| `--primary-soft` | Pale sky blue | `#EFF6FF` | KPI icon tiles, info callouts, `Rank 2/2` pill |
| `--accent-hover` | Soft warm cream | `#F3F0E3` | Quick Action hover card (`IMG-03`), Teacher action hover (`IMG-19`), Hero Director/Principal inner boxes |
| `--success` | Emerald green | `#10B981` / text `#059669` / bg `#DCFCE7` | `Active` badge, `PASS`, `100%`, `Collected`, `Net Profit`, Free teacher pills, Bar chart Inflow |
| `--warning` | Warm amber | `#D97706` / bg `#FEF3C7` | `Left` status pill, `Optional` badge, `Outstanding` icon, `Transport` bar, `Studies 6/10` chip, due pills |
| `--danger` | Soft rose / crimson | `#E11D48` / bg `#FEE2E2` | `Unpaid`, `Fail`, `Remaining` dues, `Report to Office` icon, Delete trash, Bar chart Outflow |
| `--purple` | Indigo / Violet | `#6366F1` / `#7C3AED` | `Homework` left border stripe, `Tuition` & `Extra Charges` progress bars, Donut chart slices |
| `--border` | Subtle hairline light gray | `#E5E7EB` | All card, table, and input borders |

### Typography & Elevation
- **Font:** Clean geometric sans-serif (`Inter` / system UI `[INFERRED]`); bold tight headings, `tabular-nums` INR amounts (`₹14,37,554` Indian lakh/crore comma formatting!).
- **Radius:** Cards `12px` (`rounded-xl`), Modals `16px` (`rounded-2xl`), Buttons & Inputs `8px` (`rounded-lg`), Status pills `9999px` (`rounded-full`).
- **Elevation:** Flat clean hairline borders with very subtle drop shadows (`shadow-sm` on cards, `shadow-xl` on modals).

---

## 4.2 Exact Verified Staff Console Layout & Sidebar Order

```
┌──────────────────┬──────────────────────────────────────────────────────┐
│ [S3] School Three│                       [? मदद]  Super Admin     (SA)  │
│      Staff Console├──────────────────────────────────────────────────────┤
│ MENU             │  Main Canvas (`bg-[#FAF9F6]`)                        │
│ [Dashboard] (blu)│                                                      │
│  Students        │  • Page Title + Subtitle + Right Action Toolbars     │
│  Collect Fee     │  • Filter Strips / KPI Cards / DataTables / Charts   │
│  Fee Setup       │                                                      │
│  Fee Generation  │                                                      │
│  Reports         │                                                      │
│  Detailed Conces.│                                                      │
│  Admissions      │                                                      │
│  Teachers        │                                                      │
│  Staff           │                                                      │
│  Attendance      │                                                      │
│  Subjects        │                                                      │
│  Transport       │                                                      │
│  Exams & Results │                                                      │
│  Timetable       │                                                      │
│  Analytics       │                                                      │
│  Adv. Analytics  │                                                      │
│  WhatsApp        │                                                      │
│  Audit Log       │                                                      │
│  Office Logins   │  (Scrolls down for Store, Salaries, Recycle, Backup) │
├──────────────────┤                                                      │
│ (SA) Super Admin │                                                      │
│  ↪ Logout        │                                                      │
└──────────────────┴──────────────────────────────────────────────────────┘
```

---

## 4.3 Exact Verified Layouts for All Key Screens

1. **Public Website (`IMG-01`, `IMG-02`):**
   - Navbar: `S3 School Three / Demo` | `About · Why us · Fees · Contact` | `Apply for Admission` (outline) · `Register` (text) · `Login` (solid blue).
   - Hero split: `Admissions open · Demo` peach badge, `Welcome to School Three`, `Parent & Staff Login →` + `Apply for Admission`, 4 feature tiles (`Nursery – Class 12`, `English Medium`, `Co-educational`, `Sections A – G`), Right school card w/ Director & Principal rows.
   - Below fold: `ABOUT US` (`A place to learn, grow and belong`) w/ Director/Principal bio cards, `WHY SCHOOL THREE` (`Everything a child needs to thrive`).
2. **Superadmin Dashboard (`IMG-03`):**
   - `Welcome back, Super 👋` + 5 horizontal KPI cards (`Active students`, `Left school`, `Teachers`, `Collected`, `Outstanding`) + `Quick actions` 3-col card grid (8 visible tiles; 9th bottom-right `[OBSCURED]`).
3. **Students Directory (`IMG-04`):**
   - Header toolbars: Row 1 (`Import`, `Export CSV`, `JSON`, `Export PDF`, `Promote Class`, `Undo Services`, `Bulk add`); Row 2 (`Give class access`, `Update roll numbers`, `+ Add Student`).
   - 3-row filter strip (`search`, `session`, `class`, `status`, `transport`, `category`, `gender`, `bus`, `stop`, `mode`, `sub-category`, `admissions`).
   - Table w/ stacked Parent Name + Phone, pill statuses (`Active` / `Left` + date), conditional row icons (TC + Undo Left appear on Left rows).
4. **Collect Fee & Modals (`IMG-06`, `IMG-07`):**
   - Student ledger w/ `Show dues up to` dropdown, `Add charge`, `Generate Fee`, `Collect payment`, monthly cards w/ `Pay this month` & `% Concession`.
   - Collect Payment modal: FIFO spread helper text, `Mode` (`UPI (scan QR)` w/ `SCHOOL_UPI_VPA` missing banner), `UTR`, `Note`, backdatable `Payment Date`, `Record & Get Receipt`.
   - Success modal: emerald header, `TOTAL COLLECTED`, `Receipt No`, `View Slip`, `Print Receipt`, `No mobile` notice.
5. **Half-A4 Fee Receipt (`/receipt/:id` — `IMG-08`, `IMG-25`):**
   - `Print Receipt (A4 Half-Page)` button; `148mm max height` top-half A4 design; dark `FEE RECEIPT` pill; `STUDENT & BILL DETAILS` left + `AMOUNT PAID` emerald box & `SETTLEMENT BREAKDOWN` (`↳ Month ₹Amount`) right + `Balance Due`; **QR code** + `AUTHORIZED SIGNATORY`.
6. **Fee Setup (`IMG-09`, `IMG-10`):**
   - Left `Fee Heads` card (add input + blue `+`, 3 rule checkboxes, head list w/ `Optional` badge). Right `Fee Structures` card (`Update Transport Fees`, `Bulk setup`, `+ New Structure`, cards w/ `Edit` & trash).
   - `Edit Fee Structure` modal: `Name`, `Class`, `Academic Year`, live `Total`, stacked fee item cards w/ `Spread /12`, `Concession Only (New Adms)`, computed `(₹xxx/mo)` blue hint (`Math.ceil`).
7. **Exams, Report Cards & 2-Up Admit Cards (`IMG-11`–`IMG-13`):**
   - Header controls: `Academic year`, `Select class`, `Admit cards`, `Print results`.
   - Report Card: `Progress Report`, `PASS` badge, `Subject | Max | Pass | Marks | Result`, `Total` + `%`, `Class rank: X of Y`, 3 signs (`Class Teacher`, `Principal`, `Parent / Guardian`).
   - Admit Card: 2 cards stacked per A4 page, `Subject | Date | Day | Time`, instructions footer, 2 signs (`Class Teacher`, `Principal`), background checkbox list w/ amber due badges.
8. **Substitution / Cover (`IMG-14`):**
   - `← Timetable`, date nav (`< Prev`, date, `Next >`, `Today`, date input), `Teacher absent today:` dropdown, `Free teachers by period` rows (`Period 1`…`8`) w/ emerald free-teacher pills & right count (`4 free`).
9. **Detailed Analytics & Profit / Loss (`IMG-15`–`IMG-18`):**
   - 3 scope tabs (`From – To Range`, `Specific Month`, `Upto Month (Cumulative)`), `FROM`/`TO`, `Session`, `Refresh`, `Export PDF Report`, `Operating Guide (PDF)`, Print icon.
   - Active scope banner (`Collection Rate: 40%`), 3 hero KPI cards (`TOTAL INFLOW`, `TOTAL OUTFLOW`, green `NET OPERATING PROFIT / LOSS`), 3 progress-bar cards (`Tuition & Facility`, `Transport Bus Fee`, `Extra Charges`), Gross/Concessions/Net strip, Month-by-Month table w/ `TOTAL SCOPE` footer.
   - `Recharts` grouped Bar Chart (`Monthly Revenue vs Expense Progression`) + Donut Chart (`Expenditure Breakdown`).
   - 6 bottom tabs (`Profit & Loss Statement`, `Tuition & Facility, Transport`, `All Fee Heads Menu`, `Store Sales (Tie/Belt/Books)`, `Staff & Teacher Salaries`, `Operational Expenses`).
10. **Teacher Portal (`/teacher` — `IMG-19`):**
    - Clean light header (`S3 School Three / Hi, Anil`, `? मदद`, `Logout`), centered column (`Class 3 · Section A`), 7 horizontal pill tabs (`Attendance`, `Homework`, `Students`, `Conduct`, `Results`, `Timetable`, `Messages`), searchable student card list (`18/18`) w/ Edit pencil & red Report-to-Office person-minus icons.
11. **Parent Portal (`/portal` — `IMG-20`–`24`, `IMG-26`, `IMG-27`):**
    - Light header (`Parent Portal`, `Hi, Nikhil Kumar`, `Logout`).
    - Hero: Blue `Total amount due` card + white `Children` count card.
    - Collapsible `Good to know` box (counter payment guidance — no Razorpay button!).
    - Stacked sections: **`Fee Dues`** (paginated `1–4 of 12`), **`Daily Homework & Diary`** (purple left accent), **`Attendance & Conduct`** (monthly chips + 4 `/10` pills: `Studies`, `Dress`, `Discipline`, `Hygiene`), **`Exam Results`** (`Overall rank`, `Report card` btn, `Pass`/`Fail`, `Rank X/Y`), **`Exam Schedule`**, **`Payment History`** (`Receipt` btn → `/receipt/:id`).
