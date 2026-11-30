# Dr. Fiaz Dental Clinic

React app for Google sign-in, direct dental booking, patient cancellations and rescheduling, a private doctor dashboard, and Google Maps directions. The schedule defaults to Monday–Saturday, 4:30–9:30 p.m. IST, with 30-minute slots up to 30 days ahead. Same-day booking remains open for future slots. The live status describes whether the doctor is available right now and operates independently of the bookable schedule.

The clinic name and hours come from the supplied screenshot. Verify them against the Maps listing before public launch. The site uses the supplied Maps link and displays the neighborhood while the conflicting street number is unresolved.

## Set up booking

1. Create a Supabase project. Open SQL Editor and run the SQL files in [supabase/migrations](supabase/migrations) in filename order, once per project.
2. In Google Auth Platform, set up your app branding and audience. For an External app in Testing, add your own and the doctor's Google accounts as test users. Create an OAuth client of type Web application.
3. Enable Google in Supabase Authentication → Sign In / Providers. Copy the callback URL shown there into the Google OAuth client's Authorized redirect URIs. It looks like https://PROJECT_REF.supabase.co/auth/v1/callback. Enter the Google client ID and secret in Supabase and save. Follow the [Google sign-in guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) for the Google console steps.
4. In Supabase Authentication → URL Configuration, set Site URL to your website origin. Add the exact /portal and /doctor URLs to Redirect URLs. Use http://127.0.0.1:4173/portal for the current side preview, http://127.0.0.1:5173/portal for Vite development, and your HTTPS address ending in /portal after deployment. Add only the environments you use.
5. Copy .env.example to .env.local. Set VITE_SUPABASE_URL to the project URL and VITE_SUPABASE_PUBLISHABLE_KEY to the project's publishable key. Keep the Google client secret in Supabase. Restart npm run dev or rebuild with npm run build for the side preview. Hosting must serve dist over HTTPS with SPA fallback for /portal and /doctor.
6. Open **Book an appointment** and test **Continue with Google**. Have the doctor sign in once, then copy his user UUID from Supabase Authentication → Users. Run the following in the SQL editor with that UUID and have him reopen Doctor sign-in. His account will see **Doctor Dashboard**.

```sql
insert into public.clinic_admins (user_id)
values ('REPLACE-WITH-DOCTOR-USER-UUID')
on conflict do nothing;
```

The site only shows a private dashboard to registered doctor accounts. Patients see only their own appointments. The public website shows clinic information and directions. Signed-in users can view clinic hours, live availability, and unbooked times in the portal. A unique database index prevents double booking and releases cancelled slots. Before launch, verify with separate doctor and patient accounts.

## Password sign-in

Patients and doctors can sign in with a password after setting one in Account settings. The form asks for a code sent to the verified email. Connect custom SMTP for delivery to patients and enable Secure password change in the Email provider settings. Supabase enforces reauthentication for older sessions and treats sessions created in the last 24 hours as recent. Doctor access remains a database role assigned to an individual user ID. There is no public doctor signup.

Doctors can use Patients to find people with prior appointments or book for someone who has already signed in with their verified email. The schedule and patient directory are doctor-only. Appointment notifications are stored for the patient and registered doctors. Browser alerts are optional and work while the doctor keeps the dashboard open.

## Enable patient email login

Configure custom SMTP in Supabase Auth to deliver sign-in links to patients. Keep the default Magic Link template with its confirmation link, disable email link tracking, and test delivery with a patient account. Once ready, set VITE_EMAIL_SIGN_IN=true in the build environment. Patients should open the link in the same browser that requested it. The Doctor sign-in page uses Google and checks the registered doctor role. See the [Supabase SMTP guide](https://supabase.com/docs/guides/auth/auth-smtp).

## Enable automatic WhatsApp alerts

1. Set up an official WhatsApp Business Platform sender and approve a fixed-text template such as “A new dental appointment has been booked. Sign in to your clinic dashboard for details.” Use a sender distinct from the doctor's recipient number and obtain the recipient's opt-in. The template contains no patient information.
2. Set Edge Function secrets in Supabase. Use BOOKING_WEBHOOK_SECRET (a long random value), WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, DOCTOR_WHATSAPP_NUMBER (international digits including country code), WHATSAPP_BOOKING_TEMPLATE, WHATSAPP_GRAPH_VERSION (the supported Graph API version), and optionally WHATSAPP_TEMPLATE_LANGUAGE (defaults to en).
3. Deploy the function with `supabase functions deploy booking-alert --no-verify-jwt`. The function authenticates the webhook with BOOKING_WEBHOOK_SECRET.
4. In Supabase Database Webhooks, create an INSERT webhook on public.clinic_booking_alerts. POST to the project's booking-alert function URL with Content-Type application/json and x-booking-webhook-secret set to the same secret.
5. Make a test booking and verify the actual message arrives. The webhook sends a single delivery attempt for each new booking. The doctor's dashboard retains the booking if the WhatsApp request fails. Check Edge Function and webhook logs for failures.

## Install on a phone

Open the HTTPS production URL. On Android, use the browser menu to install or add the app to the home screen. On iPhone, open in Safari, use Share, and select Add to Home Screen. Booking and live availability require a connection.
