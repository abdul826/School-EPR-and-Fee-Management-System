# SETUP_GUIDE — Project apne laptop par clone karke chalane ka step-by-step guide

> Ye guide **beginner ke liye** hai. Har phase ke baad is file ko update kiya jaata hai (neeche "Kya-kya chalta hai" aur "Version history" dekho).
> Last updated: **Phase 7 complete + sample data (2027-01-02)** · Code version: branch `main`.

Ek baat pehle samajh lo: GitHub par sirf **code** jaata hai. Demo school, students, bills jaisa **data** us laptop ke Docker mein rehta hai jis par banaya gaya. Naye laptop par database **khaali** hoga (Part D mein nayi school banti hai).

---

## Part A — Ek baar install karne wali cheezein (Windows)

**Step 1: Git**
1. https://git-scm.com/download/win se installer download karke install karo (har screen par Next).
2. Naya **PowerShell** kholo (Start → "PowerShell") aur check karo: `git --version`

**Step 2: Node.js**
1. https://nodejs.org se **LTS** installer download karke install karo (default options).
2. PowerShell band karke **naya** kholo: `node --version` aur `npm --version`. Node **20.19 ya upar** hona chahiye.

**Step 3: Docker Desktop**
1. https://www.docker.com/products/docker-desktop se Windows installer download karke install karo ("Use WSL 2" tick rehne do). Zarurat ho to computer restart karo.
2. Start menu se **Docker Desktop** kholo. Neeche left mein **"Engine running"** (green) aane tak wait karo.
3. Check: `docker --version`

Docker Desktop project chalate waqt **hamesha khula** hona chahiye (ye MongoDB aur Redis chalata hai).

**Step 4 (optional): VS Code** — https://code.visualstudio.com

---

## Part B — Project clone karo

**Step 5: Folder chuno.** `C:\Projects` jaisa simple folder. **OneDrive ke andar mat rakho.**
```powershell
mkdir C:\Projects
cd C:\Projects
```

**Step 6: Git ko apna personal account batao**
```powershell
git config --global user.name "Abdul Rahman"
git config --global user.email "abdulrehmankhan5000@gmail.com"
```

**Step 7: Clone**
```powershell
git clone https://github.com/abdul826/School-EPR-and-Fee-Management-System.git
cd School-EPR-and-Fee-Management-System
git log --oneline -3
```
Browser popup aaye to **sirf apne personal `abdul826` account** se sign-in karo (office ka koi account nahi).

---

## Part C — Setup

**Step 8: Libraries install karo — sirf ROOT folder mein** (jahan `package.json` aur `docker-compose.yml` dikhte hain). `server` ya `client` mein alag se nahi.
```powershell
npm install
```
(2–5 minute. Warnings theek hain; sirf `npm error` problem hai.)

**Step 9: Database start karo (Docker khula hona chahiye)**
```powershell
npm run infra:up
docker ps
```
Dono containers (`school-erp-mongo`, `school-erp-redis`) `Up ... (healthy)` dikhne chahiye.

**Step 10: Secret settings file `server\.env` banao** (ye file GitHub par nahi hoti, har laptop par banani padti hai)
1. Template copy: `Copy-Item server\.env.example server\.env`
2. **Do alag secrets** banao (command **do baar** chalao, alag output aayega):
   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```
3. `code server\.env` se file kholo aur ye do lines bharo (dono **alag**, `=` ke baad koi space nahi):
   ```
   JWT_SCHOOL_SECRET=<pehla secret>
   JWT_PLATFORM_SECRET=<doosra secret>
   ```
4. Save (Ctrl+S). Baaki lines waisi hi rehne do.

> Optional (Phase 5 se): school ka UPI ID **Settings → Payments** mein set hota hai (console mein login karke), `.env` mein nahi. UPI ID ke bina Collect Fee mein QR nahi dikhta, baaki sab chalta hai.

---

## Part D — Pehla login banana (database khaali hai)

**Step 11: Platform admin (poore software ka owner)**
```powershell
npm run platform:create-admin -w server -- --name "Abdul Rahman" --email abdulrehmankhan5000@gmail.com
```
Password poochega: **kam se kam 10 characters, letter + digit dono** (jaise `MyPlatform2027x`). Yaad rakho.

**Step 12: Pehla school**
```powershell
npm run tenant:create -w server -- --slug demo-school --name "Demo Public School" --admin-name "Demo Owner" --admin-email owner@demo-school.test
```
`slug` = chhote letters aur `-`. Password (temporary, 10+ chars, letter+digit) poochega, pehle login par badalna padega.

---

## Part E — Application chalao (2 terminal)

**Step 13: Terminal 1 — API server**
```powershell
cd C:\Projects\School-EPR-and-Fee-Management-System
npm run dev:server
```
Server start hone ki line aane tak wait karo. Band mat karna.

**Step 14: Terminal 2 — Website** (naya PowerShell window)
```powershell
cd C:\Projects\School-EPR-and-Fee-Management-System
npm run dev:client
```
`Local: http://localhost:5173/` dikhna chahiye. Chalta rehne do.

