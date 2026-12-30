# 01 — Complete Hinglish Video Transcript (`0:00` – `45:32`)

**Source Video URL:** `https://youtu.be/NgqRWqiO5ls`  
**Channel / Presenter:** Small Town Coder (Prashant)  
**Source File:** `/public/assets/aistudio/SchoolMAnagement_004cdc33.txt` (YouTube auto-generated Hindi captions, 353 lines)  
**Language:** Hinglish (Hindi in English script; technical terms preserved in English)  
**Integrity Note:** `[CONFIRMED-TRANSCRIPT]` — Converted accurately from the attached Hindi auto-captions into clean, structured Hinglish without inventing words. Auto-caption glitches (ASR errors like `"RT/RCT"` for React, `"JSN"` for JSON, `"bनाफाइट"` for Bonafide, `"लिफ्ट"` for Left, `"वर्स पीस"` unclear label) are explicitly flagged `[ASR-UNCERTAIN]`. Visual screen clicks are documented only where explicitly narrated or clearly implied by the presenter's narration.

---

## Segment 01 — Intro, PWA Installable Web App & Public Website (`0:00` – `1:51`)

- **Timestamps:** `0:00` – `1:51`
- **Topic:** Channel intro, Complete School ERP overview, PWA desktop/mobile installation, public landing website & Admission form
- **Hinglish Transcript:**
  Hello everyone, main Prashant hoon aur welcome to **Small Town Coder**. Maine karib 3 mahine pehle promise kiya tha LMS project laane ka, lekin phir main apne ek startup mein busy ho gaya tha — aur wahi main aapko dikhane aaya hoon. Agar aapko yeh project chahiye toh neeche comment kar dena. Agle video mein main try karunga isko dene ka, aur kaise setup karna hai, deploy karna hai, aur kaise sell karna hai — saari cheezein bataunga.
  Yeh ek **complete School ERP project** hai, aur yeh koi simple ERP nahi hai — isme bahut saare features hain. Main ek-ek karke dikhata hoon.
  Yahan yeh hamara **front home page** hai, aur ek cheez dikha doon ki ise hum **as an app** use kar rahe hain — desktop par ek app ki tarah aur mobile mein bhi bilkul app ki tarah install ho jaata hai. Maine native app nahi banaya hai — yeh **React web app** (`[ASR-UNCERTAIN: "RT/RCT"]`) hi hai jisme maine **PWA** package use kiya hai. Koi website par jaane ki zaroorat nahi padti.
  Ab yahan apne account se login karna hota hai. Main ek baar **logout** karke dikhata hoon — logout karne ke baad ek simple sa website dikhta hai jisme **About, `[ASR-UNCERTAIN: "वर्स पीस" — likely Courses/Features/Services]`, Contact, aur Apply for Admission** hai. Yahan se admission ke liye apply ho jaata hai.
- **On-Screen Actions (Narrated):** Shows installed desktop PWA window → logs out → previews public school website → clicks Login.
- **Features Demonstrated:** PWA desktop/mobile install, Public School Website, Online "Apply for Admission" form, Login/Logout.
- **Observations:** Verify exact public website navbar item between *About* and *Contact* from screenshot (`SS-002`).

---

## Segment 02 — Admin/Superadmin Dashboard Overview (`1:51` – `2:05`)

- **Timestamps:** `1:51` – `2:05`
- **Topic:** Login redirect to main Dashboard KPIs
- **Hinglish Transcript:**
  Login karte hi hum **Dashboard** par aa jaate hain. Yahan basic information dikh rahi hai: **Total Number of Students**, **kitne students left kar chuke hain**, **kitne teachers hain**, **kitna fee collected hai**, aur **kitna outstanding hai**.
- **On-Screen Actions (Narrated):** Logs in and displays overview KPI metrics.
- **Features Demonstrated:** KPI overview dashboard (`SS-003`).
- **Observations:** Exact chart widgets (`Recharts`) shown on this screen are not named verbally — verify visually from screenshot.

---

## Segment 03 — Students Module: Filters, Import/Export & PDF Reports (`2:05` – `4:18`)

