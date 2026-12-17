# AskAhead

A comfort companion for gynae tests (TVS, Pap smear, pelvic exam, mammogram, colposcopy, endometrial biopsy, breast ultrasound) for Indian women 30–60. Pebble, a felt guide, explains why the test is needed, what happens step by step, what to prepare and what to say, and helps her bring someone along on WhatsApp.

- **Stack:** Vite (vanilla JS), Three.js (3D Pebble + calm game), Supabase Auth (Google) + Postgres with row-level security, Vercel.
- **Data:** one `app_state` row per user (JSON of her tests, ticks, questions, history). Only she can read or write it. No email, no buddy number, no reports stored.
- **Install:** open the site on a phone → Share → Add to Home Screen. It opens full screen like an app.

## Run locally
```
npm install
cp .env.example .env.local   # add your Supabase URL + anon key
npm run dev                  # http://localhost:5173
```
Without the two env values the app runs in demo mode (simulated sign-in, sample data).

## Setup (once)
1. **Supabase:** new project (region Mumbai) → SQL Editor → run `supabase/schema.sql`.
2. **Google Cloud:** OAuth client (Web application). Redirect URI = the callback URL Supabase shows under Authentication → Providers → Google. Paste the Client ID + Secret into Supabase and enable Google.
3. **Supabase → Authentication → URL Configuration:** Site URL = your Vercel URL; add `http://localhost:5173/**` and `https://<your-app>.vercel.app/**` to Redirect URLs.
4. **Vercel:** import this repo (preset Vite), add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, deploy.

Not medical advice. Synthetic content only; red-flag symptoms route to a doctor.
