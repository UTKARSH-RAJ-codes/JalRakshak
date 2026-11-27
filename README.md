# JalRakshak: Vercel + Supabase backend

This project starts from the uploaded `index.html` and keeps its original browser features and API paths:

- `POST /api/user/location` saves a GPS fix.
- `GET /api/user/weather?lat=...&lon=...` gets current weather from Open-Meteo.
- `GET /api/user/risk?lat=...&lon=...` returns a simple weather-signal screening level.
- `GET /api/user/contacts?session_id=...` loads trusted contacts.
- `POST /api/user/contacts` adds a trusted contact to this browser session.
- `POST /api/user/sos` records an incident and attempts configured SMS/email/webhook notifications.
- `POST /api/chat` calls the OpenAI Responses API for disaster-safety guidance.
- `/admin` is a token-protected responder console.

## Important safety and deployment limits

This is a starter implementation, not a certified emergency dispatch service. A saved SOS is not proof that responders were notified or that anyone acted. The API returns separate notification statuses (`accepted_by_provider`, `not_configured`, or `failed`). Provider acceptance is not proof of delivery/read. For immediate danger in India, call **112** directly and follow local authorities.

The browser currently identifies an anonymous session using a random ID in `localStorage`. This is useful for a prototype, but it is not strong user authentication. Anyone who obtains a session ID could potentially act as that session. Before real public deployment, add Supabase Auth, verify contact ownership (OTP), add durable rate limiting/abuse controls, privacy/retention controls, monitoring, and independent emergency-service review. Do not use this starter as the sole emergency communications channel.

## 1. Create Supabase project

1. Create a project at <https://supabase.com>.
2. Open **SQL Editor -> New query**.
3. Paste all of `database.sql` and click **Run**.
4. Open **Project Settings -> API** (or API Keys). Copy the project URL and the server-side `service_role` key / secret key. Keep the service-role key private.
5. RLS is enabled on all tables and no public policies are created. Browser traffic goes to Vercel functions; only the server uses the service-role key. Never expose that key in HTML, JavaScript shipped to browsers, GitHub, or screenshots.

## 2. Configure environment variables

Copy `.env.example` to `.env.local` for local development. Fill in:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ADMIN_API_TOKEN` (generate a long random value)
- `OPENAI_API_KEY` and optionally `OPENAI_MODEL`

SOS notification safety switch:

- `SOS_TEST_MODE=true` is the default. In this mode SOS incidents are saved, but **no SMS, email, or webhook is sent**. Keep it on while testing.
- Change to `SOS_TEST_MODE=false` only after you have verified every provider using test destinations and have authorization to notify the listed contacts/responders.

Optional notification integrations:

- `RESEND_API_KEY`, `RESEND_FROM`, `SOS_ADMIN_EMAIL` for admin email alerts. Verify your sender domain with Resend before production sending.
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` for SMS to contacts. Twilio SMS is a paid service and number/country permissions apply.
- `SOS_WEBHOOK_URL` for an HTTPS endpoint you control and have authorized to receive emergency alerts.
- `EMERGENCY_CONTACTS_JSON` for organization-wide static contacts. Use valid international-format phone numbers for SMS.

OpenAI API usage is billed separately; a ChatGPT subscription does not include API credits. Open-Meteo weather calls do not require an API key. Vercel/Supabase free tiers have their own quotas and may change.

## 3. Run locally

Install Node.js 20 or newer, then from this folder:

```bash
npm install
cp .env.example .env.local
# edit .env.local with your real values
npm run check
npm run dev
```

Open the local URL printed by Vercel, usually <http://localhost:3000>.

## 4. Deploy on Vercel

1. Push this entire folder to a private GitHub repository.
2. In <https://vercel.com>, choose **Add New -> Project** and import the repository.
3. Keep the project root at the repository root. No framework preset/build command is needed for the static HTML + Functions setup.
4. In **Project -> Settings -> Environment Variables**, add the same variables from `.env.example` for Production (and Preview if needed). Never commit `.env.local`.
5. Deploy. Vercel automatically deploys files in `/api` as serverless functions.
6. After deployment, open `/api/health`. It reports which integrations are configured, not whether providers are fully verified.
7. Open `/` and test with a non-emergency test contact and test notification destinations only.

## 5. Configure both SOS notification paths

**Trusted-contact SMS:** Configure all three Twilio variables. Add contacts in the website's Emergency help section. The SMS path sends a location map link and incident code to each active contact. Twilio charges for messages; verify your account's destination-country permissions and use only contacts who consented.

**Administrator/responder notification:** Configure Resend and a verified sender (`RESEND_API_KEY`, `RESEND_FROM`, `SOS_ADMIN_EMAIL`). Optionally configure `SOS_WEBHOOK_URL` to notify an authorized responder system. A webhook should use HTTPS, authenticate requests, validate the payload, and acknowledge receipt. Do not point it at an unapproved government/dispatch endpoint.

If test mode is on, the incident is saved but all outbound notifications are marked `test_mode_not_sent`. If test mode is off and a provider is not configured, the incident is still saved but its notification status is `not_configured`. If provider API accepts a request, the status is `accepted_by_provider`, not `delivered`.

## 6. Admin/responder console

Visit `/admin`, paste the `ADMIN_API_TOKEN` value, then refresh. The console can list the latest 100 SOS incidents, open the map location, and save responder updates/status changes. Treat the token like a password. For a real multi-person team, replace this shared-token console with Supabase Auth roles and audit logging.

## 7. API smoke tests

After adding environment variables and running locally/deployed, check:

```bash
curl http://localhost:3000/api/health
curl "http://localhost:3000/api/user/weather?lat=30.3165&lon=78.0322"
curl "http://localhost:3000/api/user/risk?lat=30.3165&lon=78.0322"
```

GPS, contact saving, AI and SOS are best tested from the website because they use the browser session ID. **Do not press the SOS button as a live test with test mode disabled.** First use a dedicated test deployment, keep `SOS_TEST_MODE=true`, and test provider integrations with test numbers/inboxes before considering live notifications. Never send test alerts to real emergency responders.

## 8. Data and privacy notes

The browser shares precise GPS with this app only after the user grants browser location permission. The app saves submitted coordinates in Supabase. The chat endpoint forwards the user's message and, when supplied, coordinates rounded to three decimal places to OpenAI. Do not collect or retain more location data than needed; define deletion and retention policies before public launch. The starter does not currently delete old GPS or SOS records automatically.

## Files

- `index.html`: uploaded frontend, updated only to add contact management and pass its existing session ID to the contacts endpoint.
- `api/`: Vercel backend functions.
- `database.sql`: Supabase schema.
- `admin.html`: basic protected responder console.
- `manifest.webmanifest`, `sw.js`: PWA files required by the uploaded page.
- `.env.example`: environment variable template (no real secrets).