- **Timestamps:** `2:05` – `4:18`
- **Topic:** Student directory, search filters, JSON/CSV import, CSV/JSON/PDF export, live school sales context
- **Hinglish Transcript:**
  Ab **Students** tab mein saare students ka data milta hai. Hum filter kar sakte hain **Name, Admission Number, Phone Number** se. Yahan **Import** ka option hai — **JSON ya CSV** (`[ASR-UNCERTAIN: "JSN"]`) se bulk data import kar sakte hain. **Export CSV** par click karte hi Excel-readable CSV file download ho jaati hai. **Export JSON** bhi diya hai.
  Uske baad **Export PDF** option hai — session aur class filter ke hisaab se PDF export kar sakte hain. Jaise **Class 1** select karke Export PDF kiya toh saare Class 1 ke students ka data export ho gaya, jisme summary aati hai: **"11 Boys, 9 Girls, Total Number of Students"** aur sabka data.
  Yeh sara dummy data hai (test account). Yeh project maine already **2 schools ko sell kar diya hai** aur wahan sahi se kaam kar raha hai. Main total 5 schools gaya tha — 2 ne le liya, 1 ne naye session (February/March) mein aane ko bola, aur 2 ke paas already running ERP hai toh beech session mein change karna sahi nahi.
- **On-Screen Actions (Narrated):** Filters students → clicks Export CSV → Export JSON → filters Class 1 → clicks Export PDF.
- **Features Demonstrated:** Student directory, multi-field search, CSV/JSON import, CSV/JSON/PDF export with gender counts.
- **Observations:** Real-world commercial proof point explains why export/PDF features are everywhere across the app.

---

## Segment 04 — Student Promotion, Retain, Undo & Bulk Add (`4:18` – `5:08`)

- **Timestamps:** `4:18` – `5:08`
- **Topic:** Academic session rollover, max class setting, retain/fail, undo promotion, bulk add
- **Hinglish Transcript:**
  Yahan **Promotion** ka option hai: school kahan tak padhata hai, jaise maine **max class 10** set kar diya — toh Class 10 ke baad promote karne par sab **Pass Out** kehlayenge. Naya session start karke class (jaise Class 1) aur section (A) select karke saare students ko Class 2 mein promote kar sakte hain. Agar kisi ko fail karna ho toh **Retain** click karke rok sakte hain. Galti se ho jaaye toh **Undo** option diya hua hai. Iske alawa **Bulk Add** aur **Import** ka option bhi hai.
- **On-Screen Actions (Narrated):** Shows Promotion modal/page with max class, class/section selector, Retain toggle, Undo, Bulk Add.
- **Features Demonstrated:** Session promotion, pass-out graduation rule, student retain, undo promotion, bulk add students.

---

## Segment 05 — Multi-Role Dashboards & "Give Access" Bulk Login Creation (`5:08` – `6:37`)

- **Timestamps:** `5:08` – `6:37`
- **Topic:** 4 core dashboard roles + bulk/individual student/parent login provisioning
- **Hinglish Transcript:**
  Isme maine **4 dashboards** banaye hain:
  1. **Superadmin** (jo abhi aap dekh rahe ho)
  2. **Admin** (Director ya Principal ke liye)
  3. **Parents / Student** (apne bachon ka data, **timetable, fees, homework, results, aur behaviour/conduct** dekh sakte hain jo teachers add karte hain)
  4. **Teacher** (baad mein dikhaya at `40:40`)
  **Give Access** kya hai? Class (jaise 1) aur Section (A) select karke main har student ke liye alag-alag password bana sakta hoon ya **poore class ke liye ek hi common password** (e.g., `@class1` style). Real schools mein ek class mein 100s of students hote hain, isliye alag password manage karna mushkil hota hai. **Create Login** karte hi saare students apne **phone number + password** se login kar sakte hain. Green badge aa jaata hai jiske paas access hai; baaki students ko individually ek click se access de sakte hain.
