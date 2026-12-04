# AI Seller Ecosystem — Web Workspace

Next.js App Router frontend for the personal testing workspace.

## Run locally

```bash
cd apps/web
cp .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000.

## Supabase Auth setup

Set these public variables in `.env.local` and the production service environment:

- `NEXT_PUBLIC_SITE_URL` (`https://seller.puseta.website` in production)
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

In Supabase Dashboard → Authentication → URL Configuration:
- Set Site URL to `https://seller.puseta.website`.
- Add `https://seller.puseta.website/auth/callback` to Redirect URLs.
- For local development, also add `http://localhost:3000/auth/callback`.

The application uses `@supabase/ssr` with cookie-based PKCE sessions. Protected routes are checked in Next.js 15 middleware with `auth.getClaims()`. The browser uses only the publishable key. Never expose a secret/service-role key through a `NEXT_PUBLIC_` variable.

## Current scope

- Responsive personal workspace shell and navigation.
- Email/password sign-up and sign-in.
- Cookie-based SSR session refresh and protected workspace routes.
- Sign-out endpoint.
- Demo AI chat, agent configuration, CRM contacts, workflow toggles and funnel preview remain client-side prototypes.
- No AI provider, Telegram, or persistent business data integration yet.

## Important

Authentication is connected to Supabase Auth, but organization provisioning and the FastAPI organization API are not yet wired into the signup flow. Do not enter provider API keys in the browser.

## Telegram mini app login (initData)

The workspace can be opened as a Telegram mini app (bot menu button → `https://seller.puseta.website/`).
In that case the browser runs inside an iframe on `web.telegram.org`, so:

- Supabase session cookies are written with `SameSite=None; Secure` (`lib/supabase/cookie-options.ts`),
  otherwise the browser never sends them inside the iframe and every navigation lands on `/login`.
- `/login` reads `Telegram.WebApp.initData` and posts it to `/api/auth/telegram`
  (`lib/telegram/init-data.ts` verifies the HMAC-SHA256 signature with the bot token stored in
  `integrations` + `integration_secrets`, and rejects data older than 24 hours).
- The handler issues a Supabase session, then the mini app redirects to `/`.

Server environment:

- `TELEGRAM_WEBAPP_ALLOWED_IDS` — comma-separated allow-list of Telegram user ids that may sign in
  through the mini app. Format `123456789` (new placeholder account `tg123456789@telegram.local`,
  membership `admin` in the bot's organization) or `123456789:owner@example.com` (login into an
  existing Supabase account). Empty or missing means every mini-app login is rejected with HTTP 403,
  and the password form is the only way in.
- Bot tokens are read from the `integrations` table (`kind = 'telegram'`, `status = 'connected'`);
  the bot that opened the mini app must be connected to the workspace.

Anything that mutates state through `/api/*` is protected against CSRF with an Origin/Referer check
(`lib/security/csrf.ts`), because `SameSite=None` cookies travel on cross-site requests. Telegram
webhooks (`/api/bot-replies/hook/*`) and `/api/auth/telegram` are exempt: they authenticate without
the session cookie.
