# 05 — Roles & Permissions (Resolved)

Resolves the `SUPERADMIN` naming conflict (finding H-01) and Parent/Student auth (H-04).

## Role catalogue

| Role | Lives in | Description |
|---|---|---|
| `PLATFORM_SUPER_ADMIN` | `erp_platform.platform_admins` | SaaS operator. Onboards/suspends schools, sees platform audit, approves destructive restores. **No access to school operational data via the school UI.** |
| `SCHOOL_SUPER_ADMIN` | tenant `users` | School owner/management ("Superadmin" in the video). Full school control incl. Office Logins, Recycle Bin, Backup, Audit Log, Razorpay connection. |
| `SCHOOL_ADMIN` | tenant `users` | Director/Principal created via **Office Login**. Operational control; no Office Logins, Recycle Bin, Backup/Restore, payment-gateway configuration. |
| `TEACHER` | tenant `users` (+ `staff`) | Assigned sections only. |
| `PARENT` | tenant `users` | Guardian phone login; linked to 1..n children. Only role that can pay online. |
| `STUDENT` | tenant `users` | Optional read-only login for the student's own data. |

Non-teaching staff have no login (as in the video).

## Permission matrix (✔ full, R read, S scoped, — none)

| Capability | PLATFORM | SCH_SUPER | SCH_ADMIN | TEACHER | PARENT | STUDENT |
|---|---|---|---|---|---|---|
| Onboard / suspend schools | ✔ | — | — | — | — | — |
| School settings & branding | — | ✔ | R | — | — | — |
| Razorpay / WhatsApp connection | — | ✔ | — | — | — | — |
| Office Logins (create admins) | — | ✔ | — | — | — | — |
| Give Access (students/teachers) | — | ✔ | ✔ | — | — | — |
| Students CRUD/import/export | — | ✔ | ✔ | S (R + Report to Office) | — | — |
| Promotion / Undo | — | ✔ | ✔ | — | — | — |
| Mark Left / TC / Bonafide / ID cards | — | ✔ | ✔ | — | — | — |
| Recycle Bin restore | — | ✔ | — | — | — | — |
| Fee setup / generation | — | ✔ | ✔ | — | — | — |
| Collect fee / write-off / extra charge | — | ✔ | ✔ | — | — | — |
| Void payment | — | ✔ | ✔ (reason mandatory) | — | — | — |
| Refund (online) | — | ✔ | — | — | — | — |
| Reports / defaulters / analytics / P&L | — | ✔ | ✔ | — | — | — |
| Attendance | — | ✔ | ✔ | S (assigned sections) | R own children | R self |
| Exams / marks | — | ✔ | ✔ | S (edit when unpublished) | R own children | R self |
| Timetable / substitution | — | ✔ | ✔ | R own | R children | R self |
| Homework / conduct | — | ✔ | ✔ | S write | R | R |
| Store / salaries / expenses | — | ✔ | ✔ | — | — | — |
| Staff chat & announcements | — | ✔ | ✔ | ✔ | — (403) | — (403) |
| Audit log | platform audit | ✔ | — | — | — | — |
| Backup download | — | ✔ | — | — | — | — |
| Restore "Bring back deleted" | — | ✔ | — | — | — | — |
| Restore "Replace everything" | approve | request | — | — | — | — |
| Pay fees online (Razorpay) | — | — | — | — | ✔ (when enabled) | — |

*Restore approval split is a recommendation pending Q-04.*

## Enforcement rules

1. Route guard: `requireRole(...)`.
2. Ownership guard: teacher → `sections.classTeacherId` or timetable assignment; parent → `users.linkedStudentIds`; student → `users.studentId`.
3. Tenant guard precedes both (token `tid` must equal host tenant).
4. Platform tokens (`aud=platform`) are rejected by all tenant routes.