- **On-Screen Actions (Narrated):** Selects Class 1 Section A → sets shared password → clicks Create Login → switches filter to All Classes showing green vs inactive badges.
- **Features Demonstrated:** Role hierarchy, bulk class password provisioning, individual access creation, active login status indicator.
- **Observations:** Transcript calls the family portal "Parents" at `5:16` and logs in via a student phone number (`Ananya Kumari`) at `42:56` — confirming Parent & Student share one unified portal view in the original build.

---

## Segment 06 — Student Edit, Transport Fields, Leave/TC, Delete & Recycle Bin (`6:37` – `8:34`)

- **Timestamps:** `6:37` – `8:34`
- **Topic:** Student edit form, transport fields, Mark as Left, Transfer Certificate (TC), soft delete, Recycle Bin restore
- **Hinglish Transcript:**
  (Beech mein call aa gaya tha.) Yahan se saare students ka data **Edit** kar sakte hain — **Transport toggle, Transport Fee, Previous Session Dues, Address, Bus Number** (abhi add nahi kiya tha test record mein), **Stoppage Name, Transport Mode** (Bus ya paidal/walk etc.).
  Agar koi student school leave kar jaata hai toh **Mark as Left** par click karke **Leave Date aur Reason** daal do. Iske baad uska **Transfer Certificate (TC)** automatically ban jaata hai. Agar fee baaki hai toh TC mein dues dikhta hai — aap dues **wipe/clear** karke clean TC de sakte ho. Neeche **Remarks** field mein kuch bhi likh sakte ho jo TC par print hota hai, aur **Principal signature** ke saath print kar sakte ho. Galti se mark ho jaaye toh **Redo/Undo** option se student wapas aa jaata hai.
  Agar student ko **Delete** kar dein (galti se hi sahi), toh koi dikkat nahi — **Recycle Bin** mein jaakar **Restore** click karte hi student ka poora detail wapas aa jaata hai.
- **On-Screen Actions (Narrated):** Edits student → marks left → previews TC with dues & custom remarks → undoes → deletes student → opens Recycle Bin → clicks Restore → confirms back in Students list.
- **Features Demonstrated:** Student transport attributes, Mark as Left + Undo, auto Transfer Certificate (TC), soft delete & Recycle Bin restore.

---

## Segment 07 — WhatsApp Safety Note & Category/Gender/Stoppage Filtered PDF (`8:34` – `9:48`)

- **Timestamps:** `8:34` – `9:48`
- **Topic:** Removing real phone number for WhatsApp API safety; filtered PDF export
- **Hinglish Transcript:**
  Ab student **Ishaan Mishra** ka fee bharne se pehle main uska phone number hata deta hoon kyunki dummy data mein real number ho sakta hai aur **WhatsApp API** se message chala jayega — mera naya API hai, main nahi chahta ki ban/flag ho jaaye.
  Students list mein hum **Category, Class, Gender (Male/Female), aur Stoppage** (jaise Main Delhi, Ashok Vihar) ke hisaab se filter karke **Export PDF** nikal sakte hain. School ko jo bhi custom list chahiye, ek click mein PDF mil jaati hai.
- **Features Demonstrated:** Multi-criteria filtering + PDF export; live WhatsApp auto-send caution.

---

## Segment 08 — Fee Collection: Counter, Write-Off, UPI QR, Half-A4 Receipt & WhatsApp (`9:48` – `11:45`)

- **Timestamps:** `9:48` – `11:45`
- **Topic:** Collect Fee workflow, Write Off Dues, dynamic UPI QR, UTR, backdated payment, Half-A4 receipt print, Meta WhatsApp Cloud API Tier 1
- **Hinglish Transcript:**
  **Collect Fee** mein aakar student name (Ishaan Mishra), **parent name**, class, ya section se search kar sakte hain. Student open karne par total dues dikhte hain. Agar student ne school chhod diya hota toh **Write Off Dues** karke amount daal dete — woh **Concession** mein chala jaata hai.
  Ab payment collect karte hain (example ₹2,000): **Cash ya UPI**. Jaise hi UPI click kiya — abhi `.env` mein UPI ID nahi di hai, agar `.env` mein UPI ID set ho toh yahan exact ₹2,000 ka **UPI QR code** ban jaata hai. Payment ke baad **UTR number** daal sakte hain. **Date** aaj ka default hota hai, ya pichhli date (backdate) bhi daal sakte hain. **Record Payment** click karte hi payment save ho jaata hai.
  Uske baad **Print Receipt** — school ke demand par maine **Half-A4 size** mein banaya hai kyunki unke paas thermal billing printer nahi tha (easily thermal machine ke hisaab se bhi adjust kar sakte hain).
  Aur **WhatsApp** option mein **Meta Cloud API** use kiya hai — abhi **Tier 1** par hoon isliye **250 messages/day** limit hai (aage 2,000 tak upgrade hoga). Number nahi tha isliye send nahi hua, warna payment par automatically message chala jaata hai.
