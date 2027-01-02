# School ERP — Functional Guide (Hinglish)

> **Ye guide kiske liye hai?** Har us insaan ke liye jo ye website **use** karega — school owner, principal, office staff, teacher, parent — aur us developer / tester ke liye jo poora app chala ke dekhna chahta hai.
> Technical shabd kam se kam rakhe gaye hain. Jahan button ya menu ka naam aata hai, wo **bold** mein bilkul waise hi likha hai jaise screen par dikhta hai (English mein).
>
> **Status:** Phase 0–7 tak jo bana hai, uska guide. Jo cheezein abhi nahi bani (Phase 8–9), wo [section 30](#30-abhi-kya-nahi-bana) mein likhi hain.
> Install / run karna ho to pehle [SETUP_GUIDE.md](SETUP_GUIDE.md) padho. Test data ke liye [sample-data/](sample-data/) folder hai ([section 2](#2-sample-data-ke-saath-shuru-karo)).

---

## Vishay soochi (Contents)

1. [Bada picture — system kya hai](#1-bada-picture--system-kya-hai)
2. [Sample data ke saath shuru karo](#2-sample-data-ke-saath-shuru-karo)
3. [School ki public website aur Apply for Admission](#3-school-ki-public-website-aur-apply-for-admission)
4. [Login, password, sign out, मदद button](#4-login-password-sign-out-मदद-button)
5. [Platform console (company ka admin)](#5-platform-console-company-ka-admin)
6. [School console — screen kaisi dikhti hai](#6-school-console--screen-kaisi-dikhti-hai)
7. [Dashboard](#7-dashboard)
8. [Settings (har tab)](#8-settings-har-tab)
9. [Subjects](#9-subjects)
10. [Teachers aur Staff](#10-teachers-aur-staff)
11. [Office Logins (Principal / Director)](#11-office-logins-principal--director)
12. [Transport](#12-transport)
13. [Admissions (website se aayi applications)](#13-admissions-website-se-aayi-applications)
14. [Students](#14-students)
15. [Promote Class aur Undo Services](#15-promote-class-aur-undo-services)
16. [Recycle Bin](#16-recycle-bin)
17. [Fee Setup](#17-fee-setup)
18. [Fee Generation](#18-fee-generation)
19. [Collect Fee — student ka fee khaata](#19-collect-fee--student-ka-fee-khaata)
20. [Receipts aur QR verification](#20-receipts-aur-qr-verification)
21. [Reports aur Detailed Concessions](#21-reports-aur-detailed-concessions)
22. [Online payment — Razorpay (test mode)](#22-online-payment--razorpay-test-mode)
23. [Attendance](#23-attendance)
24. [Timetable aur Substitution](#24-timetable-aur-substitution)
25. [Exams & Results](#25-exams--results)
26. [Homework aur Conduct](#26-homework-aur-conduct)
27. [Teacher Portal](#27-teacher-portal)
28. [Parent / Student Portal](#28-parent--student-portal)
29. [Saal bhar ka calendar — kab kya karna hai](#29-saal-bhar-ka-calendar--kab-kya-karna-hai)
30. [Abhi kya nahi bana](#30-abhi-kya-nahi-bana)
31. [Common problems (FAQ)](#31-common-problems-faq)
32. [Shabdkosh (Glossary)](#32-shabdkosh-glossary)

---

## 1. Bada picture — system kya hai

### 1.1 Ek line mein
Ye ek **online School ERP** hai: school ke students, fees, attendance, exams, timetable aur parents ka kaam ek jagah. Ek hi website par **kai schools** chal sakte hain, aur har school ka data **alag tijori (alag database)** mein rehta hai — ek school kabhi dusre school ka data nahi dekh sakta.

### 1.2 Teen darwaze (3 alag hisse)

| Hissa | Address (local par) | Kaun use karta hai |
|---|---|---|
| **Platform console** | `http://platform.localhost:5173` | Software company ka admin — naye schools jodta hai, band (suspend) karta hai |
| **School website + console** | `http://<school>.localhost:5173` (jaise `sunrise.localhost`) | School ka owner, principal, office staff |
| **Portals** | Usi school address par login karke | Teacher (`/teacher`), Parent / Student (`/portal`) |

Har school ka apna "web address" (slug) hota hai, jaise `sunrise`. Wahi address school ki website bhi hai aur login page bhi.

### 1.3 Kaun kaun (Roles)

| Role | Screen par naam | Kya kar sakta hai |
|---|---|---|
| Platform Super Admin | — | Sirf platform console: schools banana / suspend / activate |
| **School Super Admin** (Owner) | Owner | School ka sab kuch + Office Logins, Recycle Bin (restore), Result rules, Payment Gateway, refunds |
| **School Admin** (Principal / Director / Office) | Office login | Roz ka sara kaam: students, fees, attendance, exams, timetable… (kuch owner-only cheezein nahi) |
| **Teacher** | Teacher | Sirf Teacher Portal: apni class ki attendance, homework, conduct, marks, apna timetable |
| **Parent** | Parent | Parent Portal: apne bachchon ki fees (online pay bhi), attendance, homework, results… |
| **Student** | Student | Parent Portal jaisa hi, par sirf khud ka aur fees ke bina |

> **Rule:** Jo cheez aapke role ki nahi hai, wo menu mein dikhti hi nahi; aur agar koi link se seedha khole to bhi server mana kar deta hai.

### 1.4 Ek school ka poora safar (shuru se aakhir tak)

```
School banaya (platform)  →  Owner ka pehla login  →  Settings (session, classes, subjects)
   →  Teachers/Staff  →  Transport  →  Fee Setup  →  Students (add / import / admissions se)
   →  Parent & Teacher logins  →  Fee Generation (har mahine ke bills)
   →  Roz: Collect Fee, Attendance, Homework
   →  Beech mein: Timetable, Exams → Marks → Publish → Report cards
   →  Saal ke end: naya session → Promote Class (galti ho to Undo)
```

### 1.5 Kuch baatein jo poore app par laagu hain
- **Session (academic year)** April se March tak (school chahe to start month badal sakta hai). Har cheez kisi session ki hoti hai.
- **Paisa** hamesha ₹ mein dikhta hai; andar paise (paise = ₹ × 100) mein save hota hai taaki kabhi gol-mol na ho.
- **Samay** — sab tareekhein India time (IST) ke hisaab se.
- **Kuch delete nahi hota chupke se.** Galti sudhaarne ke liye *Undo*, *Void*, *Reverse*, *Cancel*, *Recycle Bin* jaise raaste hain, aur har ek mein **reason** likhna padta hai. Important kaam ka record (audit) rakha jaata hai.
- **Lock:** Jis bill par payment ho chuki ho, ya jo result publish ho chuka ho, wo seedha badla nahi ja sakta. Pehle payment void / result unpublish karna padta hai.

---

## 2. Sample data ke saath shuru karo

Folder [sample-data/](sample-data/) mein do files hain:

| File | Kya hai |
|---|---|
| [Sunrise-School-Sample-Data.xlsx](sample-data/Sunrise-School-Sample-Data.xlsx) | Ek nakli school **"Sunrise Public School"** ka poora data, 16 sheets mein — classes, subjects, 21 teachers/staff, transport, fee setup, settings, 156 students, holidays, timetable, exams + marks, homework, payment examples, logins, admission forms, aur **test checklist** |
| [students-import.csv](sample-data/students-import.csv) | Wahi 156 students, app ke **Import** format mein — seedha upload karo |

> Sab data **fake** hai (naam, mobile, email). Kisi number par message / call / paisa mat bhejna.
> App Excel (.xlsx) seedha upload nahi karta — students ke liye **CSV** file use hoti hai. Isliye CSV alag se di gayi hai. Excel ko khud CSV mein save karke mat bhejna: Excel tareekh aur mobile number ka format badal deta hai.

### 2.1 Kis order mein data daalna hai
Excel ki pehli sheet **"0 Shuru Karein"** mein 21 steps ka order hai. Short mein:

1. School + owner login banao (SETUP_GUIDE Part D) — slug `sunrise`, owner `owner@sunrise.test`.
2. **Settings → Academic setup**: session 2026 add karo, classes paste karo (Nursery … Class 10, sections A, B), Academic rules (final class Class 10, start April).
3. **Settings → Branding & website**: Short code `SPS` (isse admission number `SPS-2026-0001` jaisa banta hai) — students se pehle.
4. **Subjects** (10), **Teachers / Staff** (21), class teachers assign karo.
5. **Office Logins** (Principal), **Transport** (3 bus, 8 stoppage, 2 mode).
6. **Fee Setup** (6 heads, 5 class groups), **Settings → Fee policies / Payments / Results**.
7. **Students → Import** → `students-import.csv` → **Check file** → **Import** → har section mein roll numbers.
8. **Give class access** (parents), teachers ko **Give access**.
9. **Holidays**, **Timetable** (Class 1-A, 5-A, 8-A), **Fee Generation** (April 2026 – January 2027, due day 10).
10. Fir **Collect Fee**, **Attendance**, **Exams**, portals — sheet **"15 Test Checklist"** ke 41 tests ek-ek karke karo.

> Ye poora data ek baar asli app mein automatic test se daala gaya hai: 156 students import, 144 timetable periods, holidays, exams + marks + publish, fee generation (1,560 bills) aur parent logins — sab bina error ke chale.

---

## 3. School ki public website aur Apply for Admission

### 3.1 School website (`/`)
- Koi bhi bina login ke khol sakta hai: `http://sunrise.localhost:5173`.
- Isme dikhta hai: school ka naam, logo, rang (colour), tagline, "About", "Why us" points, leadership (principal / director ke naam), fees ke baare mein note, phone / email / address.
- Ye sab **Settings → Branding & website** se aata hai (section 8.1).
- Upar **Login** aur **Apply for Admission** ke buttons.

### 3.2 Apply for Admission (`/apply`)
Parent ghar baithe form bharta hai:

| Field | Zaroori? | Rule |
|---|---|---|
| Student's full name | Haan | 2–120 akshar |
| Class applying for | Haan | jaise "Class 3" |
| Date of birth | Nahi | aaj se pehle ki |
| Gender | Nahi | Prefer not to say / Male / Female / Other |
| Previous school | Nahi | |
| Parent / guardian name | Haan | |
| Mobile number | Haan | 10 digit Indian mobile (6/7/8/9 se shuru) |
| Email, Address, Message for the school | Nahi | |

- **Submit application** dabao → "Application submitted" + **application number** (jaise `APP-2027-00001`).
- Form tabhi khulta hai jab school ne **admissions open** rakha ho; warna "Admissions are currently closed" dikhta hai.
- Spam se bachaav: ek hi internet connection se ek ghante mein 5 se zyada form nahi.
- Application school ke console mein **Admissions** menu mein pahunch jaati hai (section 13).

---

## 4. Login, password, sign out, मदद button

### 4.1 Login (`/login`)
- **Staff / owner / principal** → email se login.
- **Teacher aur Parent** → mobile number se login.
- Login ke baad har role apni jagah pahunchta hai: staff → Dashboard, teacher → Teacher Portal, parent/student → Parent Portal.

### 4.2 Pehla login — password badalna zaroori
- Naya account hamesha **temporary password** ke saath banta hai.
- Pehli baar login karte hi **Change password** page aata hai; naya password banaye bina aage nahi badh sakte.
- Password: kam se kam **10 akshar**, **letters + digits** dono.

### 4.3 Galat password
- **5 baar galat** password → account **15 minute ke liye lock**.
- Message jaan-boojh kar generic hota hai ("invalid credentials") taaki koi andaza na laga sake ki account hai ya nahi.
- Password bhool gaye? Abhi "forgot password" nahi hai. Staff ka password **Owner** reset karta hai (Office Logins); teacher / parent ka password office reset karta hai; owner ka platform support.

### 4.4 Sign out
- Upar daayein kone mein **Sign out** (→ icon). Sign out karte hi us browser ka session khatam.

### 4.5 मदद (Help) button
- Console ke upar **मदद** button: jis page par ho, us page ka chhota explanation khulta hai.

---

## 5. Platform console (company ka admin)

Address: `http://platform.localhost:5173` — sirf **Platform Super Admin** (terminal se `npm run platform:create-admin -w server` se banta hai).

### 5.1 Schools list
- Tabs: **All / Active / Suspended / Archived**, search ("Search name or address").
- Har school ka naam, address, database naam, status, onboarding date.

### 5.2 Naya school jodna — **Onboard school**
1. **School name** (zaroori), **Web address** (slug — chhote English akshar, digits, hyphen; 3–30; jaise `sunrise`).
2. **Office email / Office phone** (optional).
3. **Owner (School Super Admin) name** aur **Owner email (login)**.
4. Save → app school ka **alag database** banata hai, default settings daalta hai, aur owner ka account banata hai.
5. **Temporary password sirf ek baar dikhta hai** — **Copy details** dabake owner ko de do. Owner pehle login par naya password banayega.

> Terminal se bhi ban sakta hai: `npm run tenant:create -w server -- --slug sunrise --name "Sunrise Public School" --admin-name "Rajesh Agarwal" --admin-email owner@sunrise.test` (SETUP_GUIDE Part D).

### 5.3 Suspend / Activate
- **Suspend** → reason likho → **Suspend school**. Turant us school ki website, saare logins aur API band. **Data safe rehta hai.**
- **Activate school** se wapas chalu.

---

## 6. School console — screen kaisi dikhti hai

- **Baayein menu (sidebar)**: saare modules. Mobile par **☰ (Open menu)** se khulta hai.
- **Upar**: school ka naam, **मदद**, aapke naam ke initials, **Sign out**.
- Kuch menu items **sirf Owner** ko dikhte hain: **Office Logins**, **Recycle Bin**, **Audit Log**, **Backup & Restore**.
- Kuch menu items abhi **"planned"** hain (Analytics, Advanced Analytics, WhatsApp, Audit Log, Store & Sales, Salaries, Expenses, Messages, Backup & Restore). Inhe kholne par likha aata hai "This module is planned for Phase …" — ye abhi kaam nahi karte (section 30).

---

## 7. Dashboard

- Login ke baad pehla page.
- Abhi dikhata hai: **admission applications ke counts** (New / Contacted / Approved / Rejected).
- **Quick actions**: *Review admission applications*, *Manage office logins* (owner), *Update school branding & website*.
- Fee collection / students ke bade charts Phase 8 (Analytics) mein aayenge.

---

## 8. Settings (har tab)

Menu → **Settings**. Tabs: **Branding & website · Academic setup · Fee policies · Payments · Results · Payment Gateway**.
Kuch tabs / fields sirf **Owner** badal sakta hai; principal ko wo "sirf dekhne" ke liye dikhte hain.

### 8.1 Branding & website (owner badalta hai)
- **School name, Short code** (jaise `SPS` — admission number ka prefix bhi yahi banta hai), **Primary colour**, **Tagline**, **Logo URL** (https link).
- Leadership: **Role, Name, Short bio** (jaise Principal — Dr. Meenakshi Iyer).
- **Phone, Email, Address**.
- Website ke hisse: **About — heading / text**, **Why us — heading** + points (**Title, Description**), **Fees — note**.
- **Admissions open (shows the badge and accepts online applications)** — tick hatao to `/apply` form band.
- Save karte hi public website turant badal jaati hai.

### 8.2 Academic setup
Teen hisse:

**(a) Academic sessions**
- **Session starting in year** = 2026 → **Add session** → "2026-27" ban jaata hai.
- Pehla session apne aap "current" ban jaata hai. Agle saal 2027 add karke **Make current** (promotion ke time).
- Do session ki tareekhein overlap nahi ho sakti.
- *"No sessions yet. Add the running session first."* — bina session ke students / fees kuch nahi chalega.

**(b) Academic rules** (owner)
- **This school teaches up to** = aakhri class (jaise Class 10). Is class ke students promotion par "Passed out" hote hain.
- **Session starts in** = April (month).
- **Save rules**.

**(c) Classes & sections**
- **Class names (one per line, lowest first)** — ek line mein ek class, chhoti class pehle (Nursery, LKG, UKG, Class 1 …). Yahi order promotion ka order hai.
- **Sections for each** — jaise A, B.
- Baad mein: class ka naam badalna, upar-neeche karna (order), class / section band (deactivate) karna, nayi section jodna.
- Har section ke saamne **Class teacher** chuno (ek teacher). Class teacher hi us section ki attendance leta hai aur conduct rate karta hai.
- Final class ko deactivate nahi kar sakte.

### 8.3 Fee policies
- **Late fee**: on/off, **Late fee per day (₹)**, **Grace days**, **Maximum late fee per bill (₹)** (on karne par maximum zaroori hai).
  - Example: due 10 tareekh, grace 5 din, ₹10/din, max ₹200 → 16 tareekh se ₹10 roz, ₹200 par ruk jaata hai.
  - Late fee bill par *dikhaya* jaata hai; payment ke din jo bana wo receipt par **freeze** ho jaata hai.
- **Mid-session admission** (beech saal mein aaya bachcha) — **School default**:
  - *Full annual* — poore session ke bills (April se).
  - *Remaining months* — admission ke mahine se.
  - *Prorated* — admission wale mahine ka sirf bache dinon ka paisa.
  - Kisi ek fee head ke liye alag rule bhi de sakte ho (**Choose head**).

### 8.4 Payments
- **School UPI ID** (jaise `school@okaxis`) aur **Name shown on the QR** — Collect Fee mein UPI QR isi se banta hai.
- **Receipts → Prefix** (1–8 letters/digits, jaise `SPS`) — receipt number `SPS-00001` jaisa.

### 8.5 Results (sirf owner)
- **Overall pass percentage** (default 33).
- **Every subject must also be passed** — tick ho to ek bhi subject mein pass marks se kam = Fail, chahe total achha ho.
- **Grades (optional)** — **Add grade**: **From %** + **Grade** (jaise A1 from 91). Khaali chhodo to sirf Pass / Fail + % dikhega.
- **Save result rules**. Exams publish karne se pehle set kar lo.

### 8.6 Payment Gateway (sirf owner) — section 22 dekho.

---

## 9. Subjects

Menu → **Subjects**.
- **Subject name** + **Code** (optional, jaise `MATH`) → **Add subject**.
- **Edit** se naam / code badlo — purane timetable aur exams isi subject ko use karte rahte hain.
- Subject band (inactive) bhi kar sakte ho.
- Subjects ki zaroorat: **Timetable** aur **Exams** mein.

---

## 10. Teachers aur Staff

Menu → **Teachers** (padhane wale) aur **Staff** (non-teaching: accountant, clerk, driver…). Dono ek jaise hain.

### 10.1 Add teacher / Add staff member
| Field | Note |
|---|---|
| Full name | zaroori |
| Type | Teaching / Non-teaching |
| Employee code | optional (jaise SPS-T001) |
| Designation | jaise PGT Mathematics |
| Mobile number | teacher ke login ke liye zaroori |
| Email, Gender, Joining date, Address | optional |
| Monthly salary (₹) | record ke liye (Salaries module Phase 8 mein) |

- Search, Edit, **Deactivate / Activate**.

### 10.2 Teacher ko login dena — **Give access**
1. Teachers list mein teacher ke saamne **Give access**.
2. Password do (ya temporary). Login id = teacher ka **mobile number**.
3. Teacher pehli baar login karke apna password banata hai ("Password change pending" badge tab tak).
4. Baad mein **Reset login** (naya password) ya access hata sakte ho.

### 10.3 Teacher kya dekh sakta hai — isse tay hota hai
- **Class teacher** (Settings → Academic setup mein section ke saamne) → us section ki attendance, conduct, saare subjects ke marks / homework.
- **Subject teacher** → jis section + subject ke liye uska **Timetable** mein period hai, sirf wahi marks / homework.

---

## 11. Office Logins (Principal / Director)

Menu → **Office Logins** (sirf owner ko dikhta hai).
1. **Create login** → **Full name**, **Email**, **Mobile number** (optional; diya to mobile se bhi login).
2. Password: **Generate a temporary password (recommended)** ya **Set it myself**.
3. Temporary password **sirf ek baar** dikhta hai → **Copy password**.
4. List mein: status, last sign-in, "Password change pending", "Locked".
5. **Reset** (naya password), **Deactivate / Activate**.
- Ye sab "School Admin" role ke account hote hain. Owner ka account yahan se nahi badalta.

---

## 12. Transport

Menu → **Transport**. Order: **Buses → Stoppages → Modes of transport**.
- **Buses**: Bus number, Registration no., Driver name, Driver mobile, Seats.
- **Stoppages**: Stoppage name, **Bus** (ya No bus), **Monthly fee (₹)** — yahi us stoppage ke bachche ka transport fee.
- **Modes of transport**: jaise School Bus, School Van.
- Student ko transport dena: Students → student → **Edit details** → **Uses school transport** tick → Mode, Bus, Stoppage, Monthly fee (stoppage ka fee apne aap aata hai, badal bhi sakte ho).
- Fee badhani ho to **Fee Setup → Update Transport Fees** (section 17.4).

---

## 13. Admissions (website se aayi applications)

Menu → **Admissions**.
- Status tabs + search (naam, application no., phone).
- Application kholo → poori detail + **History**.
- **Update status**:
  - New → **Contacted / Approved / Rejected**
  - Contacted → Approved / Rejected
  - Rejected → Contacted (dobara baat)
  - **Rejected** ke liye **Note** zaroori.
- **Admit as student** (Approved application par): class, section, gender, baaki details bharo → **Create student record** → student ban jaata hai aur application usse jud jaati hai.
- Do log ek saath same application badlein to dusre ko "refresh karke dobara try karo" aata hai (galat overwrite nahi hota).

---

## 14. Students

Menu → **Students**. Sabse bada module.

### 14.1 List aur filters
- Filters: class, section, status (Active / Left / Passed out / All), gender, category, transport, bus, stoppage, search (naam / admission no. / mobile).
- Upar summary: Boys, Girls, Total.
- Toolbar: **Import**, **Export CSV**, **JSON**, **Export PDF**, **Bulk add**, aur **Promote Class**, **Undo Services**, **Give class access**, **ID cards**.

### 14.2 Ek student add karna (form)
- **Student**: First name*, Last name, Gender*, Date of birth, Category (General / OBC / SC / ST / EWS / Other), Sub-category, **Admission number** (khaali = app khud banata hai, jaise `SPS-2026-0001`), Admission date, **Previous session dues (₹)** (purane school / software ka baaki), Roll number, Address.
- **Parent / guardian**: Guardian name*, Mobile number*, Email, Father, Mother.
- **Transport**: Uses school transport → Mode, Bus, Stoppage, Monthly fee.
- Class + section zaroori; student **current session** mein judta hai.

### 14.3 Bulk add (form mein ek saath kai)
- Class + section chuno → table: First name*, Last name, Gender*, Guardian*, Mobile*, Roll.
- 3 rows se shuru, **Add row** se 200 tak. Khaali rows ignore.

### 14.4 Import (CSV / JSON file se)
1. **Import** → **Download CSV template** (columns: admissionNo, rollNo, firstName, lastName, gender, dob, category, subCategory, class, section, guardianName, fatherName, motherName, guardianPhone, guardianEmail, address, admissionDate, previousDues).
2. File bharo. Gender: M/F/Male/Female/Boy/Girl; Date: `YYYY-MM-DD` ya `DD-MM-YYYY`; class/section ke **naam** wahi jo app mein hain.
3. File chuno → **Check file** — kuch save nahi hota, sirf galtiyan (row, field, problem) dikhti hain.
4. 0 errors → **Import**. Ek file mein max **1000** students.
5. **All-or-nothing**: ek bhi row galat ho to ek bhi student save nahi hota — pehle theek karo.
- Sample: [students-import.csv](sample-data/students-import.csv) (156 students).

### 14.5 Export
- **Export CSV / JSON** — wahi columns jo import mein, to edit karke wapas import kar sakte ho.
- **Export PDF** — printable list (boys / girls total ke saath). Max 5000 students per export.

### 14.6 Student detail page
Student kholne par:
- Sab jaankari + **Academic history** (har session mein kaunsi class, roll, result).
- **Edit details** — naam, parent, transport, dues wagairah.
- **Change class / roll no.** — isi session mein section / roll badlo.
- **Parent login** — access dena / password reset / access hatana.
- **Left school**, certificates, **Reported to office** (agar teacher ne report kiya).

### 14.7 Roll numbers
- Section ke roll numbers apne aap: naam ke order se ya admission number ke order se. Jo bachche chhod gaye unka number kisi aur ko nahi milta.

### 14.8 Parent login — **Give class access**
1. Class + section chuno.
2. **One common password for the class** (sab parents ka ek password) ya **A separate password for each family** (har family ka alag).
3. **Create logins** → list: **Mobile (login)**, **Parent**, **Children**, **Temporary password** — **Print** kar lo, ye sirf abhi dikhta hai.
- **Ek mobile = ek parent login.** Do bhai-behen ka same mobile ho to ek hi login mein dono bachche (Child picker).
- Agar mobile kisi staff ka hai to wo skip hota hai (clash se bachaav).
- Ek-ek student ke liye: detail page → **Give access / Reset parent password / Remove access**.

### 14.9 Report to office (teacher → office)
- Teacher apne portal se kisi bachche ko "report" karta hai (jaise details galat hain). Office ko student par **Reported to office** dikhta hai → **Resolve report** (*What was done?* likho).

### 14.10 School chhodna, TC, Bonafide
- **Mark left** → Leaving date, Reason, (chahe to) **Issue transfer certificate (TC) now**. Status "Left".
- **Undo left** — galti se left kiya to wapas.
- **Issue TC** → Conduct, Remarks → **Print**. Ek samay par ek hi valid TC; **Cancel certificate** karke naya bana sakte ho.
- **Bonafide** → Purpose → Print.
- **Certificates** list: sab certificates, Print / Cancel.

### 14.11 Delete (Recycle Bin mein)
- **Delete** → *Why delete this student?* (reason zaroori) → student **Recycle Bin** mein chala jaata hai (pakka delete nahi). Owner restore kar sakta hai (section 16).

### 14.12 ID cards
- **ID cards / Print ID cards** → Cards for **Students** (class/section) ya **Staff** (All / Teachers / Non-teaching) → Sides **Front + Back / Front only** → **Open print preview** → 10 card per A4.
- Photo abhi nahi hai (initials dikhte hain) — file upload baad mein.

---

## 15. Promote Class aur Undo Services

### 15.1 Promotion (saal ke end mein)
1. Pehle **Settings → Academic setup** mein **agla session** (jaise 2027) add karo.
2. Students → **Promote Class** → **From session** (2026-27) → **To session** (2027-28) → class + section chuno.
3. Har student ke liye: **Promote** (agli class, section chuno), **Retain** (wahi class dobara), ya final class mein **Passed out**.
4. Confirm → sab students naye session mein, purana record "Academic history" mein safe.

### 15.2 Undo Services (galti se promotion ho gaya)
- Students → **Undo Services** → promotions ki list → **Undo** → **Reason** (kam se kam 3 akshar) → **Undo promotion**.
- Students wapas purani class mein.
- **Kab Undo nahi hoga ("UNDO_BLOCKED")**: agar naye session mein in students ke saath kuch ho chuka ho — jaise fee bills / payment, attendance, marks, ya koi aur promotion. App batata hai kaun sa kaam rok raha hai. Pehle wo hatao (jaise fee generation undo), fir promotion undo.

---

## 16. Recycle Bin

Menu → **Recycle Bin** (sirf owner).
- Delete kiye gaye students (reason ke saath).
- **Restore** → student wapas. Agar uska admission number ab kisi aur ke paas hai to **New admission no.** dena padega.

---

## 17. Fee Setup

Menu → **Fee Setup**. Do hisse: **Fee heads** aur **Fee structures**.

### 17.1 Fee heads (fees ke "prakaar")
**New fee head** → naam (jaise Tuition Fee) + tick boxes:
| Tick | Matlab | Example |
|---|---|---|
| *Optional service* | Sirf unko jo service lete hain | Transport Fee |
| *Spread across 12 months* | Saal ka amount 12 barabar hisson mein har mahine | Exam Fee ₹1,800/saal → ₹150/mahina |
| *Concession-only for new admissions* | Ye charge nahi, **chhoot** hai — sirf naye admission ko | New Admission Concession 10% |
- Pehle **Tuition** banao (*"No fee heads yet. Add Tuition first."*).

### 17.2 Fee structure (har class kitna dega)
- **New Structure** → **Class**, **Session** → items: head + amount.
  - Normal head: **₹ per month**.
  - Spread head: **₹ per year** (app mahine mein baant deta hai; pehle mahine mein bache hue rupaye).
  - Transport head: **Fallback ₹/month** (asli fee student ke stoppage se).
  - Concession head: **Percentage of charges** ya **Fixed amount**.
- Neeche **Monthly total** dikhta hai.
- **Bulk setup** — ek hi structure kai classes par ek saath (overwrite option).
- **Edit** / delete.

### 17.3 Concession kisko milta hai (important)
- App **"new admission"** usko maanta hai jo **system mein pehli baar isi session mein add hua**.
- Isliye **pehli baar software shuru karte waqt jitne bhi students import / add hote hain, sab "new" maane jaate hain** — admission date purani ho tab bhi. Pehle session mein concession head structure mein daaloge to sab ko chhoot mil jayegi.
- Sahi tareeka: pehle saal concession mat daalo; agle session (promotion ke baad) structure mein daalo — tab sirf naye aaye bachchon ko milega.

### 17.4 Update Transport Fees
- Transport fee badhani ho (jaise ₹800 → ₹900): **Old fee (₹ / month)** → **New fee (₹ / month)** → pehle preview (dry run, kuch save nahi), fir apply. Jin students ka transport fee abhi purani fee hai un sab ka ek saath update; chaho to stoppages ki default fee bhi.

---

## 18. Fee Generation

Menu → **Fee Generation**. Isi se har student ke **mahine ke bills (invoice)** bante hain.

1. **Session**, **From month**, **To month** (jaise April 2026 → January 2027), **Due day of each month** (1–28, jaise 10), **Classes** (khaali = saari).
2. **Preview** (kuch save nahi hota): kitne students, kitne bills, kitne pehle se bane hain, total amount, aur jis class ka structure nahi hai uski warning.
3. **Generate fees** → bills ban jaate hain.

**Rules:**
- **Dobara chalaane se duplicate nahi banta** — jis student-mahine ka bill pehle se hai wo "already billed" mein gina jaata hai.
- Bill banne par structure ka amount bill mein **copy** ho jaata hai; baad mein structure badlo to purane bill nahi badalte.
- **Previous session dues** pehle bill mein line ban kar jud jaate hain.
- Advance credit wale student ke naye bills apne aap us credit se settle ho jaate hain.
- Bade school mein 500-500 ke hisse mein likha jaata hai; beech mein ruk jaaye to list mein "Incomplete" dikhta hai — **Undo** karke dobara chalao.

**Undo generation:** **Generations / Earlier generations** list → **Undo** → **Reason** → us batch ke bills cancel (record rehta hai).
- Jis bill par **payment** ya hath se diya **concession / write-off** hai wo batch undo nahi hota ("UNDO_BLOCKED") — pehle payment void karo.

---

## 19. Collect Fee — student ka fee khaata

Menu → **Collect Fee**.

### 19.1 Student dhoondo
- **Find a student**: naam, parent ka naam, admission no., ya mobile; Class / Section filter → **Search** → **Open**.

### 19.2 Student ka fee page
- Har mahine ka bill: mahina, **Paid / Partial / Unpaid**, due date, due amount, late fee.
- **Show dues up to** — kis mahine tak ka due dekhna / lena hai.
- Buttons: **Collect payment**, **Add charge**, **Generate Fee** (sirf is student ke liye), **Regenerate fees**, aur har bill par **Write off / %**, **Cancel bill**, **Pay this month**.
- Neeche **Payments** history — har payment ke saath **Void**, **Refund** (online), **Cheque cleared**, **Bounced**.

### 19.3 Payment lena — **Collect payment**
1. **Amount (₹)** — default = chune hue mahine tak ka due (advance credit ghata ke).
2. **Mode**: **Cash / UPI / Cheque**.
   - UPI: screen par school ka **UPI QR** (Settings → Payments ki UPI ID se) — parent scan karke pay kare; **UPI reference / UTR (optional)** likho.
   - Cheque: **Cheque no.**, **Bank**, **Cheque date**. *Cheque clear hone tak bills par nahi lagta.*
3. **Note (optional)**, **Payment date** (aaj ya pichhli tareekh — back-dated entry).
4. Save → **Total collected** + **Print receipt / View slip**.

**Payment kaise lagta hai (FIFO):** sabse **purana bill pehle** clear hota hai, fir agla… chune hue mahine tak. **Zyada paisa** diya to wo **Advance credit** ban jaata hai (wallet), jo agle bills mein apne aap use hota hai.
**Double click se do baar payment nahi hota** — app har payment ko ek unique key se pehchaanta hai.
**Late fee** payment ke din ka jo bana wo bill par freeze ho jaata hai.

### 19.4 Cheque
- **Cheque cleared** → **Clearance date** → ab bills paid.
- **Bounced** → bills par koi asar nahi (kyunki kabhi lage hi nahi the).

### 19.5 Void (galat payment ko radd karna)
- Payment ke saath **Void** → reason → payment "VOID", receipt "VOID", bills wapas pehle jaise, wallet bhi theek.
- Ek bill par kai payment hon to **sabse nayi pehle** void hoti hai.
- Jo advance credit aage use ho chuka ho wo void ko rok deta hai.
- Online (Razorpay) payment staff void nahi kar sakta — uska **Refund** hota hai (section 22).

### 19.6 Add charge (extra charge)
- **Charge for** (jaise Tie / Belt), **Amount (₹)**, **Fee head (optional)**, **Note** → alag "EXTRA" bill banta hai (monthly bills ko nahi chhedta).

### 19.7 Write off / Concession (ek bill par chhoot)
- Bill par **Write off / %** → **Type**: *Write off dues* ya *Concession* → **How much**: *Whole balance* / *Fixed amount (₹)* / *Percentage* → **Reason**.
- Sirf bache hue balance tak. **Reverse concession** se wapas (reason ke saath).
- Sab **Detailed Concessions** page par dikhte hain.

### 19.8 Cancel bill / Regenerate fees
- **Cancel bill** → reason — sirf jab us par payment na ho ("Has a payment: void the payment to change this bill" / **Locked**).
- **Regenerate fees** (ek student): From month, To month, **Leave out these fee heads** (jaise transport band kiya) → Preview → jin mahinon mein payment hai wo **chhod diye jaate hain** (locked), baaki naye sire se.

---

## 20. Receipts aur QR verification

- Har payment par **receipt** turant: number `PREFIX-00001` (har session mein 1 se), **Half-A4 PDF**, school ka naam, student, mahine, amount, mode, balance, aur **QR code**.
- Receipt **kabhi badalti nahi** — sirf "VOID" ho sakti hai.
- **QR scan** (ya `/verify/...` link) → public page jo batata hai: receipt number, date, amount, mode, school ka naam aur valid / void. **Koi personal detail nahi** (naam / mobile nahi). Nakli receipt pakadne ke liye.

---

## 21. Reports aur Detailed Concessions

Menu → **Reports**.

| Report | Kya dikhata hai | Filters |
|---|---|---|
| **Payments** | Har payment: receipt, student, mode, amount, status; upar **Totals** — Total collected, Cash, UPI, Cheque, Online (Razorpay), Advance credit used | From / To date, Mode, Status (Paid / Voided / Cheque pending / Bounced / Refunded), Class, Receipt no. from–to, Sort, Search; **Download PDF** |
| **Defaulters** | Jin students par **Dues up to** chune mahine tak baaki hai: Due, Late fee so far, Total payable; **Class totals** | Dues up to, Class, Section; PDF |
| **Items sold** | Student ke fees mein alag se jode gaye one-off charges (tie, belt, registration…) — kaun sa item kitna bika / kitna paisa aaya | From / To date |
| **Online payments** | Received online, Orders waiting, Orders expired, **Paid but not booked** (dhyaan dene wale), Refunds | — |

Menu → **Detailed Concessions**: saare concessions aur write-offs — kisko, kitna, kyun, kisne, reverse hua ya nahi.

---

## 22. Online payment — Razorpay (test mode)

> Abhi **sirf TEST mode** — asli paisa nahi katta. Setup steps [SETUP_GUIDE.md](SETUP_GUIDE.md) ke "Optional: Razorpay" section mein.

**Owner (Settings → Payment Gateway):**
1. **Connect with Razorpay** (jab company ka OAuth ho) ya test keys paste karo: **Key Id**, **Key Secret**, **Account Id**, **Webhook secret** → **Connect with test keys**.
2. **Let parents pay fees online** — tick.
3. **Check pending payments now** — jo payment Razorpay par hui par app tak nahi pahunchi use dhoondta hai (ye har kuch minute apne aap bhi chalta hai).
4. **Disconnect Razorpay** — online payment band, keys bhool jaata hai.
- Har school ka apna Razorpay account — paisa seedha school ke account mein. Live keys (`rzp_live_`) mana hain.

**Parent:** Parent Portal → **Fees & receipts** → bachcha → **Pay online** → Razorpay window (test card `4111 1111 1111 1111`, ya UPI `success@razorpay`) → paid → receipt turant.
- Amount **server tay karta hai** (browser nahi) — koi chhed-chhaad nahi kar sakta.

**Refund (sirf owner):** payment ke saath **Refund** → poora refund → bills wapas due. Razorpay jawab na de to "pending" rehta hai aur app baad mein khud check karta hai.

---

## 23. Attendance

Menu → **Attendance** (office) — teacher apne portal se. Tabs: **Students · Register · Staff · Holidays**.

### 23.1 Students (roll call)
1. **Class**, **Section**, **Date** chuno.
2. Har bachche ke saamne **P** (present) / **A** (absent). **Mark all present** se sab P, fir absent walon ko A.
3. Upar count: present, absent, not marked.
4. **Save attendance** → "Attendance saved."

**Rules:**
- **Sunday** hamesha band.
- **Holiday** wale din band (poore school ki ya us class ki).
- **Aage ki tareekh** nahi.
- **Teacher** sirf **pichhle 7 din** tak badal sakta hai; office poore session mein.
- Attendance **class teacher** leta hai (ya office).
- Bachcha section badle to uski purani attendance uske saath rehti hai.

### 23.2 Register
- Class, Section, **Month** → table: har din ka **P / A / S (Sunday) / H (Holiday)**, total P, A aur **%**. Upar "working days".
- **Download PDF** — printable monthly register.

### 23.3 Staff
- **Date** → har staff: **Present / Absent / Leave** → **Save attendance**.
- Teacher absent mark karoge to **Substitution** mein uske periods "Needs cover" dikhte hain.

### 23.4 Holidays
- **Holiday** (naam), **From**, **To (optional)**, classes (kuch na chuno = poora school) → **Add holiday**. Remove bhi.
- Jis din attendance le li gayi ho us din holiday **nahi** lagti (pehle wo attendance hatani padegi).

---

## 24. Timetable aur Substitution

Menu → **Timetable**. Tabs: **Class timetable · Teacher timetable · Substitution**.

### 24.1 Class timetable
1. Class + Section → hafte ka grid: **Monday–Saturday × 8 periods**.
2. Kisi period par click → **Subject**, **Teacher** → **Save** (ya **Clear period**).
3. **Clash guard:** ek teacher ek period mein do jagah nahi ho sakta — error aata hai. (Do log ek saath save karein tab bhi database rok deta hai.)
- Timetable se hi tay hota hai ki kaun teacher kis section ka subject teacher hai (marks / homework access).

### 24.2 Teacher timetable
- **Choose teacher** → uska poora hafta + **Cover duties** (substitution).

### 24.3 Substitution (kisi teacher ki chhutti par)
1. Pehle **Attendance → Staff** mein teacher ko Absent / Leave mark karo.
2. **Substitution** → **Date** → **Cover plan**: har period jahan teacher absent hai → **Needs cover**, saath mein **Free teachers** (us period mein khaali, absent nahi, pehle se cover nahi kar rahe; unke cover count ke saath).
3. **Assign cover…** → free teacher chuno. **Remove** se hatao.
- Us period ka subject / teacher timetable mein badal diya to aage ke cover apne aap hat jaate hain.

---

## 25. Exams & Results

Menu → **Exams & Results**. Pehle **Settings → Results** mein pass rule set kar lo (section 8.5).

### 25.1 Exam banana — **New exam**
- **Class**, **Exam name** (jaise Half Yearly), **Type** (Unit test / Half yearly / Annual / Other).
- **Subjects**: har row — Subject, **Max**, **Pass**, **Date**, **From**, **To** (time). **Add subject** se aur.
- **Instructions for the admit card (optional)**.
- **Create exam** → status "Draft".

### 25.2 Marks entry
- Exam kholo → **Marks entry** → **Section**, **Subject** → har student ke marks (max tak, ek decimal tak) ya **Absent** tick → **Save marks**.
- Sirf badli hui rows save hoti hain. Class teacher saare subjects; subject teacher sirf apna (timetable se); office sab.

### 25.3 Results
- Har student: subject marks, **Total**, **%**, **Result** (**Pass / Fail / Incomplete**), grade (agar set hai), **Rank** (section mein aur class mein).
- Rank "competition" tareeke se: 1, 2, 2, 4 (barabar marks = barabar rank).
- Incomplete = kisi subject ke marks nahi bhare.

### 25.4 Publish
- **Publish results** — tabhi chalega jab **saare** marks bhare hon; warna error mein batata hai kis student ke marks baaki hain.
- Publish ke baad **marks aur exam lock** — koi nahi badal sakta.
- Publish ke beech mein koi marks save kar de to publish ruk jaata hai ("dobara check karke publish karo") — purane marks kabhi publish nahi hote.
- Publish hote hi parents ko Parent Portal mein result + report card dikhta hai.
- **Unpublish** → *Why are the results being unpublished?* (reason zaroori) → fir marks sudhaaro → dobara publish.
- **Delete** sirf draft exam ka.

### 25.5 Print — Admit cards aur Report cards
- **Print** tab → **Section** (All sections bhi) → **Show fees due up to** (mahina).
- List mein jin par dues hai unke saath due badge ("No dues" warna). **Untick** karke kisi ko chhod sakte ho (jaise defaulters ko admit card na dena).
- **Admit cards (PDF)** — ek A4 par 2: date sheet, instructions, signatures.
- **Report cards (PDF)** — sirf **publish ke baad**; har student ek page: subject marks, total, %, Pass / Fail, grade, section + class rank, 3 signatures. Jiske marks incomplete hain uska card nahi banta.

---

## 26. Homework aur Conduct

Ye dono **Teacher Portal** se hote hain (office ke console mein inki screen nahi hai).

### 26.1 Homework
- **Subject** (sirf wahi jo teacher padha sakta hai), **Title**, **Instructions**, **Due date** → **Post homework**.
- Class teacher kisi bhi subject ka, subject teacher sirf apne subject ka.
- Hatana: jisne diya wo, class teacher, ya office.
- Parent Portal mein dikhta hai; due date nikal jaaye to "Past due".

### 26.2 Conduct (hafte ka vyavhaar)
- Sirf **class teacher**. **Week of** (Monday–Saturday ka hafta) → har student ke 4 score **0–10**: padhai (studies), dress, discipline, hygiene + **Remarks** → **Save conduct**.
- Us hafte ko dobara save karo to purana update hota hai (duplicate nahi).
- Parent ko average ke saath dikhta hai.

---

## 27. Teacher Portal

Teacher mobile number se login → `/teacher`.
- Upar **Class and section** picker — sirf wahi sections jahan wo class teacher ya subject teacher hai.
- Tabs:
  - **Attendance** — roll call + register (sirf class teacher; subject teacher ko "only the class teacher…" message).
  - **Homework** — post / remove.
  - **Students** — apni class ke bachche; kisi ko **Report to office**.
  - **Conduct** — sirf class teacher.
  - **Results** — **Exam results**: apni class ke exams ke marks entry + results.
  - **Timetable** — **My timetable** + **Cover duties**.
- Koi class nahi to: "Nothing to show until you have a class."
- Teacher console (office wala) nahi khol sakta.
- Messages (parents / staff se chat) Phase 8 mein.

---

## 28. Parent / Student Portal

Parent mobile number se login → `/portal`.
- Upar **Child** picker (ek se zyada bachche ho to).
- Bachche ka card: naam, class, aur **fees kitna due hai** + link jo **Fees & receipts** page (`/portal/fees`) kholta hai: saare bills, payments, receipt PDF, aur **Pay online** (agar school ne chalu kiya).
- Tabs:
  - **Attendance** — **Month** chuno → har din, aur session ka %.
  - **Homework** — saara homework, "Past due" ke saath.
  - **Conduct** — hafte ke scores + average.
  - **Results** — sirf **published** results: marks, %, Pass / Fail, rank + **Report card (PDF)**.
  - **Exam schedule** — aane wale papers ki date sheet.
  - **Timetable** — bachche ki class ka timetable.
- Parent sirf **apne** bachche dekh sakta hai — kisi aur ka link khole to "not found".
- **Student login**: wahi portal, sirf khud ka data, fees wala link nahi. (Abhi app se student login banane ka button nahi hai.)

---

## 29. Saal bhar ka calendar — kab kya karna hai

| Kab | Kya |
|---|---|
| **Pehli baar (setup)** | Session, classes, subjects, teachers, class teachers, transport, fee heads + structure, fee policies, UPI, result rule, students import, parent / teacher logins |
| **Session ke shuru (April)** | Holidays daalo, timetable banao, Fee Generation (poore saal ka ya 2-3 mahine ka) |
| **Roz** | Attendance (teacher), Collect Fee (office), homework (teacher) |
| **Har hafte** | Conduct (class teacher), staff attendance + substitution |
| **Har mahine** | Defaulters report, cheques clear / bounce, Reports → Payments PDF |
| **Exam ke time** | Exam banao → admit cards (dues check karke) → marks → publish → report cards |
| **Naya admission** | Website application → Admissions → Admit as student (ya seedha Add student) → uske bills (Generate Fee) → parent login |
| **Bachcha school chhode** | Mark left → TC |
| **Session ke end (March)** | Agla session add → Promote Class → (galti ho to Undo Services) → naye session ka fee structure → Make current |

---

## 30. Abhi kya nahi bana

Ye menu mein dikhte hain par **"planned"** hain:
- **Phase 8**: Analytics, Advanced Analytics (P&L), Store & Sales, Salaries, Expenses, WhatsApp (receipts / reminders, test number), email, Messages (chat + announcements), Audit Log screen.
- **Phase 9**: Backup & Restore, mobile app jaisa (PWA), security / performance review.
- **Phase 10**: Asli internet par deployment (AWS) — approval ke baad.

Abhi ki kuch seemayein (known limits):
- Forgot password (khud se reset) nahi — office / owner reset karta hai.
- Student / staff ki photo upload nahi (ID card par initials).
- Student login banane ka button nahi.
- Concession rule: software shuru karte waqt ke pehle session mein saare students "new admission" maane jaate hain (section 17.3).
- Razorpay sirf test mode.

---

## 31. Common problems (FAQ)

| Problem | Kya karein |
|---|---|
| "No sessions yet" / students add nahi ho rahe | Settings → Academic setup → session add karo |
| Import mein "Unknown class" | CSV mein class ka naam bilkul app jaisa likho (jaise `Class 1`, `Nursery`) |
| Import mein "Enter a valid 10-digit mobile number" | Mobile 10 digit, 6/7/8/9 se shuru |
| Import mein ek error par kuch save nahi hua | Ye sahi hai (all-or-nothing). Sab rows theek karke dobara |
| Fee Generation: "missing structure" | Us class ka Fee Structure banao |
| Fee Generation undo nahi ho raha | Us batch ke kisi bill par payment hai — pehle payment Void karo |
| Bill cancel nahi ho raha ("Locked") | Us par payment hai — pehle Void |
| Cheque ka paisa bill par nahi dikha | Payments mein **Cheque cleared** karo |
| Promotion undo nahi ho raha | Naye session mein in students ke bills / attendance / marks hain — pehle wo hatao |
| Attendance ka button band | Sunday / holiday / future date, ya teacher ke liye 7 din se purani |
| Holiday add nahi ho rahi | Us din attendance ho chuki hai |
| Timetable mein error | Wo teacher us period mein kahin aur hai (clash) |
| Publish nahi ho raha | Kisi student ke marks baaki — error mein naam hai |
| Marks edit nahi ho rahe | Result publish hai — Unpublish (reason) |
| Report card nahi ban raha | Pehle publish karo; incomplete students ka card nahi banta |
| Parent ko bachcha nahi dikh raha | Student ka guardian mobile = parent ka login mobile ho; warna Give access dobara |
| Teacher ko section nahi dikh raha | Class teacher assign karo ya timetable mein us section ka period do |
| Account locked | 15 minute ruko, ya office se password reset |
| Online payment ka option nahi | Owner: Settings → Payment Gateway → connect + "Let parents pay fees online" |

---

## 32. Shabdkosh (Glossary)

| Shabd | Matlab |
|---|---|
| Session / Academic year | Padhai ka saal, jaise 2026-27 (April–March) |
| Slug / Web address | School ka chhota naam jo address mein aata hai (`sunrise`) |
| Tenant | Ek school (apne alag database ke saath) |
| Fee head | Fee ka prakaar (Tuition, Exam, Transport…) |
| Fee structure | Kis class ka kaun sa head kitne ka |
| Invoice / Bill | Ek student ka ek mahine ka fee bill |
| FIFO | "First in, first out" — purana bill pehle clear |
| Advance credit | Zyada diya hua paisa, jo agle bills mein lagta hai |
| Void | Galat payment radd karna (record rehta hai) |
| Write-off | Baaki paisa maaf karna |
| Concession | Chhoot |
| Defaulter | Jiska due baaki hai |
| Idempotent | Ek hi kaam do baar ho jaaye to bhi nateeja ek hi baar |
| Publish / Unpublish | Result parents ko dikhana / wapas lena |
| Clash | Ek teacher ek period mein do jagah |
| Cover / Substitution | Absent teacher ki jagah doosra teacher |
| Dry run / Preview / Check file | Sirf dekhna, kuch save nahi |
| Undo Services | Promotion ko wapas lena |
| Audit | Kisne kab kya kiya uska record |

---

**Version history**

| Date | Badlav |
|---|---|
| 2027-01-02 | Pehla version — Phase 0–7 ke saare modules; sample data (Sunrise Public School) ke saath |