**Step 15: Browser (Chrome ya Edge)**

| Kya | Address |
|---|---|
| School ki public site | http://demo-school.localhost:5173 |
| School login | http://demo-school.localhost:5173/login |
| Platform console (owner) | http://platform.localhost:5173 |

Address mein **school ka slug + `.localhost`** zaroori hai (sirf `localhost:5173` par school nahi khulta).

**Step 16: School mein login** — `owner@demo-school.test` + temporary password → naya password set karo → console khulega.

**Step 17: School ko use karne layak banao** (console ke andar)
1. **Settings → Academic setup:** session (jaise 2026) aur classes add karo.
2. **Teachers / Transport** (optional): teachers, buses, stoppages.
3. **Students → Add student** (ya Import).
4. **Fee Setup:** fee heads → Bulk setup (class-wise fees).
5. **Settings → Fee policies** (late fee, mid-session rule).
6. **Fee Generation:** month range chuno → Preview → Generate.
7. **Students → kisi student ko kholo → Fees section:** bills, extra charge, write-off.

**Step 18: Platform console** — `http://platform.localhost:5173` par Step 11 ke email/password se login; yahan se naye schools bante hain.

---

## Roz ka kaam

- **Band karna:** dono terminals mein `Ctrl + C`. Data bacha rehta hai. Database band karna ho: `npm run infra:down` (data phir bhi bacha rehta hai).
- **Dobara chalana:** Docker Desktop kholo → `npm run infra:up` → Terminal 1 `npm run dev:server` → Terminal 2 `npm run dev:client`. (Step 8–12 dubara nahi.)
- **Naya code laana:**
  ```powershell
  git checkout main
  git pull
  npm install
  npm run tenant:sync-indexes -w server
  ```
  (`tenant:sync-indexes` naye database indexes banata hai; har naye phase ke baad chalana safe hai.)
- **Tests:** Docker chalu hone par `npm test` (4–5 minute).

---

## Sample data ke saath poora app try karo (recommended)

Naye laptop par database khaali hota hai. Test ke liye ek poora nakli school data diya hai:

1. **Sample school banao** (Part E ke Terminal 1 ke alawa ek teesre terminal mein, project folder ke andar):
   ```powershell
   npm run tenant:create -w server -- --slug sunrise --name "Sunrise Public School" --admin-name "Rajesh Agarwal" --admin-email owner@sunrise.test
   ```
   Temporary password do (10+ characters, letter + digit). Browser mein `http://sunrise.localhost:5173/login` → owner login → naya password.
2. [sample-data/Sunrise-School-Sample-Data.xlsx](sample-data/Sunrise-School-Sample-Data.xlsx) kholo — pehli sheet **"0 Shuru Karein"** ka order follow karo (session → classes → subjects → staff → transport → fees → settings → students import → logins → holidays → timetable → fee generation → collection → exams).
3. Students ke liye **Students → Import** mein [sample-data/students-import.csv](sample-data/students-import.csv) seedha upload karo (**Check file** → **Import**, 156 students). Excel ko khud CSV mein save karke mat bhejna.
4. Sheet **"15 Test Checklist"** ke tests ek-ek karke karo.

