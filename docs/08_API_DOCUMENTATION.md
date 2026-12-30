# 08 — REST API & WebSocket Documentation (v3.0 — Transcript & Screenshot Verified)

**Base URL:** `/api/v1`  
**Auth:** HttpOnly JWT Cookies (`access_token`, `refresh_token`)  
**Standard Envelope:** `{ success, message, data, meta? }` | `{ success: false, error: { code, message, details? } }`

---

## 1. Public Website & Admissions
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/public/school-info` | Public | School name, logo, About, Contact, open classes |
| `POST` | `/public/admissions` | Public (Rate-limited) | Submit **Apply for Admission** form |
| `GET` | `/admissions` | `SUPERADMIN`, `ADMIN` | List public admission applications |
| `PATCH` | `/admissions/:id` | `SUPERADMIN`, `ADMIN` | Update status (`CONTACTED`/`APPROVED`/`REJECTED`) or convert to Student |

## 2. Auth, Office Login & Give Access
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/auth/login` | Public (Rate-limited) | Unified Email or Phone + Password login |
| `POST` | `/auth/refresh` | Refresh Cookie | Rotate refresh & access tokens |
| `POST` | `/auth/logout` | Authenticated | Clear cookies & revoke refresh token |
| `GET` | `/auth/me` | Authenticated | Current user, role, `enableRazorpayUi` & settings |
| `POST` | `/office-logins` | `SUPERADMIN` | Create Admin / Principal login (`name, email, phone?, password`) |
| `GET` | `/office-logins` | `SUPERADMIN` | List Admin/Superadmin accounts |
| `POST` | `/access/students/bulk` | `SUPERADMIN`, `ADMIN` | **Give Access** — shared class password or individual passwords |
| `POST` | `/access/students/:studentId` | `SUPERADMIN`, `ADMIN` | Provision single student/parent login |
| `POST` | `/access/teachers/:staffId` | `SUPERADMIN`, `ADMIN` | Provision teacher phone/email login |

## 3. Students, Import/Export, Promotion, TC, Recycle Bin, Bonafide & ID Cards
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/students` | Admin, Teacher (scoped) | Filter by `search`, `session`, `classId`, `sectionId`, `status`, `gender`, `category` (incl. `EWS`, `GENERAL`, `OBC`, `SC`, `ST`), `subCategory`, `isNewAdmission`, `usesTransport`, `busId`, `stoppageId`, `transportMode`, `teacherFlagged` |
| `POST` | `/students` | `SUPERADMIN`, `ADMIN` | Create student |
| `POST` | `/students/update-roll-numbers` | `SUPERADMIN`, `ADMIN` | Bulk re-assign / sync roll numbers (`Update roll numbers` button verified in `IMG-04`) |
| `POST` | `/students/undo-services` | `SUPERADMIN`, `ADMIN` | Revert recent bulk student service changes (`Undo Services` button verified in `IMG-04`; exact scope pending clarification) |
| `POST` | `/students/bulk` | `SUPERADMIN`, `ADMIN` | **Bulk Add** multiple students |
| `POST` | `/students/import` | `SUPERADMIN`, `ADMIN` | Import **JSON or CSV** file |
| `GET` | `/students/export` | `SUPERADMIN`, `ADMIN` | `?format=csv\|json\|pdf` (PDF includes Boys/Girls/Total summary) |
| `GET` | `/students/:id` | Scoped | Full profile (includes **PTM Quick View** performance/conduct/timetable) |
| `PATCH` | `/students/:id` | `SUPERADMIN`, `ADMIN` | Edit details including transport, bus no, stoppage, prev dues |
| `POST` | `/students/:id/report-to-office` | `TEACHER` | Flag student with note for Admin review |
| `POST` | `/students/:id/mark-left` | `SUPERADMIN`, `ADMIN` | Mark left (`leftDate`, `reason`) & generate TC snapshot |
| `POST` | `/students/:id/undo-left` | `SUPERADMIN`, `ADMIN` | Revert accidental Mark as Left |
| `DELETE` | `/students/:id` | `SUPERADMIN`, `ADMIN` | Soft delete → moves to **Recycle Bin** |
| `GET` | `/recycle-bin/students` | `SUPERADMIN` | List soft-deleted students |
| `POST` | `/recycle-bin/students/:id/restore` | `SUPERADMIN` | **Restore** deleted student |
| `POST` | `/promotions/run` | `SUPERADMIN`, `ADMIN` | Promote class/section (`maxClass` → `PASSED_OUT`, `retainedIds[]`) |
| `POST` | `/promotions/:batchId/undo` | `SUPERADMIN`, `ADMIN` | **Undo** promotion batch |
| `GET` | `/certificates/tc/:studentId/pdf` | `SUPERADMIN`, `ADMIN` | Stream printable **TC** (`?remarks=&wipeDues=`) |
| `GET` | `/certificates/bonafide/:studentId/pdf` | `SUPERADMIN` | Stream **Bonafide Certificate** (`?purpose=`) |
| `POST` | `/id-cards/preview-pdf` | `SUPERADMIN` | Bulk/single **Student & Teacher ID Cards** (`frontOnly: bool`) |

## 4. Transport, Subjects, Teachers & Staff
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET/POST/PATCH` | `/transport/buses` | `SUPERADMIN`, `ADMIN` | Manage buses |
| `GET/POST/PATCH` | `/transport/stoppages` | `SUPERADMIN`, `ADMIN` | Manage stoppages & modes |
| `GET/POST/PATCH/DELETE` | `/subjects` | Admin (write), Auth (read) | Subject master CRUD |
| `GET/POST/PATCH` | `/teachers`, `/staff` | `SUPERADMIN`, `ADMIN` | Teachers & non-teaching staff directories |

