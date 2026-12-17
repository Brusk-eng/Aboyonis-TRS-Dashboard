# Technician app

The technician app is a separate phone screen inside `ops/ops.html`. A technician who signs in, either with a PIN on a shared device or with a cloud account, sees only this app. It has no sidebar, settings or tables.

- **Languages:** Arabic (right to left) and English. The first screen asks for a language, and the choice is remembered. One tap at the top switches it at any time.
- **Text:** every label is 2–4 words and uses Western digits. All texts live in one file, `ops/src/field-i18n.json`, with `ar` and `en` keys that match.
- **Size and contrast:** text is at least 18 px and buttons at least 56 px tall. Contrast is high, and every colour is paired with a word.
- **Flow:**
  - one step per screen, with a back arrow;
  - a big **تم ✓ / Done ✓** screen after each action;
  - no free typing apart from the name search.

## Screens

| | Arabic | English |
|---|---|---|
| Language (first time) | ![](ar-1-language.png) | ![](en-1-language.png) |
| Find your name | ![](ar-2-find-name.png) | ![](en-2-find-name.png) |
| 4-digit PIN | ![](ar-3-pin.png) | ![](en-3-pin.png) |
| Home | ![](ar-4-home.png) | ![](en-4-home.png) |
| My job | ![](ar-5-my-job.png) | ![](en-5-my-job.png) |
| Done ✓ | ![](ar-6-done.png) | ![](en-6-done.png) |
| My days | ![](ar-7-my-days.png) | ![](en-7-my-days.png) |
| Leave: type | ![](ar-8-leave-type.png) | ![](en-8-leave-type.png) |
| Leave: from | ![](ar-9-leave-from.png) | ![](en-9-leave-from.png) |
| Certificates | ![](ar-10-certificates.png) | ![](en-10-certificates.png) |
| Help | ![](ar-11-help.png) | ![](en-11-help.png) |
| My job: the 4 update buttons | ![](ar-12-job-updates.png) | ![](en-12-job-updates.png) |
| Today's progress (− / +) | ![](ar-13-progress.png) | ![](en-13-progress.png) |
| Delay: reason | ![](ar-14-delay-reason.png) | ![](en-14-delay-reason.png) |
| Delay: how long | ![](ar-15-delay-time.png) | ![](en-15-delay-time.png) |
| Safety: photo (optional) | ![](ar-16-safety.png) | ![](en-16-safety.png) |
| I need a tool or person | ![](ar-17-help.png) | ![](en-17-help.png) |
| Sent ✓ | ![](ar-18-sent.png) | ![](en-18-sent.png) |
| My days: change a day | ![](ar-19-change-day.png) | ![](en-19-change-day.png) |
| Change a day: status | ![](ar-20-change-status.png) | ![](en-20-change-status.png) |
| Change a day: check and send | ![](ar-21-change-review.png) | ![](en-21-change-review.png) |
| Waiting for approval | ![](ar-22-waiting.png) | ![](en-22-waiting.png) |
| Office: Day approvals | ![](ar-office-approvals.png) | ![](en-office-approvals.png) |
| Office dashboard: Today from the field | ![](ar-office-field-updates.png) | ![](en-office-field-updates.png) |

The screenshots use the built-in demo data. The people, company and rigs are all fictional.

## What a technician can do

### Sign in
- Scan the one company QR (People → **Company QR**), choose the language, type the employee number. No PIN and no name list.
- The technician app shows no salary or bank data (payslips stay in the office), so the number alone is enough. A number that belongs to an office account is refused here.
- Office staff choose **Office** and sign in with their employee number and their own password.
- Tick **Keep me signed in** to stay signed in on that device.

### Use the app
- **My job / وظيفتي:**
  - shows the current or next job: WBS, rig, location and dates;
  - **Directions** opens the map when the site has coordinates;
  - **Start / بدأت** and **Finish / انتهيت** record the day on the timesheet, with start and finish times.
- **Job updates (on a job that runs today), 4 big buttons, one step per screen:**
  - **Today's progress / تقدم اليوم:** joints today with − / + (and ±10), then **Send**;
  - **Delay / تأخير:** pick a reason (weather, rig not ready, equipment, client, waiting on materials, other), then the length in 15-minute steps;
  - **Safety / سلامة:** incident, near miss or observation, then take a photo or send without one. It opens an **HSE report** for the safety team to review;
  - **I need a tool or person / أحتاج أداة أو شخص:** tool or person, then which one. The office marks it done and the phone shows **Done ✓**.
  - Each update is saved with the job, WBS, rig, technician and time. It works offline and is sent later. The office sees it live in the activity feed, on the dashboard (**Today from the field**), on the job card and the WBS window, and in the morning report (📲 section). Safety reports appear on the HSE page with the photo and a **Reviewed ✓** button.