- **Features Demonstrated:** Collect Fee search, Write Off Dues (to concession), Cash & UPI QR (`.env` UPI ID), UTR input, backdated entry, Half-A4 PDF receipt, Meta WhatsApp Cloud API auto receipt.

---

## Segment 09 — Fee Setup: Custom Heads, Bulk Setup, Divide-by-12 & Transport Update (`11:45` – `13:34`)

- **Timestamps:** `11:45` – `13:34`
- **Topic:** Fee heads, optional transport, bulk class setup, annual spread/divide-by-12, new-admission concession, bulk transport fee update
- **Hinglish Transcript:**
  **Fee Setup** mein aap custom fee heads add kar sakte ho — jaise **Transport (Optional)**, **Tuition Fee, Exam Fee, Lab Fee**. **Bulk Setup** mein saare classes select karke ek saath monthly fees set kar sakte ho.
  Ek bahut kaam ka option hai: agar annual fee (jaise **₹1,200 Lab Fee**) ek saath likh do aur **"Spread / Divide by 12"** select karo toh woh apne aap **₹100/month** ban jaata hai.
  Ek aur option school ke demand par: **"Concession Only New Admission"** — system khud detect kar leta hai kaun new student hai aur kaun old, aur sirf naye admission ko discount/waiver apply karta hai.
  **Update Transport Fee** se saare students ka transport fee ek saath update ho jaata hai (jaise saare ₹800 wale routes ko ek baar mein ₹900 karna).
- **Features Demonstrated:** Custom fee heads (optional/mandatory), bulk setup, divide-by-12 spread, new-admission-only concession rule, bulk transport fee update.

---

## Segment 10 — Monthly & Multi-Month Fee Generation + Performance Optimization (`13:34` – `15:25`)

- **Timestamps:** `13:34` – `15:25`
- **Topic:** Generate Monthly Fee, multi-month range, `.env` late fee, Undo generation, high-volume optimization
- **Hinglish Transcript:**
  **Fee Generation** mein purane generation ko **Undo** karne ka option bhi hai. **Generate Monthly Fee** mein 1 month ya multi-month range (jaise **Nov 2026 se Mar 2027**) select kar sakte ho. Date ulta select hone par validation error aa jaata hai. **Due Date** set kar sakte ho — uske baad **₹10/day fine** add hota hai jo **`.env`** se configurable hai.
  Yahan dikhata hai kaunsi fee 12 mahine mein spread hui hai, plus transport/tuition. **Generate** click karte hi **hazaron students ke bills seconds mein** generate ho jaate hain. Pehle 12,000 bills (1,000 students × 12 months) generate karne mein **15 minute** lagte the — optimize karne ke baad yeh bahut fast ho gaya hai.
- **Features Demonstrated:** Single/multi-month bulk generation, date validation, configurable `.env` late fee (₹10/day default), undo fee generation, optimized batch inserts.

---

## Segment 11 — Reports, Void Payment, Advance Credit, Items Sold & Defaulters (`15:25` – `17:42`)