## 5. Fee Setup, Fee Generation, Extra Charges, Collection & Receipts
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET/POST/PATCH/DELETE` | `/fees/heads` | `SUPERADMIN`, `ADMIN` | Custom fee heads (optional, spread-by-12, new-admission concession) |
| `GET/POST/PUT` | `/fees/structures` | `SUPERADMIN`, `ADMIN` | Class-wise & **Bulk Setup** fee structures |
| `POST` | `/fees/transport/bulk-update` | `SUPERADMIN`, `ADMIN` | Bulk change transport fee (`{ oldFee, newFee }` or selected routes) |
| `POST` | `/fees/generate` | `SUPERADMIN`, `ADMIN` | Batch **Single/Multi-Month** generation (`bulkWrite` optimized) |
| `POST` | `/fees/generate/student` | `SUPERADMIN`, `ADMIN` | **Single-student regeneration** (`excludedFeeHeadIds[]`) |
| `POST` | `/fees/generate/:batchId/undo` | `SUPERADMIN`, `ADMIN` | **Undo** last fee generation batch |
| `POST` | `/fees/extra-charges` | `SUPERADMIN`, `ADMIN` | Add ad-hoc charge (`Tie/Belt`, `Registration`, `Admission`) |
| `POST` | `/fees/write-off` | `SUPERADMIN`, `ADMIN` | Write off student dues → recorded in `concessions` |
| `GET` | `/fees/invoices` | Scoped | Student/class invoices + lock flag + **Advance Credit** |
| `POST` | `/payments/collect` | `SUPERADMIN`, `ADMIN` | Collect Cash/Cheque/UPI (`amount`, `utrReference`, `note`, backdate `paymentDate`); FIFO oldest-first settlement & auto-credits overpayment surplus |
| `GET` | `/payments/upi-qr/:studentId` | `SUPERADMIN`, `ADMIN` | Build dynamic `upi://pay` URI using `SCHOOL_UPI_VPA` from server `.env` (verified in `IMG-05`) |
| `POST` | `/payments/:id/void` | `SUPERADMIN`, `ADMIN` | **Void** payment → stamps `VOIDED`, unlocks & restores invoice balance |
| `GET` | `/receipts/:id/pdf` | Scoped | Stream **Half-A4 Printable PDF Receipt** (`148mm` max height, FIFO settlement breakdown, QR verification code) |
| `POST` | `/payments/razorpay/order` | Parent/Student *(if enabled)* | Server-authoritative Razorpay order (`ENABLE_RAZORPAY_UI` gated) |
| `POST` | `/payments/razorpay/verify` | Parent/Student *(if enabled)* | HMAC-SHA256 verification + reconciliation |
| `POST` | `/webhooks/razorpay` | Raw-body HMAC | Idempotent async webhook capture |

