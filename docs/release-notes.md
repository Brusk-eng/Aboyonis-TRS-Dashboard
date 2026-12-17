# Release notes: sign-in, period timesheet and "My job" (S1–S6)

All names, numbers, companies and rigs in the demo data and in the tests are made up.

## What changed

| Step | What it gives you |
|---|---|
| S1 | Technician sign-in tolerates different Arabic letter forms and gives a clear message when the company is empty; install help for the phone. |
| S2–S3 | Office accounts:<br>• a salted hash on the device and in the cloud (`ops_pins` table)<br>• a printable invitation sheet (QR, CSV, WhatsApp)<br>• a forced change at the first sign-in<br>• lockout after 5 wrong tries; an admin reset |
| S4 | Period timesheet:<br>• the technician keeps his own record; the office record is the official one<br>• "Send my month" on the phone<br>• an office review screen showing both records side by side, with differences highlighted<br>• approve or return with a reason; approval locks that person's period<br>• routing: field staff go to Operations; workshop staff go to the Workshop, and Operations also sees them<br>• live notifications both ways |
| S4b | One company link / QR for everyone:<br>• technicians type only their employee number (no PIN, no public name list)<br>• office staff use their employee number and their own password<br>• no payslips on the phone |
| S5 | "My job" on the phone:<br>• Start of work and Finished<br>• progress by phase, with optional joints, a note typed or spoken, and a photo<br>• delay with a reason, a duration and a note<br>• safety (incident, near miss, observation, with a photo) opens an HSE report<br>• "I need something": a tool, a spare part or a person<br>• "Done ✓", then the last 3 updates<br>Every update shows live on the Operations board, on the job card and in the morning report. |
| S6 | Four-role tests in Arabic and English, a server privacy fix (finance settings), the Arabic role label, and these notes. |

## Scenarios and where they are tested

Run everything with `npm run test:ops`: it builds the app, then runs the unit, server and browser tests.

| Scenario | Roles / languages | Test |
|---|---|---|
| Bulk-create accounts and print the invitation sheet | admin · ar + en | `accounts-e2e`: "office account → invitation sheet …" |
| First sign-in with a forced password change; lock after 5 tries | office user · ar + en, local and cloud | `accounts-e2e`: "… first sign-in asks for his own password", "a phone opens the company link …" |
| One company QR; technician signs in with the employee number | technician on a phone · ar + en | `accounts-e2e`, `field-e2e`, `roles-e2e` |
| Month with differences → send → supervisor edits and approves → the technician sees the result | technician (phone) + Operations supervisor · ar + en | `field-live-e2e`: "sent period → returned with a reason → … approves" |
| Period returned with a reason | the same | the same test (a preset reason plus a note, shown on the phone within 1 s) |
| Workshop routing | workshop technician + Workshop manager + Operations | `field-live-e2e`: "workshop routing …" |
| Offline, then sync | technician on a phone · ar + en | `field-e2e`: "start and finish the job, … then offline → sync"; `field-live-e2e` (offline progress) |
| Progress shows on the Operations dashboard within 1 s | technician (phone) + Operations · ar + en | `roles-e2e` (about 300 ms), `field-live-e2e` |
| Each role sees only its part | admin, Operations, Workshop, technician · ar + en | `roles-e2e` |

### Security checks

They run in the browser and against the real `ops-sync` code (`roles-e2e`, `cloud.test`):

- **A technician cannot read others.** The phone and the server snapshot hold only his own days, record, periods and updates. Other people appear with public fields only.
- **No financial data on the phone:** no salary, day rate, allowance, bank or IBAN (not even his own), no payroll, no invoices, and not the company's bank details.
- **A technician cannot approve.** `tper/decide` from a phone is refused with `forbidden`. Writing another person's day is refused with `forbidden`. Payroll changes are refused.
- **A technician cannot change a closed period.** `tday/set` on a closed day is refused with `locked`. The app refuses before sending.
- **Office pages stay closed to a technician.** Opening `#/m/payroll`, `#/m/approvals` or `#/m/people` on a technician's phone stays in the technician app.

## Screenshots

Taken by `SHOTS=1 node --test ops/tests/roles-e2e.test.mjs`, saved in `docs/screenshots/s6/`.

| | Arabic | English |
|---|---|---|
| Phone: sign in with the employee number | ![](screenshots/s6/ar-phone-signin.png) | ![](screenshots/s6/en-phone-signin.png) |
| Phone: home | ![](screenshots/s6/ar-phone-home.png) | ![](screenshots/s6/en-phone-home.png) |
| Phone: progress by phase, with a note | ![](screenshots/s6/ar-phone-progress.png) | ![](screenshots/s6/en-phone-progress.png) |
| Phone: My job with the last updates | ![](screenshots/s6/ar-phone-job.png) | ![](screenshots/s6/en-phone-job.png) |
| Operations dashboard (live update) | ![](screenshots/s6/ar-ops-dashboard.png) | ![](screenshots/s6/en-ops-dashboard.png) |
| Workshop manager | ![](screenshots/s6/ar-workshop.png) | ![](screenshots/s6/en-workshop.png) |
| Admin: people and the company QR link | ![](screenshots/s6/ar-admin-people.png) | ![](screenshots/s6/en-admin-people.png) |

## Migration notes

- **Database:** the only schema change in S1–S6 is `supabase/migrations/20261217120000_ops_pins.sql`. It is additive (the new `ops_pins` table) and has already been applied. S4–S6 need no database change:
  - period states are kept in `ops_companies.settings.periods`;
  - the company join key is kept in `ops_companies.settings.joinKey`, created the first time an admin opens the Company QR page.
- **Edge functions:** `ops-sync` and `ops-admin` must be redeployed together with this release. The new server rules are:
  - period timesheet actions;
  - `jobu/save` start, finish, phase, note and photo;
  - employee-number sign-in;
  - finance settings sent only to finance, HR, management and admins.
- **Existing data is untouched.** Old per-day change requests are read into the technician record. Saved devices keep working. Office users keep their accounts.
- **What people need to do:**
  - Technicians: open the new company link or QR once and type their employee number. Old technician PINs are no longer used.
  - Office staff: sign in with their employee number and password. If they never had one, the admin prints a temporary one from People → Accounts.
- **Rollback:** redeploying the previous function version is enough. The `ops_pins` table can stay; nothing else depends on it.
