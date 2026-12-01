# Dr. Fiaz Dental Clinic

**[Live clinic website](https://fiaz-dental-clinic-hyderabad.pages.dev/)** · [Book an appointment](https://fiaz-dental-clinic-hyderabad.pages.dev/portal/) · [Doctor sign-in](https://fiaz-dental-clinic-hyderabad.pages.dev/doctor/)

The public site introduces the clinic in Santosh Nagar, Hyderabad, and links to its Google Maps photos and reviews. Patients sign in to book appointments, request a new time, cancel upcoming visits, and view records released by their doctor. The doctor dashboard includes the clinic schedule, clinical charts, billing, reporting and inventory.

The initial schedule is Monday–Saturday, 4:30–9:30 p.m. IST, with 30-minute slots up to 30 days ahead. The doctor can change weekday hours, breaks, durations and closure dates. Same-day booking is available for future slots. The live availability status indicates whether the doctor is available right now.

See the [clinic upgrade guide](README-clinic-upgrade.md) for the implementation audit, database upgrade sequence, clinical workflows, regression tests and backup instructions.

## Run locally

Install dependencies with `npm ci`, copy `.env.example` to `.env.local`, and provide the Supabase project URL and publishable key. Run `npm run dev` for the local site, `npm run lint` for linting, or `npm run build` for a production build.

## Deploy to Cloudflare Pages

Run `npm run build` with the public Supabase settings configured. Upload the contents of `dist` to the existing Cloudflare Pages project. The build includes entry documents for `/portal` and `/doctor` so their sign-in URLs can be loaded directly. Add those two URLs for any new hostname in Supabase’s redirect allowlist.

## Set up a new backend

1. Create a Supabase project. Open SQL Editor and run the SQL files in [supabase/migrations](supabase/migrations) in filename order, once per project.
2. In Google Auth Platform, set up your app branding and audience. For an External app in Testing, add your own and the doctor's Google accounts as test users. Create an OAuth client of type Web application.
3. Enable Google in Supabase Authentication → Sign In / Providers. Add the callback URL displayed by Supabase to the Google OAuth client’s authorized redirect URLs, then save the Google client ID and secret in Supabase. [Google sign-in guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
4. In Supabase Authentication → URL Configuration, set Site URL to your website origin. Add the exact `/portal` and `/doctor` redirect URLs for each environment you use.
5. Have the doctor sign in once, then copy their user UUID from Supabase Authentication → Users. Run the following in the SQL editor and have them reopen Doctor sign-in.

```sql
insert into public.clinic_admins (user_id, is_primary)
values ('REPLACE-WITH-DOCTOR-USER-UUID', true)
on conflict do nothing;
```

The site gives clinic management access to the registered doctor. Patients can see their own bookings and records explicitly released to their verified account. Signed-in users can view clinic hours, live availability and unbooked times. A database range constraint prevents overlapping reservations, and cancellations and rejections release slots. Before launch, verify access with one doctor and at least two patient accounts.

## Password sign-in

Patients and doctors can sign in with a password after setting one in Account settings. The form asks for a code sent to the verified email. Connect custom SMTP for delivery to patients and enable Secure password change in the Email provider settings. Supabase enforces reauthentication for older sessions and treats sessions created in the last 24 hours as recent. Doctor access remains a database role assigned to an individual user ID. There is no public doctor signup.

The patient account profile is separate from the person receiving care. Doctors can use **Patients** to find registered accounts, view their appointments, or book for someone who has already signed in with a verified email. The clinic schedule and patient directory are doctor-only. Appointment notifications are stored for the patient and registered doctors. Browser alerts work while the doctor keeps the dashboard open.

## Enable patient email login

Configure custom SMTP in Supabase Auth to deliver sign-in links to patients. Keep the default Magic Link template with its confirmation link, disable email link tracking, and test delivery with a patient account. Once ready, set VITE_EMAIL_SIGN_IN=true in the build environment. Patients should open the link in the same browser that requested it. The Doctor sign-in page uses Google and checks the registered doctor role. See the [Supabase SMTP guide](https://supabase.com/docs/guides/auth/auth-smtp).

## Enable automatic WhatsApp alerts

1. Set up an official WhatsApp Business Platform sender and approve a fixed-text template such as “A new dental appointment has been booked. Sign in to your clinic dashboard for details.” Use a sender distinct from the doctor's recipient number and obtain the recipient's opt-in. The template contains no patient information.
2. Set Edge Function secrets in Supabase. Use BOOKING_WEBHOOK_SECRET (a long random value), WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, DOCTOR_WHATSAPP_NUMBER (international digits including country code), WHATSAPP_BOOKING_TEMPLATE, WHATSAPP_GRAPH_VERSION (the supported Graph API version), and optionally WHATSAPP_TEMPLATE_LANGUAGE (defaults to en).
3. Deploy the function with `supabase functions deploy booking-alert --no-verify-jwt`. The function authenticates the webhook with BOOKING_WEBHOOK_SECRET.
4. In Supabase Database Webhooks, create an INSERT webhook on public.clinic_booking_alerts. POST to the project's booking-alert function URL with Content-Type application/json and x-booking-webhook-secret set to the same secret.
5. Make a test booking and verify the actual message arrives. The webhook sends a single delivery attempt for each new booking. The doctor's dashboard retains the booking if the WhatsApp request fails. Check Edge Function and webhook logs for failures.

## Enable phone notifications

1. Apply the clinic push migration. Enable Supabase Cron and schedule `select public.generate_clinic_reminders();` every minute for in-site reminders.
2. Generate a dedicated VAPID key pair and a random worker token. Set the Edge Function secrets CLINIC_VAPID_PUBLIC, CLINIC_VAPID_PRIVATE, CLINIC_VAPID_SUBJECT (a mailto contact), and CLINIC_PUSH_CRON_TOKEN. Keep the private key and worker token in Supabase.
3. Deploy `clinic-push` with gateway JWT verification disabled. The function accepts only requests with its worker token. Store that token in Supabase Vault as clinic_push_cron_token and enable pg_net. Schedule the following from Supabase Cron every minute, replacing PROJECT_REF.

```sql
select net.http_post(
  url := 'https://PROJECT_REF.supabase.co/functions/v1/clinic-push',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'x-clinic-push-token', (select decrypted_secret from vault.decrypted_secrets where name = 'clinic_push_cron_token')
  ),
  body := '{}'::jsonb
);
```

4. Set VITE_CLINIC_VAPID_PUBLIC to the matching public key and publish the frontend. Patients and doctors can open **Notifications** in the account menu to enable alerts on each device. On iPhone or iPad, add the site to the Home Screen and open it from there before opting in.

The scheduler creates one reminder per scheduled appointment time. Cancelled appointments and replaced appointment times do not receive pending push reminders. The lock-screen messages contain no patient name or reason for the visit.

## Install on a phone

Open the HTTPS production URL. On Android, use the browser menu to install or add the app to the home screen. On iPhone, open in Safari, use Share, and select Add to Home Screen. Booking and live availability require a connection.
