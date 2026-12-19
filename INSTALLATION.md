# Installation

## What you need

| Service | Needed for | Where |
| --- | --- | --- |
| Node.js 20 or newer | everything | nodejs.org |
| Supabase project | sign-in, saving leads | supabase.com |
| Serper key | finding leads | serper.dev |
| Google Cloud OAuth client | sign-in, Sheets, Gmail | console.cloud.google.com |
| Groq key | writing emails | console.groq.com |
| Calendly token | meetings (optional) | calendly.com |

n8n and Docker are optional. Without `N8N_WEBHOOK_URL`, emails go directly through Gmail.

## 1. Database

1. Open your project in Supabase and go to **SQL Editor**.
2. Paste the whole of [`supabase/setup.sql`](./supabase/setup.sql) and press **Run**.

This one file is enough for new and existing projects, and can be run again safely.

## 2. Google sign-in

1. In Google Cloud, enable the **Gmail**, **Google Sheets** and **Google Drive** APIs.
2. Create an OAuth client of type *Web application*. Add this redirect address:
   `https://YOUR-PROJECT-ID.supabase.co/auth/v1/callback`
3. While the app is in *Testing* mode, add your own address under **Test users**. Google ends
   the connection after 7 days in this mode, so you will have to sign in again.
4. In Supabase, open **Authentication > Providers > Google** and enter the client ID and secret.
5. In Supabase, open **Authentication > URL Configuration** and add
   `http://localhost:3000/auth/callback` to the redirect URLs.

The backend must use the **same** Google client ID and secret as Supabase. With a different
pair, access stops working after one hour.

## 3. Settings

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Fill in both files. The name, agency, website and phone shown in your emails are set in the
dashboard under **Settings**. The `TENANT_...` values are only the defaults. Never commit these two files.

## 4. Install and start

```bash
npm install                     # commit checks, in the main folder
cd backend && npm install
npm run setup:browser           # optional: reads websites that need a browser
npm run dev                     # http://localhost:5000
```

In a second terminal:

```bash
cd frontend && npm install
npm run dev                     # http://localhost:3000
```

Sign in with Google. If something is missing, the dashboard shows **Finish the setup** with
the exact step.

## 5. Get your first leads

1. Press **Find leads**, enter business types such as `Dentist, Plumber`, choose 25 leads.
2. Keep **Only save the leads** selected.
3. Open **My Leads** to filter, search and export them as a CSV file.

To email them, open **Campaigns** and run *AI Analysis*, *Generate Emails* and *Run Email
Campaign*. Emails the quality check is unsure about wait under **Review emails**.

## Who can sign in

The app is invite-only. `OWNER_EMAILS` on the backend (default `support@thedevscales.online`, commas for several) lists the owners. Owners can always sign in and, under **Settings → Who can sign in**, add or remove other Google accounts. Anyone else is turned away before their Google tokens are stored, and removing someone deletes their stored tokens at once. `OPEN_ACCESS=true` switches the lock off.

While the Google Cloud app is in "Testing", also add each person as a test user on the OAuth consent screen.

The public handbook is at `/handbook`.

## Email warm-up

The **Warm-up** page lets accounts in the app send each other everyday emails so Gmail learns to trust a new sending address. It needs the `warmup_messages` table (run `supabase/setup.sql` again) and at least two accounts with warm-up switched on. A background job runs every 5 minutes; `WARMUP_WORKER=false` stops it.

## Tests

```bash
cd backend && npm test
```

The tests simulate every outside service. They need no keys and cannot send email.

## Going live

- Backend: `npm run build`, then `npm start`. Set `NODE_ENV=production`, `FRONTEND_URL`,
  `BACKEND_URL` (public https address) and `TRACKING_SECRET`.
- Deploy the backend and the frontend together. Vercel only hosts the frontend; the backend
  needs a server that keeps running (for example Render or Railway).
- Run **one** copy of the backend. Running searches and send queues are kept in memory.
- Frontend: set `NEXT_PUBLIC_BACKEND_URL` to the backend's public address before building.
- Open and click tracking is only added to emails when `BACKEND_URL` is a public https address.
