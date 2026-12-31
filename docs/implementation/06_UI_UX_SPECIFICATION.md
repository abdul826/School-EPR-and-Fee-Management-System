# 06 — UI/UX Specification (Corrections & SaaS Additions)

`docs/04_UI_UX_DOCUMENTATION.md` remains the visual reference (tokens, layouts). This file records corrections and multi-school additions.

## 1. Corrected screenshot mapping

Verified by opening the 27 attached PNGs (`public/assets/aistudio/`).

| File | Actual content | Original doc said |
|---|---|---|
| `SS-012-…-part1_f8452351.png` | Duplicate of Students page (`SS-04`) | IMG-05 "Collect Payment" in doc 09 ✗ |
| `SS-012-…-part2_fb2c1eb0.png` | Collect Payment modal (UPI, `SCHOOL_UPI_VPA` notice) | IMG-06 ✓ |
| `SS-012-…-part3_15fc0b3d.png` | Payment Successful modal | IMG-07 ✓ |
| `SS-023-…-part2_85dcd710.png` | Bulk report-card print (3 signatures) | doc 09 cites IMG-11 ✗ → IMG-12 |
| `SS-025-…_049253d1.png` | 2-per-page admit cards | doc 09 cites IMG-12 ✗ → IMG-13 |
| `SS-037-…-part5_b01b27a9.png` | Attendance & Conduct (4 metrics) + Exam Results | doc 09 cites IMG-22 ✗ → IMG-24 |
| `SS-037-…-part6_f13906db.png` | **Exam Schedule** | doc 02 says IMG-25 = receipt ✗ |
| `SS-037-…-part7_e894c57e.png` | **Exam Schedule (scrolled) + Payment History** | doc 02 says IMG-26 = exam schedule (partial) |
| `SS-037-…-part8_a5311b67.png` | **Standalone `/receipt/:id` page** | doc 02 says IMG-27 = payment history ✗ |

## 2. White-label branding (required)

- "School Three", "S3", "Demo", `test.schoolmix.in`, leader names are **seed/sample data only**.
- Branding comes from tenant `school_settings`: name, short code/monogram, logo, tagline, address, leadership cards, highlight chips, admissions-open badge, primary color (default `#2563EB`).
- Platform console (`platform.<base>`) uses neutral SaaS branding.

## 3. Shells

| Shell | Who | Layout |
|---|---|---|
| Public site | anonymous | navbar (`About · Why us · Fees · Contact` + `Apply for Admission`, `Register`*, `Login`), hero, about, why-us |
| Staff Console | SCH_SUPER, SCH_ADMIN | dark `#181B20` sidebar (order per doc 09 §1 + Store, Salaries, Expenses, Messages, Recycle Bin, Backup, Settings, Payment Gateway), white header with `? मदद`, user chip |
| Teacher Portal | TEACHER | light header, 7 pill tabs, mobile-first single column |
| Parent Portal | PARENT/STUDENT | light header, hero due card + children card, stacked sections, mobile-first; **Pay Online** button only when the school enabled test/live payments |
| Platform Console | PLATFORM_SUPER_ADMIN | schools list, onboarding wizard, status toggle, audit |

*`Register` redirects to `Apply for Admission` (decided Q-01). `? मदद` opens a basic contextual Help drawer (Q-10).

## 4. Non-negotiables

- Never render presenter overlays, webcams or watermarks.
- Accessible forms: labels, `aria-invalid`, error text, focus rings, keyboard navigable modals (shadcn/ui Radix primitives).
- Loading skeletons + empty states + error toasts on every data view.
- `en-IN` currency (`₹14,37,554`), amounts rendered from paise.
- Print CSS: Half-A4 receipt (≤148mm), 2-up admit cards, report cards, TC/Bonafide.
- Obscured regions (9th quick action, Net Billed card): symmetric slots, no invented content.
