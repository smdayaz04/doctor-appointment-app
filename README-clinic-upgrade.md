# Clinic management upgrade

## Baseline implementation audit

| Area | Already implemented at the start | Partial or missing at the start |
| --- | --- | --- |
| Public site | Clinic introduction, booking CTA, services, provider name, directions, Google Maps, public listing links | Dedicated terms and privacy notice, detailed verified credentials, contact details, locally hosted authorized gallery and reviews |
| Patient access | Google sign-in and account onboarding, optional email sign-in, configured password login, profile name and age | Extended profile and medical history, verified dependent charts, clinical record access and export, data correction requests |
| Patient appointments | Authenticated booking, cancellation, direct rescheduling, available slots, personal appointment list and notifications | Approval for bookings and requested changes, visit status, appointment filters, feedback, QR check-in ID |
| Doctor appointment operations | Doctor role, live availability, appointments and registered patient directory, booking for a verified account | Calendar views, work hours and closures, variable lengths, overlapping time protection, visit state changes, walk-ins, internal notes |
| Clinical work | Booking reason and appointment patient details | Charts per person, histories, consultations, amendments, FDI findings, prescriptions, plans and sessions, reports, consent and access releases |
| Finance and operations | Appointment counts in the directory | Itemized billing, payments and receipts, expenses and collections, reports, follow-up tracking, supply inventory and stock history |
| Backend and safety | Supabase Auth, role and ownership checks, UUIDs, fixed-slot uniqueness, appointment push and optional WhatsApp integration | Range exclusion, clinical storage rules, release controls, auditable writes and clinical chart reads, regression checks, backup runbook |

## Apply the upgrade