- **Timestamps:** `15:25` – `17:42`
- **Topic:** Payments report, Void Payment, Advance Credit auto-settlement, Receipt range PDF, Items Sold, Defaulters WhatsApp/Email blast
- **Hinglish Transcript:**
  **Reports** mein saare payments dikhte hain. **Void** karne par payment hat jaata hai aur **`VOIDED`** badge aa jaata hai. Payment breakdown (Cash, Cheque, UPI, Online, **Advance Credit**) dikhta hai.
  **Advance Credit:** Agar kisi parent ka bill ₹2,000 hai aur unhone ₹5,000 diya toh **₹3,000 Advance Credit** mein save hota hai aur agle bills mein automatically settle ho jaata hai.
  Filters mein **Date From/To, Mode, Class, Receipt Number Range (`100` to `200`), Date-wise vs Serial-wise sorting, aur direct Receipt Search** available hai. **Export PDF** se **Collection Report** ban jaati hai.
  Ek **Items Sold** tab hai (Tie, Belt, Admission Fee etc.).
  **Defaulters** section mein class-wise defaulters dekh sakte hain, PDF export kar sakte hain, aur ek button se **saare defaulters ko WhatsApp blast** (WhatsApp Business API) bhej sakte hain. **Email** aur **Email All** bhi diya hai, lekin Indian schools mein parents ka email rarely rakha jaata hai — isliye WhatsApp best hai.
- **Features Demonstrated:** Void payment, payment mode breakdown, Advance Credit wallet/auto-settle, receipt-range Collection Report PDF, Items Sold report, Defaulters list + Bulk WhatsApp + Email All + PDF.

---

## Segment 12 — Bill Lock Rule, Single-Student Regeneration, Extra Charges & Concession Report (`17:42` – `21:05`)

- **Timestamps:** `17:42` – `21:05`
- **Topic:** Transport filter, anti-tamper bill lock, single-student mid-session bus drop, ad-hoc extra charges, write-off to concessions, Admissions tab
- **Hinglish Transcript:**
  Students ko **"Using Transport"** filter se dhoondh kar (Ishaan Mishra) maine payment collect karke dikhaya. **April** ka payment hone ke baad ab April ke bill mein **koi change nahi ho sakta** jab tak payment ko **Void** na karein — kyunki paid bill edit karne se paise mein ghapla (fraud) ho sakta hai.
  Agar student **July tak bus se aaya** aur August–March bus chhod diya, toh hum **single student ke liye August–March fee regenerate** kar sakte hain aur **Transport uncheck/exclude** kar dete hain (`₹3,209` ke bajaye `₹2,109` ban jaata hai, `₹1,100` transport hat jaata hai).
  Beech session mein **extra charges** add kar sakte hain — jaise **Tie/Belt, Class 9/10 Registration Fee, Admission Charge**.
  Agar ₹3,000 **Write Off** karein toh bill paid dikhta hai aur woh amount **Reports → Detailed Concession** mein dikh jaata hai.
  Saath hi **Admissions** tab mein public website se aaye saare admission applications dikhte hain.
- **Features Demonstrated:** Anti-fraud bill lock, single-student fee regeneration excluding specific heads, ad-hoc mid-session charges, Write-Off → Detailed Concession report, Admissions queue.

---

## Segment 13 — Teachers, Staff, Biometric, Holidays, Attendance, Subjects & Transport (`21:05` – `22:58`)

- **Timestamps:** `21:05` – `22:58`
- **Topic:** Teachers login access, Staff directory, Biometric hook, Holidays (class/school), Student & Staff attendance, Subjects, Transport master
- **Hinglish Transcript:**
  **Teachers** list mein saare teachers hain — unko bhi students ki tarah ek click se login access de sakte hain. **Staff Members** list bhi hai.
  **Attendance:** Ek school mein teachers ke liye **biometric** bhi integrate kiya hai (punch hote hi auto-present).
  **Holidays:** Single-day holiday add kar sakte hain (e.g., Diwali) — **specific class (UKG, 1, 2) ya whole school**. Holiday ya **Sunday (Weekly Off)** par attendance block ho jaati hai ("No attendance today").
  Teachers/Staff ke liye **Present/Absent** ya **Mark All as Present** option hai.
  **Subjects** master timetable banane ke kaam aata hai.
  **Transport** master mein **Buses, Stoppages, aur Mode of Transport** add kar sakte hain.
- **Features Demonstrated:** Teacher login provisioning, Staff directory, Biometric sync mention (school-specific), class/school Holidays + Sunday Weekly Off block, Student/Staff attendance, Subject & Transport masters.