## 6. Reports, WhatsApp Cloud API & Defaulters
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/reports/payments` | `SUPERADMIN`, `ADMIN` | Filter `dateFrom/To`, `mode`, `classId`, `receiptFrom/To` (`100–200`), `sort=date\|serial`, `search` |
| `GET` | `/reports/payments/pdf` | `SUPERADMIN`, `ADMIN` | Export **Collection Report PDF** |
| `GET` | `/reports/items-sold` | `SUPERADMIN`, `ADMIN` | Store items & admission/ad-hoc charge sales report |
| `GET` | `/reports/concessions` | `SUPERADMIN`, `ADMIN` | **Detailed Concession Report** (includes write-offs) |
| `GET` | `/reports/defaulters` | `SUPERADMIN`, `ADMIN` | Class-wise defaulters list (`?upToMonth=`) |
| `GET` | `/reports/defaulters/pdf` | `SUPERADMIN`, `ADMIN` | Export **Defaulters PDF** |
| `POST` | `/reports/defaulters/whatsapp-blast` | `SUPERADMIN`, `ADMIN` | Bulk WhatsApp reminder blast (Tier 1 quota guarded) |
| `POST` | `/reports/defaulters/email-blast` | `SUPERADMIN`, `ADMIN` | Single or **Email All** defaulters |
| `POST` | `/whatsapp/send-receipt/:receiptId` | `SUPERADMIN`, `ADMIN` | Resend WhatsApp receipt |
| `GET` | `/whatsapp/logs` | `SUPERADMIN`, `ADMIN` | Message delivery logs (`LIVE` / `SANDBOX_LOGGED`) |
| `GET/POST` | `/webhooks/whatsapp` | Meta Verify / HMAC | Cloud API verification & delivery status updates |

## 7. Attendance, Holidays & Register PDF
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/attendance/students` | Scoped | Daily roster (blocks Sundays & matching Holidays) |
| `PUT` | `/attendance/students/bulk` | Admin, Teacher (scoped) | Fast rate-limit-safe P/A upsert |
| `GET` | `/attendance/students/register-pdf` | Admin, Teacher (scoped) | Traditional `P`/`A` **Attendance Register PDF** |
| `GET/PUT` | `/attendance/staff`, `/bulk` | `SUPERADMIN`, `ADMIN` | Staff attendance + Mark All Present (+ optional biometric hook) |
| `GET/POST/DELETE` | `/holidays` | Admin/Teacher* (add), Auth (read) | Whole-school OR class-specific holidays |