1. Run `npm ci` from the repository root.
2. If setting up a new sandbox project, apply migrations 001 through 016 in filename order and follow the [Supabase Auth setup](README.md#set-up-a-new-backend). If the existing Supabase database already has 001 through 007, back it up and apply only 008 through 016, in order. Use a staging Supabase project before upgrading the live backend. Confirm there is exactly one authorized account in `clinic_admins` before applying 011. If the single-doctor index finds multiple rows, the migration rolls back. Review the assigned accounts before changing any role.
3. Copy `.env.example` to `.env.local` only if the file is missing. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for the intended backend. Add `http://127.0.0.1:5175/portal` and `http://127.0.0.1:5175/doctor` to that backend's Auth redirect allowlist when testing the preview with Google. Enable email sign-in, push, and WhatsApp only if using the existing integrations and required provider settings.
4. Run `npm run dev` and open the URL printed by Vite. Use `/portal` for patients and `/doctor` for the clinician. For the fixed preview port use `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5175 --strictPort`. Run `npm run lint` and `npm run build` before publishing. Deploy frontend and backend upgrades together during the same change window. Static routes for the portal, doctor, privacy, and terms are included in `dist`.
5. In the optional Supabase Cron setup, keep the existing scheduled call to `public.generate_clinic_reminders()`. It now also creates in-app reminders for follow-ups due that day. If browser push is enabled, redeploy `clinic-push` so booking alerts ask recipients to check the appointment status. The new approval, prescription and follow-up messages are available in-app.

| Migration | Changes |
| --- | --- |
| 008 | Seeds the existing Monday–Saturday schedule, adds weekday hours, durations, breaks and closures, backfills appointment ranges and status, enforces non-overlap, introduces approval workflow |
| 009 | Adds patient charts and verified account sharing, account medical/contact details, private files and report policies, clinical records, audit events, feedback and walk-ins |
| 010 | Adds invoices, receipts, expenses, stock history and date-range analytics |
| 011 | Enforces one doctor role, adds internal notes, prescription and follow-up notices, finalization checks and follow-up metrics |
| 012 | Adds chart correction requests and booking for verified linked patients, plus explicit doctor linkage for existing bookings |
| 013 | Computes live availability from clinic hours, breaks and closures, with a doctor-only temporary away override |
| 014 | Adds a doctor-only dashboard feed, timestamps for new arrivals, and follow-up booking through the existing scheduling safeguards |
| 015 | Allows multiple verified doctor logins while keeping a single primary designation and maintaining existing doctor access |

**Live availability** follows the schedule automatically on the patient portal. The doctor can use **Step away** during a shift and **I’m back** to resume the schedule early. The away setting expires at the scheduled close and leaves reservations and bookable slots intact. When the existing reminder Cron is configured, it also refreshes the status used by optional push alerts.

Existing appointment IDs, account IDs and booked times are preserved. Active legacy bookings start as confirmed because the previous booking flow confirmed immediately. Their historical completion status is unknown until reviewed. Newly submitted online requests reserve a slot as pending. A requested new time is provisional until the doctor approves it. Changing hours or blocking a date preserves existing reservations. Analytics use clinic-local dates and distinguish booking accounts from unique people receiving care.

## Clinical workflows

- At the first visit, create a chart for the actual person receiving care. Use the booking account as a contact reference only. The doctor verifies identity or guardian authority before linking a portal account. An account can have multiple verified charts and can choose one while booking. Linking an account does not release past records. Changing an authorized account hides previously released records and invoices until manually reviewed and released again.
- Create draft consultations, finalize when complete, and make corrections by adding an amendment linked to the original. Use tooth findings for FDI history. Use treatment plan records and dated treatment sessions to record changes in progress. Clinical sign-off uses the authenticated doctor account and requires the doctor to enter their verified credentials and sign-off for each prescription.
- Upload PDF, JPEG, or PNG reports up to 10 MB under the correct patient chart. Record the consent or authority for each file. Images can be viewed inline. Files are also available as authenticated downloads. Use report descriptions to distinguish before and after images. The UI checks file signatures and the storage service enforces bucket membership, MIME allowlist and size. Server-side scanning of file contents is not configured.
- Share finalized records and invoices only after reviewing them. Use receipts for recorded cash, UPI, bank transfer, or card payments. Amounts are stored in integer paise and the database serializes payment updates to prevent overpayment. Printed documents include the clinic identity. The direct PDF generator uses built-in Latin fonts. Use browser **Print / save as PDF** for names or notes in other scripts.
- Use **Reports** to review date-range appointment statistics, collections, expenses, outstanding balances, feedback and follow-ups. Use **Inventory** for stock movements and low-stock/expiry indicators. Use correction requests on the patient's chart to answer patient queries. Check the chart release status before answering.
- Appointment QR codes encode the appointment UUID only and contain no clinical description or access credential. Use a QR reader to read the UUID and the doctor schedule's appointment ID search to locate it.

## Backup and restore

- Back up Supabase database data and schema using authorized Supabase backups or a project-scoped CLI dump. Store credentials outside command lines and source control. Record each backup timestamp and preserve the applied migration history.
- Back up private Storage object contents separately. A database backup contains metadata, which does not restore the actual report binaries. Capture the matching object paths and keep database dumps and object exports encrypted with access limited to authorized clinic staff.
- Restore into an isolated Supabase project first. Restore schema and data, restore private report objects using their original paths, reconfigure Auth redirects and scheduled functions, and confirm the doctor role and report bucket remain restricted. Keep production keys and notification recipients out of test environments.
- Use the [clinic workflow SQL test](supabase/tests/clinic_workflows.sql) on a disposable staging database. It uses synthetic accounts and rolls back. Run it with `psql "$env:STAGING_DATABASE_URL" --set ON_ERROR_STOP=1 --file supabase/tests/clinic_workflows.sql` from PowerShell after setting the staging connection variable. Test a restore by comparing record and storage counts and logging in as a doctor and two separate synthetic patients. Confirm that changing a chart ID or file path cannot open another account’s data.
- Keep a record of privileges and audit history. Database triggers audit sensitive mutations, and the chart and tooth history use audited read RPCs. Direct Storage downloads and direct RLS-protected invoice/account reads need infrastructure access logs for additional access auditing.

## Launch items requiring clinic inputs or infrastructure

Confirm public business contacts, working hours, provider qualifications and registration details, and permission for any new clinic photos or testimonial excerpts. Photos and reviews remain available through the clinic’s Google listing. The app uses fixed Asia/Kolkata clinic time, verified sign-in for online bookings, and doctor-created charts for walk-ins and guardians. A separate guest intake, direct clinical email, integrated scanner, server-side file scanning and fully audited downloads are outside this implementation. Use the existing optional SMTP setup for authentication email and existing Web Push for appointments.

Review the public privacy notice, contact channel, retention, guardian verification, access/correction process, incident response, and hosting/storage arrangements with the clinic before accepting real clinical data. The Indian Digital Personal Data Protection Act and Rules have phased commencement dates. The application changes are technical controls and need operational review for the clinic's legal obligations. [MeitY commencement notification](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf) · [Digital Personal Data Protection Rules, 2025](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf)

## Redesign audit and release 016

The app uses an existing React/Vite frontend, the existing Supabase Auth and role table, PostgREST RPCs, private report storage, and the same Cloudflare Pages project. The public routes, portal entry points, booking mutations, clinical record policies, prescription and receipt PDF generator, and payment calculations remain in their existing modules. Supply movements, dispatch of in-app appointment notices, provider push, follow-up queries, and the cron function already existed.

| Area | Verified baseline and redesign changes |
| --- | --- |
| Public website | The established clinic identity, contacts, map, Google review snapshot, hours, privacy and booking terms are retained. The revised hero uses an original illustrative molar and a direct booking link. Identical opening days are still grouped. |
| Doctor dashboard and scheduling | The default doctor landing view, queue, calendar, booking approval, rescheduling, walk-ins, and hours are reused. The redesigned dashboard surfaces outstanding invoices and makes today’s schedule prominent. Existing database overlap prevention remains in place. |
| Patient portal | The booking and dependent flows, QR, feedback, correction requests, and exports remain in the same portal. A new owner-filtered summary displays shared prescriptions, treatment records, and actual unpaid balances. |
| Clinical records | The chart overview merges linked visit entries, clinical notes, invoices and payments. It shows the latest 20 entries from its loaded records and links to detail views. Older records remain accessible from the existing section views. Historical appointments without a chart link stay in the appointment and account views pending doctor verification. New finalizations capture the authenticated account and time. Prior finalization timestamps are left blank where unknown. |
| Billing, stock and reports | Existing invoice and partial-payment rules remain in the database. Reports add daily appointment and collection data with separate labels, and the stock form supports a unit. Treatment plans show counts of completed sessions. Patients only see counts for the sessions released to them. |
| Notifications | Unread updates and recent read history use the same feed. Recorded payments notify the linked account when the invoice was already shared. Scheduled reminders and device push are separately configured. |
| Doctor access | Clinic Settings shows the account role and lets the primary doctor activate a verified Google account with explicit confirmation. Promotion is transactional and auditable. The original login keeps doctor access, and patients cannot access the grant function. |

### Deployment and operational checks

- Apply [migration 016](supabase/migrations/202611300016_portal_workflows.sql) after 015, then deploy the frontend bundle to the existing Cloudflare Pages project. For a new sandbox, run 001 through 016 in filename order. On a previously migrated project, apply only its missing migrations. The previously published site through 015 can continue to run while the release is staged.
- Supabase recovery email requires the correct Email provider and recovery template settings, usable email delivery, and the configured `/portal` and `/doctor` callback URLs. Verify a round trip in staging. Google account activation requires a confirmed account with a linked Google identity. Future production role transfers require the primary doctor’s confirmation.
- Verify the database and private report object backup together. Restore to a separate test project, retain the original object paths, and check a doctor account and two different patient accounts after restore.
- Use [SQL regressions](supabase/tests) on a disposable database. The redesign test covers primary-role transfer, previous-account access, cross-role denial, audit entries, patient balances after a partial payment, payment notification, and clinical finalization attribution. Bookmark the manual production checks for actual Google login, password reset delivery, authenticated uploads and scheduled reminders.
- The illustrative hero file is [porcelain-molar.jpg](src/assets/porcelain-molar.jpg). The built-in image tool used this prompt: “Landscape 3:2 editorial 3D product photograph for a premium Hyderabad dental clinic website. One anatomically recognizable soft-white porcelain molar, including two graceful roots, suspended inside a minimal thin translucent glass cube. Tooth right of center, comfortably inset with room around silhouette; perfectly smooth pale ocean-blue to deep petrol backdrop, soft aqua optical caustics and diffused studio lighting. Elegant high-end ceramic material, subtle shadows, calm and clinical. No text, UI, graphic overlays, people, watermarks or logos. The supplied screenshots are general mood references only. Create a distinct original composition.”

Portal artwork extends that visual style onto sign-in and the patient and doctor welcome panels. The illustrations are decorative and do not depict clinic staff, facilities, or patients. Built-in image generation was used to create both originals, then they were saved as compressed JPEGs.

- [Patient crown](src/assets/patient-crown.jpg) prompt: “Original wide 3:2 premium dental patient portal banner, abstract product photography. A single smooth porcelain dental crown inside a rounded transparent glass display, on an ivory and pastel mint studio set with a pale blue shadow. Object right of center with generous margin, gentle diffuse morning light, soft translucent refractions, quiet welcoming look. Like a premium dental website illustration. No letters, no logo, no UI, no people, no watermark.”
- [Doctor molar](src/assets/doctor-molar.jpg) prompt: “Original wide 3:2 premium dental clinic doctor dashboard banner, photoreal conceptual product visualization. One anatomically recognizable porcelain molar enclosed by an understated thin glass cuboid, set against seamless deep navy with indigo and teal optical reflections. Dental object on right-center with clean edges and safe crop margins, premium calm healthcare aesthetic, restrained contrast. No text, no icons, no UI, no people, no watermark.”

## Password recovery and booking alerts

The **Forgot password?** flow requests a recovery email from Supabase. It supports either an emailed recovery code or the existing reset link. After verification, the user enters and confirms a new password of at least 12 characters, then signs in again.

To send OTPs in production, configure custom SMTP in Supabase Authentication and update the **Reset password** email template to include `{{ .Token }}`. Keep the existing reset link during the transition if desired. Verify delivery and the complete recovery flow with a test user. Supabase’s default mail delivery is restricted to project team recipients.

After a successful new patient booking, the portal asks whether to enable alerts. Patients can change their preference under Notifications. With the existing browser-only configuration, alerts work while the portal is open. For delivery after it closes, configure the existing Web Push deployment and VAPID settings described in the README.