---

## Segment 14 — Exams, Publish/Unpublish Lock, Rankings, Bulk Report Cards & Admit Cards (`22:58` – `25:50`)

- **Timestamps:** `22:58` – `25:50`
- **Topic:** Exam results, publish lock, class/section ranks, bulk report card PDF with fee checkbox, 2-per-page Admit Cards with due-month cutoff, Exam creation
- **Hinglish Transcript:**
  **Exam & Result** mein Class 3 ka published exam dikh raha hai. **Publish** hone par result live aur locked ho jaata hai (koi chhed-chhaad nahi kar sakta). **Unpublish** karte hi teachers **Marks** edit/update kar sakte hain.
  **Results** par click karte hi **1st, 2nd, 3rd ranking** dono — **section-wise aur class-wise** — automatically nikal jaati hai.
  **Print Results / Report Cards:** Saare students ek saath print ho sakte hain. Agar kisi ka fee due hai toh checkbox **uncheck** karke uska result hold kar sakte hain.
  **Print Admit Card:** Yahan cutoff month (jaise **November tak ke dues**) select karke unpaid students ko hata sakte hain aur baaki ka admit card **ek page par 2 admit cards** ke layout mein print kar sakte hain — isme exam date/timing, instructions (*"Bring your own admit card", "Reach 15 min early", "Mobile not allowed"*), Principal & Class Teacher signatures hote hain.
  **Create Exam:** Class, subjects, max/passing marks (100), **final exam weightage**, aur exam name (Unit Test / Half Yearly / Annual) set karke exam create kar sakte hain.
- **Features Demonstrated:** Exam builder w/ weightage, Publish/Unpublish mark lock, auto section/class rank, bulk Report Cards w/ fee-hold checkbox, 2-per-page Admit Cards w/ due-month cutoff.

---

## Segment 15 — Timetable, Teacher Clash Prevention, Substitution Cover & Exam Schedule (`25:50` – `27:30`)

- **Timestamps:** `25:50` – `27:30`
- **Topic:** Class timetable with clash guard, teacher timetable, absent teacher substitution cover, exam timetable
- **Hinglish Transcript:**
  **Class Timetable:** Period-wise subject aur teacher select karte hain. Ek teacher ko Period 1 mein assign karne ke baad woh teacher doosre class ke Period 1 dropdown mein **show nahi hota** — duplicate clash prevention built-in hai! Printable hai aur Student dashboard par dikhta hai.
  **Teacher Timetable:** Har teacher apna schedule dashboard par dekh sakta hai.
  **Substitution Cover:** Agar koi teacher absent ho jaaye (jaise Anil Verma, Maths), toh system unke saare periods (e.g., 5A Period 1, 4A Period 2, 3A) dikhata hai aur har period mein **kaunse teachers free/leisure hain** (Periods 1–8) unki list dikhata hai taaki turant substitute assign kar sakein.
  **Exam Timetable:** Exam choose karke dates & timings schedule kar sakte hain.
- **Features Demonstrated:** Clash-free class timetable + print, teacher timetable, smart free-teacher Substitution Cover, exam timetable.

---

## Segment 16 — Analytics Overview & Detailed Profit & Loss Analysis (`27:30` – `31:50`)

- **Timestamps:** `27:30` – `31:50`
- **Topic:** Comprehensive financial & student analytics, PDF exports, Profit & Loss with Operating Guide
- **Hinglish Transcript:**
  **Analytics** mein multiple tabs hain:
  - **Overview:** Cash Taken, Bill Amount (vs Extra Charges), Advance Credit held, Account balance, Total Annual Bill, Concessions, Fines, Students.
  - **Collection:** Total/Net/Fixed/Final Bill, Collected, Outstanding, Tuition/Non-Transport vs Transport split, Extra Charges, Previous Year Dues vs Collected, Collection %, Voided Payments, Online vs UPI, Class-wise Outstanding.
  - **Students:** Total (130), Active, Left, New Admissions, class-wise distribution.
  - **Services (Bus):** Using vs Not Using Bus (75 vs 54), billed/collected/outstanding.
  - **Concessions & Fines** + **Export Report PDF** + **Defaulters PDF**.
  **Detailed Profit & Loss Analysis:** Isme ek built-in **Operating Guide** bhi diya hai taaki school staff samajh sake. Month range (`From` – `To`, ya single month) select karne par **Cash Inflow, Outflow (Salaries + Operational Expenses like Bus Fuel), Net Profit**, monthly invoices count, collection rate %, aur revenue heads (**Tuition, Transport, All Fee Heads, Store Sales**) dikhte hain. Iska bhi **Export PDF** available hai.