## 8. Exams, Ranks, Report Cards, Admit Cards, Timetable, Homework & Conduct
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET/POST` | `/exams` | Admin (write), Scoped (read) | Exam setup w/ `finalWeightagePct` |
| `PATCH` | `/exams/:id/publish` | `SUPERADMIN`, `ADMIN` | Toggle `PUBLISHED` (locked) / `UNPUBLISHED` (editable) |
| `GET/PUT` | `/exams/:examId/marks` | Admin, Teacher (unlocked only) | Marks grid w/ auto % & grade calc |
| `GET` | `/exams/:examId/rankings` | Scoped | **1st, 2nd, 3rd** rankings (`?scope=section\|class`) |
| `POST` | `/exams/:examId/report-cards/bulk-pdf` | `SUPERADMIN`, `ADMIN` | Print selected students (`studentIds[]` after fee-due uncheck) |
| `GET` | `/students/:studentId/report-cards/merged-pdf` | Scoped | Student merged Report Cards PDF |
| `POST` | `/exams/:examId/admit-cards/bulk-pdf` | `SUPERADMIN`, `ADMIN` | **2-per-page Admit Cards** (`duesUpToMonth`, `studentIds[]`) |
| `GET/PUT` | `/timetable/class/:classId/:sectionId` | Admin (write), Scoped (read) | Period 1–8 grid (**unique teacher clash guard**) |
| `GET` | `/timetable/teacher/:teacherId` | Admin, Teacher (self) | Personal teacher schedule |
| `GET` | `/substitutions/free-teachers` | `SUPERADMIN`, `ADMIN` | List free teachers P1–P8 for absent teacher on date |
| `POST` | `/substitutions` | `SUPERADMIN`, `ADMIN` | Assign substitute cover |
| `GET/POST/DELETE` | `/homework` | Teacher/Admin (write), Student (read) | Class/subject homework |
| `GET/PUT` | `/conduct/:studentId` | Teacher/Admin (write), Scoped (read) | Weekly (`weekStartDate`) 4-metric `/10` ratings: `studiesScore`, `dressScore`, `disciplineScore`, `hygieneScore` + remarks |

## 9. Store, Salaries, Expenses, Analytics, P&L, Audit, Chat & Backup
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET/POST/PATCH` | `/store/items` | `SUPERADMIN`, `ADMIN` | Manage Diary, Tie, Belt inventory |
| `GET/POST` | `/store/sales` | `SUPERADMIN`, `ADMIN` | Record student store sale |
| `GET` | `/store/sales/pdf` | `SUPERADMIN`, `ADMIN` | Export **Store Sales PDF** |
| `GET/POST` | `/salaries`, `/salaries/bulk-pay` | `SUPERADMIN`, `ADMIN` | Teacher/staff salaries & **Bulk Pay** |
| `GET/POST/DELETE` | `/expenses` | `SUPERADMIN`, `ADMIN` | General operational expenses (fuel, functions) |
| `GET` | `/analytics/overview\|collection\|students\|services\|concessions` | `SUPERADMIN`, `ADMIN` | **5-tab Analytics** |
| `GET` | `/analytics/export-pdf` | `SUPERADMIN`, `ADMIN` | Full Analytics Report PDF |
| `GET` | `/analytics/profit-loss` | `SUPERADMIN`, `ADMIN` | **Detailed P&L** (`?mode=range\|month\|cumulative&fromMonth=&toMonth=&month=`; returns 6-tab breakdown incl. `storeSales`, Teaching vs Non-Teaching salaries & operational expenses) |
| `GET` | `/analytics/profit-loss/pdf` | `SUPERADMIN`, `ADMIN` | Export **P&L PDF** (`Operating Guide (PDF)` also served separately as static/generated guide) |
| `GET` | `/audit-logs` | `SUPERADMIN` | Immutable audit trail |
| `GET/POST` | `/chat/rooms`, `/direct`, `/group`, `/messages` | `SUPERADMIN`, `ADMIN`, `TEACHER` | **School Announcement** + staff DMs (`403` for Parent/Student) |
| `GET` | `/backup/status` | `SUPERADMIN` | Last backup, 2 AM schedule, GDrive status |
| `POST` | `/backup/download` | `SUPERADMIN` | Trigger `mongodump` & stream `.archive.gz` (+ optional GDrive sync) |
| `POST` | `/backup/restore` | `SUPERADMIN` | Upload archive + `mode=MERGE_MISSING\|REPLACE_ALL` + `confirmText=RESTORE` |

### Socket.IO Namespace: `/chat` (Staff Only — HttpOnly JWT Handshake)
- Events: `room:join`, `message:send`, `typing:start`, `typing:stop`, `message:new`, `announcement:unread`, `presence:update`.