- **My days / أيامي:** a colour calendar for each month (work, leave, sick, off, absent) with totals.
  - **Change a day / غيّر يومًا:** for today and the days inside the company's edit window (Settings → technician edit window), and not in a closed period: pick the day, then the status (worked, sick, off, absent), check and **Send for approval**. The day does **not** change yet: it shows ⏳ until the approver decides. An approval changes the day; a rejection keeps it and shows the reason on Home. A new request for the same day replaces the waiting one.
  - **Start / Finish** of today on a working day are still saved directly (they are the clock-in, not an edit).
- **Leave / إجازتي:**
  - a 3-step request: type (annual or sick), first day, last day, then **Send**;
  - each request shows its status (waiting, approved, rejected).
- **My certificates / شهاداتي:**
  - expiry shown in colour and in words;
  - **Take photo of certificate** opens the camera. The photo is shrunk on the phone (JPEG, about 330 KB at most) and sent to the office to check.
- **Alerts on Home:**
  - a certificate is expiring or has expired;
  - a leave request was approved or rejected.
- **Payslip:** shows the technician's own payslips. This button appears only when the company turns it on in **Settings → Technician app → payslip button**.
- **Help / مساعدة:**
  - call or WhatsApp the office;
  - switch language;
  - sign out.

### Offline
Actions are saved on the phone. The header shows **Saved / تم الحفظ**. When there is no internet, the app says "No internet. We will send it later. / لا يوجد إنترنت، سنرسل لاحقًا". Saved actions are sent automatically when the phone is back online.

### Live updates
Real-time updates run silently in the background. When the office decides a leave request or changes a job, the phone refreshes on its own.

### Phones and the office must share the cloud
A phone and the office PC see each other's changes (certificates, leave, job updates) only when the company is connected to the cloud (**Import / Export → Sync → Supabase**) and each technician has been invited from **Settings → Cloud users** with their employee linked. Without that, every device keeps its own separate copy. The office dashboard now says so (📴 card with **Connect to cloud**), and the phone shows a note on **Help** and on an empty **My certificates** screen.

## Teams and day approvals (office)
- Each employee has a **Team** and a **Direct approver** (People → employee). Field technicians belong to **Operations**; workshop technicians belong to **Workshop and Operations**. The team defaults from the role (Field / Workshop / Office) and can be changed.
- **Who sees whom (server rule in `ops-sync`):** Operations sees every technician and their requests; the Workshop sees the workshop team in full and other staff by name and number only, and only the workshop team's requests. HR and finance see requests (attendance) but cannot decide.
- **Who decides:** admins and management; the person's direct approver (an office user linked to that employee: Settings → users → linked employee, or the cloud invite's linked employee); or a supervisor of one of the person's teams. Viewers cannot. A rejection needs a reason for the technician.
- **Where:** the new **Day approvals / اعتماد الأيام** page, an alert while requests wait, a live toast, and a 📝 line in the morning report. A closed (locked) period refuses both the request and its approval.

## What a technician intentionally cannot do

| Cannot | Why |
|---|---|
| See or edit anyone else's timesheet, leave, certificates or payslip | The app and the server only accept the technician's own employee ID |
| Change a day older than the company's edit window, or a locked period | The office closes periods for payroll |
| Approve, reject or delete leave | Office decisions only |
| Change a day directly (status, past days) | It is a request; the direct approver or a team supervisor decides. The server refuses direct changes |
| Close a help request or review a safety report, or send an update for someone else | Office and HSE only; the server checks the employee ID |
| Add, edit or delete certificate records (number, issuer, dates) | They can only **send a photo**; the office checks it and edits the record |
| See salaries, allowances, bank or IBAN of anyone (their own included), job revenue, or open payroll, invoices, contracts or clients | Privacy. The server strips these from what a phone receives. Their own payslip is the only financial screen, and only if the company turns it on |
| Open settings, branding, users, imports or exports | Office only |
| See jobs, crews or rigs they are not assigned to | Only their own current or next job is shown |
| Type free text (notes, comments) | It keeps the app simple and the data clean. The name search is the only text box |
| Receive any sensitive data through the real-time channel | The channel carries only `{module, id, action, by, at}`. The phone then pulls its own permitted view from the server |

## Tests

`ops/tests/field-e2e.test.mjs` runs as part of `npm run test:ops`.

**Setup**
- A 390 px phone on a slow network (150 ms latency, about 200 KB/s down).
- Each flow runs in both Arabic and English.

**Flows checked**
- PIN sign-in from the name list. A wrong PIN is refused. **Keep me signed in** survives a reload. The language is remembered, and the one-tap switch works.
- Against a stand-in cloud that runs the real server code:
  1. Start and Finish the job.
  2. Request leave in 3 steps.
  3. Send a certificate photo (taken from a real image).
  4. Go offline, request leave, and check that the plain-language message appears and the action is kept.
  5. Go back online and check that it is sent.
- The office sees the photo, marks it **checked**, and the "new photo" badge disappears.

**Accessibility, on every screen in both languages**
- axe-core finds no WCAG 2.1 A/AA violations, which includes 4.5:1 contrast.
- Every touch target is at least 48 × 48 px.
- Every button, link and input has a label.