- **Features Demonstrated:** 5-tab Analytics suite, Detailed P&L with Operating Guide, monthly inflow/outflow/net profit, full PDF exports.

---

## Segment 17 — Audit Log, Office Login & Real-Time Staff Messaging (`31:50` – `34:02`)

- **Timestamps:** `31:50` – `34:02`
- **Topic:** Audit log viewer, creating Admin/Principal login, real-time side-by-side Socket.IO chat & School Announcement channel
- **Hinglish Transcript:**
  **Audit Log** mein har action record hota hai — PDF export, attendance mark, concession, fee generation, payment, void, bulk generation.
  **Office Login:** Superadmin yahan se **Principal/Director (Admin)** login create kar sakta hai (Name, Email, optional Phone, Password). Principal login karke dikhaya toh **Messages** option aa gaya!
  Side-by-side window mein **real-time messaging** demo ki: `"Hi"` likhte hi turant doosri side dikha, aur `"Diwali chhutti"` bhejne par **School Announcement** mein **unread badge `1`** aa gaya. Principal aur teachers directly interact kar sakte hain.
- **Features Demonstrated:** Immutable Audit Log UI, Office Login admin provisioning, real-time Socket.IO chat, School Announcement channel w/ unread badge.

---

## Segment 18 — Principal PTM Quick View, Conduct, Bonafide & Bulk ID Cards (`34:02` – `35:27`)

- **Timestamps:** `34:02` – `35:27`
- **Topic:** Principal student quick view (PTM), Conduct ratings, Bonafide Certificate, single/bulk Student & Teacher ID Cards
- **Hinglish Transcript:**
  Principal ke dashboard mein Parent-Teacher Meeting (PTM) ke time kisi bhi student ko open karke ek click mein **Performance (Results)**, **Conduct** (teachers hygiene/studies/dress marks dete hain), aur **Timetable** dekh sakte hain.
  Superadmin student mein **Bonafide Certificate** generate kar sakta hai (purpose live-editable & printable).
  **ID Card Generator:** Ek student ka ya saare students/teachers ka **bulk ID card** ek click mein print preview kar sakte hain — **Front-only ya Front + Back** toggle ke saath!
- **Features Demonstrated:** 1-click PTM student view, Conduct ratings, live-editable Bonafide Certificate, bulk Student/Teacher ID Card generator (front/back toggle).

---

## Segment 19 — Store & Sales, Salaries, Expenses & Recycle Bin (`35:27` – `36:11`)

- **Timestamps:** `35:27` – `36:11`
- **Topic:** School store inventory/sales, staff salaries & bulk pay, general operational expenses
- **Hinglish Transcript:**
  **Store & Sales:** **Diary, Tie, Belt** etc. manage items mein add karke student ke naam par bill bana sakte hain aur saare sales ka PDF export kar sakte hain.
  **Salaries & Expenses:** Saare teachers/staff ki salaries list + **Bulk Pay** option. **General Expenses** mein bus fuel, school functions, etc. track hote hain (yeh P&L mein automatically jud jaate hain).
- **Features Demonstrated:** Store & Sales POS/inventory + PDF, Staff Salaries + Bulk Pay, General Operational Expenses.

---

## Segment 20 — Self-Hosted MongoDB Backup, Restore & VPS Cost Breakdown (`36:11` – `40:06`)