Har module kaise kaam karta hai (non-technical, Hinglish): **[FUNCTIONAL_GUIDE.md](FUNCTIONAL_GUIDE.md)**.

---

## Optional: Razorpay online payment (TEST mode) — Phase 6

Sirf test mode hai, asli paisa nahi katta. Ye sab **optional** hai; iske bina Cash / UPI / Cheque wala poora app chalta hai.

1. **Razorpay test account** banao (razorpay.com) aur dashboard mein upar **Test Mode** ON rakho.
2. Dashboard → **Account & Settings → API Keys → Generate Test Key**. Tumhe `Key Id` (`rzp_test_...`) aur `Key Secret` milega. **Account Id** (`acc_...`) bhi wahi Account & Settings mein dikhta hai.
3. (Recommended) `server/.env` mein ek encryption key daalo, taaki school ke secrets us se encrypt hon. Key banane ka command:
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
   Output ko `.env` mein `INTEGRATION_ENCRYPTION_KEY=<output>` likho. **Ek baar connect karne ke baad ye key badalna mat** (warna connection dobara karna padega).
4. App mein **School Super Admin** se login karo → **Settings → Payment Gateway** → Key Id, Key Secret, Account Id aur **Webhook secret** (koi bhi 8+ characters ka secret, wahi Razorpay webhook mein daalna) bharke **Connect with test keys**.
5. Usi page par **"Let parents pay fees online"** tick karo.
6. **Webhook (optional, local par)**: Razorpay → Settings → Webhooks → Add. URL public honi chahiye (local ke liye ngrok jaisa tunnel: `https://<tunnel>/api/v1/webhooks/razorpay`). Secret wahi jo step 4 mein diya, events: `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`. Webhook na ho to bhi chalta hai: app har ~5 minute mein pending payments khud check karta hai, ya Settings → Payment Gateway → **Check pending payments now** dabao.
7. **Parent ki taraf se test**: Students → Give Access se parent login banao, parent se login karke **Fees & receipts → Pay online** dabao. Razorpay ke test UPI `success@razorpay` ya test card `4111 1111 1111 1111` (koi bhi future date aur CVV) use karo.
8. Purane clone par `git pull` ke baad `npm install` aur `npm run tenant:sync-indexes -w server` zaroor chalao (naye collections ke indexes).

## Phase 7 setup — Attendance, Exams, Timetable, Portals

Naye school mein ye order follow karo (sab **School Super Admin / Admin** se):

1. **Settings → Academic setup** mein classes, sections aur subjects ready hon, aur Teachers/Staff add hon. Section mein **class teacher** chuno (wahi attendance leta hai).
2. **Settings → Results** (sirf Super Admin): pass percentage (default 33) aur "har subject pass hona chahiye" chuno; chaho to grade bands jodo. Ye exam publish hone se pehle set karo.
3. **Attendance → Holidays**: school holidays daalo. Jis din attendance ho chuki ho us din holiday nahi lagti. Sunday hamesha band hai.
4. **Timetable**: class chuno, period par click karke subject + teacher set karo. Ek teacher ek period mein do jagah nahi ho sakta. Subject teacher ko marks / homework ka access isi timetable se milta hai.
5. **Teachers ko login**: Teachers/Staff → Give Access (mobile number se login). Teacher portal (`/teacher`) mein uske apne sections dikhte hain.
6. **Exams & Results**: exam banao (subjects, max / pass marks, date sheet) → marks bharo → sab marks poore hon to **Publish**. Publish ke baad marks lock; galti ho to Unpublish (reason ke saath).
7. **Parents**: Students → Give Access; parent `/portal` par bacche ki attendance, homework, results aur fees dekhta hai. Student login abhi app se nahi banta.

Purane clone par `git pull` ke baad `npm install` aur `npm run tenant:sync-indexes -w server` zaroor chalao.

## Agar kuch galat ho