- **Timestamps:** `36:11` – `40:06`
- **Topic:** Hostinger KVM 2 Docker MongoDB, manual/nightly 2 AM backup, in-app restore UI, dev story & costs
- **Hinglish Transcript:**
  **Backup** best feature hai. Online MongoDB free cluster sirf **512MB** deta hai jo 2–3 saal mein bhar jayega. Isliye maine **Hostinger KVM 2 VPS** (2 saal ke liye ₹22,500 — **100GB storage, 8GB RAM, 2 CPU cores, 8TB bandwidth**, 8–10 chhote schools target) par **Docker** ke andar apna MongoDB chalaya hai.
  Agar server kharab ho jaaye toh uske liye **Backup**: manual **Download Backup** (plus **Google Drive** auto-sync when connected) aur **automatic daily backup raat 2:00 baje** (`mongodump` use karke).
  **Restore UI:** Downloaded file choose karke do modes milte hain — **"Bring back deleted data"** YA **"Replace everything"** (type `"RESTORE"` to confirm; old & new DB name match karna chahiye).
  Prashant ne April se project banaya, last mein Claude Code subscription (₹22,000 cost) use kiya. Source code paid hoga deployment guide ke saath.
- **Features Demonstrated:** Docker MongoDB, `mongodump` manual download + Google Drive sync, nightly 2:00 AM automated backup, in-app 2-mode Restore UI.

---

## Segment 21 — Teacher Dashboard Walkthrough (`40:06` – `42:48`)

- **Timestamps:** `40:06` – `42:48`
- **Topic:** Teacher portal login (phone), Messages, Timetable, Results (locked), Report Student to Office, Homework, fast rate-limited Attendance + Register PDF
- **Hinglish Transcript:**
  **Teacher (Anil Verma)** ke mobile number + password se login kiya. Teacher dashboard par **Messages (School Announcement), Timetable** (mobile-friendly scroll), **Results** (published hone ki wajah se locked/read-only), aur **Students** dikhte hain.
  Teachers student ko khud "Left" mark nahi kar sakte — iske bajaye **"Report to Office"** note bhej sakte hain. Admin/Superadmin ko Students list mein banner dikh jaata hai (*"1 student reported by class teacher"*) aur student highlight ho jaata hai.
  Teachers **Holidays** dekh sakte hain aur apne timetable classes ke liye **Homework** post kar sakte hain.
  **Attendance:** Ek click par Present/Absent — piche **rate limiting** / proper handling lagi hai, jitna fast click karo crash nahi hota aur reload par saved rehta hai. Date par Holiday mark kar sakte hain aur traditional **P/A school Attendance Register PDF** export kar sakte hain!
- **Features Demonstrated:** Teacher portal, Report-to-Office flag, Homework composer, fast click attendance w/ persistence, Attendance Register PDF.

---

## Segment 22 — Student / Parent Dashboard Walkthrough & Closing (`42:48` – `45:32`)

- **Timestamps:** `42:48` – `45:32`
- **Topic:** Student/Parent login (Ananya Kumari), Razorpay disabled explanation, Homework, Attendance, Conduct, Report Cards PDF, Timetables, Receipts & Outro
- **Hinglish Transcript:**
  **Student (Ananya Kumari)** ke phone number + password se login kiya. Yahan uski **saari fees** dikhti hain. **Important:** Maine yahan **Razorpay** integration backend code mein diya hai, **lekin school ne mana kar diya kyunki ~2.5% gateway cut lagta hai** — woh log call par UPI se payment lekar **UTR number** daal lete hain. Isliye UI se Razorpay button hata rakha hai (code mein present hai!).
  Saath hi **Homework, Attendance, Conduct** (Studies, Dress, Hygiene ratings from teacher), **Report Cards PDF** (dono ek saath PDF mein), **Class Timetable, Exam Timetable, aur Payment Receipts PDF** (purane saare receipts print kar sakte hain) dikhte hain.
  Closing mein Prashant ne bataya video 15 July ko schedule kiya tha lekin time nahi mila; comment karne par setup/deployment/selling video layenge.
- **Features Demonstrated:** Student/Parent portal, Razorpay toggle/hidden rationale, Homework/Attendance/Conduct views, merged Report Card PDF, Class & Exam Timetables, Payment Receipt history PDF.