| Problem | Kya karein |
|---|---|
| `docker: error during connect` / `infra:up` fail | Docker Desktop khula hai aur "Engine running" hai? Nahi to kholo, 1 minute wait karo. |
| `port 27017 / 6379 already in use` | Laptop par pehle se MongoDB/Redis chal raha hai. Use band/uninstall karo. |
| Server start par `JWT_SCHOOL_SECRET ... at least 32 characters` | `server\.env` mein secrets nahi/chhote hain. Step 10 dekho. |
| `JWT_SCHOOL_SECRET and JWT_PLATFORM_SECRET must be different` | Dono mein same secret hai. Alag daalo. |
| "We could not load your school" / `502` / `ECONNREFUSED 127.0.0.1:5000` | Terminal 1 (API) chal raha hai? Slug sahi hai? Thodi der wait karo (restart ho sakta hai). |
| `Port 5173 is already in use` | Pehla website terminal khula hai; usme `Ctrl+C`. |
| `demo-school.localhost` nahi khulta | Chrome/Edge use karo; `http://` likho. |
| Login "invalid credentials" | Slug/email galat. 5 galat passwords par account 15 minute lock hota hai. |

**Mac:** Terminal, `brew install git node`, Docker Desktop for Mac. `Copy-Item server\.env.example server\.env` ki jagah `cp server/.env.example server/.env`, aur `\` ki jagah `/`. Baaki commands same.

---

## Kya-kya chalta hai (phase ke hisaab se — har phase ke baad update hota hai)

| Phase | Ready features |
|---|---|
| 1 | Multi-school foundation (har school ka alag database), console shell |
| 2 | Login (email/mobile), forced password change, Office Logins, public website + Apply for Admission, Admissions queue, Platform console |
| 3 | Academic setup, Teachers/Staff, Transport, Students (import/export, promote + Undo Services, Mark Left/TC, Bonafide, Recycle Bin, ID cards, parent/teacher logins) |
| 4 | Fee Setup, Fee policies, Fee Generation (+Undo), student Fees section (extra charge, write-off, regenerate) |
| 5 | Collect Fee (Cash / UPI QR / Cheque), receipts (Half-A4 + QR verify), Void, Advance Credit, Settings → Payments (UPI ID), Reports (payments + PDF, defaulters, items sold), Detailed Concessions |
| 6 | Razorpay **test mode**: Settings → Payment Gateway (test keys ya OAuth, online payments switch), Parent portal **Fees & receipts + Pay online**, webhook, automatic reconciliation, refunds (Super Admin), Reports → Online payments |
| 7 | **Attendance** (roll call, monthly register + PDF, staff attendance, holidays), **Exams & Results** (marks, publish lock, ranks, report cards, admit cards), **Timetable** + substitutions, Settings → **Results** (pass rule), **Teacher portal**, **Parent / Student portal** (attendance, homework, conduct, results, timetable) |
| 8–9 | Planned: operations/analytics/WhatsApp/chat, backup/PWA |

## Version history

| Date | Phase | Badlav |
|---|---|---|
| 2027-01-01 | 5 start | Pehla version: clone + setup + run guide; `tenant:sync-indexes` step add kiya |
| 2027-01-01 | 5 complete | Collect Fee, receipts, reports add hue; purane clone par `git pull` ke baad `npm install` aur `npm run tenant:sync-indexes -w server` chalao (naye collections ke indexes); UPI ID ke liye Settings → Payments |
| 2027-01-01 | 6 — Razorpay | Razorpay test-mode setup steps add hue (Optional section); parent ke liye Fees & receipts + Pay online; `INTEGRATION_ENCRYPTION_KEY` (recommended) |
| 2027-01-01 | 6 complete | Razorpay step list re-checked; account id ab exclusive nahi hai; `tenant:sync-indexes` phir chalana (payment_intents, refunds, webhook_events) |
| 2027-01-02 | 7 complete | Academics: naya "Phase 7 setup" section; purane clone par `git pull` ke baad `npm install` aur `npm run tenant:sync-indexes -w server` phir chalao (attendance, exams, timetable ke indexes) |
| 2027-01-02 | Sample data | "Sample data ke saath poora app try karo" section; `sample-data/` (Excel + students CSV) aur `FUNCTIONAL_GUIDE.md` add hue |
