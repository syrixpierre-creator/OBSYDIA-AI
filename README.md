<p align="center"><img src="frontend/public/obsydia-avatar.png" width="96" alt="OBSYDIA AI"></p>

<h1 align="center">OBSYDIA AI</h1>
<p align="center"><b>Think. Create. Build. Deploy.</b> · <i>Pensez. Créez. Construisez. Déployez.</i></p>
<p align="center">Created and developed by <b>Inconnu Boy Sensei</b> · inconnuboytech@gmail.com</p>

OBSYDIA AI is a full-stack AI workspace: streaming conversations, an AI coding agent that plans, generates, validates and packages complete projects, versioned ZIP artifacts, sandboxed live previews, image/document/ZIP/voice inputs, token-based plans with Stripe and PayPal, a developer API, referrals, teams, an admin console, and English/French localization. DeepSeek (`deepseek-v4-flash`) is the default AI provider through an OpenAI-compatible layer, MongoDB the database.

---

## Screenshots

| | |
|---|---|
| ![Landing](docs/screenshots/01-landing-hero.png) | ![Chat](docs/screenshots/06-chat-answer.png) |
| ![Project generated from chat](docs/screenshots/07-chat-project-generated.png) | ![Workspace with live preview](docs/screenshots/08-project-workspace.png) |
| ![Pricing](docs/screenshots/00-intro-animation.png) | ![API dashboard](docs/screenshots/13-api-dashboard.png) |
| ![Admin – provider keys](docs/screenshots/17-admin-provider-keys.png) | ![API documentation](docs/screenshots/19-api-docs.png) |

<p align="center">
<img src="docs/screenshots/23-mobile-landing.png" width="200"> <img src="docs/screenshots/24-mobile-chat.png" width="200"> <img src="docs/screenshots/25-mobile-sidebar.png" width="200">
</p>

<p align="center">
<img src="docs/screenshots/54-mobile-install-prompt.png" width="200"> <img src="docs/screenshots/55-mobile-install-steps-ios.png" width="200"> <img src="docs/screenshots/56-mobile-sidebar-narrow.png" width="200">
</p>

| | |
|---|---|
| ![Web search with sources](docs/screenshots/41-chat-web-search.png) | ![Generated PDF document](docs/screenshots/43-chat-document-pdf.png) |
| ![Custom assistant](docs/screenshots/49-assistant-chat.png) | ![Rewards and streaks](docs/screenshots/46-rewards.png) |
| ![Prompt library](docs/screenshots/50-prompt-library.png) | ![Public shared conversation](docs/screenshots/45-public-share.png) |

All screenshots are in [`docs/screenshots`](docs/screenshots). They were captured from the real application (real MongoDB, auth, token accounting, project engine, ZIP packaging and sandboxed preview). The AI replies shown came from a local OpenAI-compatible stand-in, because the AI provider API was not reachable from the build sandbox.

---

## Table of contents

1. [Features](#features)
2. [Architecture](#architecture)
3. [Requirements](#requirements)
4. [VPS one-command installation](#vps-one-command-installation)
5. [Updating, backup, restore](#updating-backup-and-restore)
6. [Environment variables](#environment-variables)
7. [AI provider (DeepSeek) and multiple keys](#ai-provider-deepseek-and-multiple-keys)
8. [AI personalization](#ai-personalization)
9. [MongoDB](#mongodb)
10. [Email (SMTP / Gmail)](#email)
11. [Stripe](#stripe) · [PayPal](#paypal)
12. [Developer API](#developer-api)
13. [Render deployment](#render-deployment)
14. [UptimeRobot](#uptimerobot)
15. [Local development and tests](#local-development-and-tests)
16. [Security](#security)
17. [Troubleshooting](#troubleshooting)
18. [Community and engagement features](#community-and-engagement-features)
19. [Français — résumé](#français--résumé)

---

## Features

| Area | What is implemented |
|---|---|
| **Chat** | SSE streaming, context retention, stop, regenerate, edit & resend, copy response/code, feedback, read-aloud, Markdown + GFM tables + LaTeX (KaTeX) + syntax highlighting, rename/delete/pin/search, per-message token usage |
| **Identity** | Configurable name, personality, system prompt and welcome message (`.env` defaults + admin overrides). Creator answer enforced: *"I was created by Inconnu Boy Sensei, the developer and founder of OBSYDIA AI."* (FR included) |
| **Project builder** | Plan → generate in batches → validate (JS syntax via acorn, JSON, missing HTML assets, placeholders) → automatic fix pass → package. Targeted AI edits that inspect existing files and preserve the rest. File explorer, CodeMirror editor, create/rename/delete files, team sharing |
| **Artifacts** | Real ZIPs with folder structure, README and `.env.example` (real `.env` files are refused), every version kept with snapshot, restore any version, SHA-256, signed links valid 15 minutes and bound to the user |
| **Live preview** | Desktop / tablet / mobile / fullscreen / new tab / refresh. Served with `CSP: sandbox` in an iframe **without** `allow-same-origin`, so the code runs in an opaque origin, in the visitor's browser, never on the server. Signed, expiring preview tokens |
| **Inputs** | PNG/JPG/WEBP (vision when the model supports it), PDF and TXT text extraction, source files, ZIP inspection with bomb, traversal, symlink and entry-count protection, "open ZIP as project", voice recording → transcription (configurable OpenAI-compatible provider) |
| **Plans & tokens** | Free 25k/7 days, Pro 60k/7 h ($1.99), Premium 300k/7 h ($5), Custom (contact). Atomic reservations prevent concurrent overspending; allowance then bonus; lazy server-side resets; every transaction recorded |
| **Payments** | Stripe Checkout subscriptions and PayPal subscriptions; signed webhooks with idempotency; plan activated **only** after the provider confirms payment; renewals, failures (past due), cancellation, refunds, payment history |
| **Developer API** | `obs_live_…` keys (hashed, shown once), regenerate/revoke, per-key rate limits by plan, usage & error history, `/api/v1/chat` (+ `/chat/completions` alias for OpenAI SDKs), `/models`, `/usage`, `/files` |
| **Growth** | Referral links; 10,000 bonus tokens per 5 verified referrals, granted exactly once (unique milestone index); self/duplicate/same-network referrals rejected; promo codes (percent/fixed, plan restrictions, expiry, max uses, history) |
| **Teams** | Premium owner + up to 3 invited members (enforced server-side, counting pending invites), email-bound invitations, editor/viewer roles, shared projects. Tokens stay individual |
| **Admin** | Stats, users (search, plan, role, suspend/reactivate, token adjustments), AI configuration, unlimited AI provider key manager (add/test/enable/disable/remove, health, cooldowns, usage, last error), plans & limits, promo codes, payments, subscriptions, teams, referrals, audit log |
| **Personalised AI** | Each user can give the AI their own name and picture (Settings → Preferences). Only the display changes: a locked persona layer keeps the platform personality, rules and creator answer, sanitises names, strips tag injection and ends every prompt with a core-rules reminder |
| **Assistants** | Custom assistants (name, picture or monogram, colour, instructions, up to 4 starters, up to 5 knowledge files). Private, link-shared (`/a/<slug>`, every plan) or listed in the public gallery (Premium and Custom). Usage counters, admin feature/hide |
| **Sharing** | Read-only public link for any conversation (`/s/<slug>`), Open Graph preview, view counter, WhatsApp/Telegram/native share, sign-up CTA carrying the author's referral code |
| **Web search** | Optional per message, Tavily, Brave or SearXNG, numbered citations and source chips, daily quota per plan |
| **Memory** | Durable facts learned from chat (opt-out per user), view/add/delete/clear in Settings, capped per user |
| **Documents** | PDF, Word, PowerPoint and Excel files generated from a prompt and downloadable from the chat |
| **Publishing** | One-click publish of a static project to `<slug>.<your-domain>` with automatic HTTPS (Caddy on-demand TLS), badge on Free, limits per plan |
| **Rewards** | Daily bonus, 7-day streak bonus, 13 badges, leaderboards (streaks, referrers, prompt creators) |
| **Prompt library** | Community prompts by category, likes, featured by admins, one-click use |
| **Mobile app (PWA)** | Installable on iPhone/iPad (Safari → Share → Add to Home Screen), Android (Chrome WebAPK) and desktop. Install prompt on first visit, offline shell, splash screens, push notifications (announcements, streak reminders) |
| **Voice** | Browser dictation for every plan, hands-free voice mode (speak → answer read aloud) |
| **Telegram** | Link your account to the bot and chat from Telegram with your own token balance |
| **i18n** | Entire UI, errors and transactional emails in English and French; AI replies in the user's language |
| **Deployment** | Docker image, Compose stack (app + MongoDB 7 + Caddy with automatic HTTPS), idempotent installer, update/backup/restore/healthcheck scripts, `render.yaml`, GitHub Actions CI |

## Architecture

```
┌──────────── Caddy (80/443, automatic Let's Encrypt) ────────────┐
│                                                                  │
│   Node.js 22 · Express 5 · TypeScript   (single container)       │
│   ├─ /            React 19 SPA (Vite build, served statically)   │
│   ├─ /api/*       session API (httpOnly cookie + CSRF token)     │
│   ├─ /api/v1/*    developer API (Bearer obs_live_…)              │
│   ├─ /api/webhooks Stripe / PayPal (raw body, signature check)   │
│   └─ /preview/*   sandboxed project files (signed tokens)        │
│        │                                                         │
│        ├── ProviderManager ──► DeepSeek (OpenAI-compatible)      │
│        ├── MongoDB 7 (Mongoose)                                  │
│        └── /data volume: uploads + ZIP artifacts                 │
└──────────────────────────────────────────────────────────────────┘
```

```
backend/            Express API (src/config, lib, middleware, models, routes, services) + tests
frontend/           React app (pages, components, i18n, styles)
infrastructure/     Caddy templates
docs/               screenshots and operational docs
Dockerfile · docker-compose.yml · install.sh · update.sh · backup.sh · restore.sh · healthcheck.sh · render.yaml · .env.example
```

I chose one Node service that serves both the API and the built frontend over a separate Next.js server. That gives one image, one process to monitor, the same origin for cookies and CSRF, and the simplest reliable deployment on a small VPS and on Render.

## Requirements

- **VPS:** Ubuntu 20.04+ or Debian 11+, x86_64 or arm64, 2 GB RAM recommended (the installer offers a swap file under 1.5 GB), 6 GB free disk, ports 80/443 open.
- **Local development:** Node.js 22+, MongoDB 6+ (or Docker).

## VPS one-command installation

```bash
curl -fsSL https://raw.githubusercontent.com/syrixpierre-creator/OBSYDIA-AI/main/install.sh | sudo bash
```

With a domain and keys, non-interactively:

```bash
curl -fsSL https://raw.githubusercontent.com/syrixpierre-creator/OBSYDIA-AI/main/install.sh \
  | sudo DOMAIN=obsydia.example.com ACME_EMAIL=inconnuboytech@gmail.com AI_API_KEYS="sk-1,sk-2" bash
```

The installer:

1. verifies the OS, architecture, RAM and disk;
2. installs Docker Engine and the Compose plugin if missing;
3. clones the repository to `/opt/obsydia-ai`, or updates an existing installation;
4. creates `.env`, generating `JWT_SECRET`, `SESSION_SECRET`, `ENCRYPTION_KEY` and the MongoDB password. Values that already exist are **never overwritten**;
5. asks for the domain, DeepSeek API keys and admin email (reading from `/dev/tty`, so it works with `curl | bash`);
6. writes the Caddy config: HTTPS for a domain, plain HTTP on the server IP otherwise. It warns if DNS does not point to the server;
7. takes a safety backup before upgrading an existing installation;
8. builds and starts the containers, with persistent volumes for MongoDB, uploads/artifacts and certificates;
9. waits for `/health` (database connected, indexes created, admin account created);
10. **reports HTTPS as active only after a successful request to `https://DOMAIN/health`**;
11. prints the URL, admin email and the generated admin password.

Re-running the same command is safe: it is idempotent.

### Everyday operations

```bash
cd /opt/obsydia-ai
docker compose ps
docker compose logs -f            # or: docker compose logs -f app
docker compose restart
docker compose up -d --build
docker compose down               # stops containers, keeps volumes (data is safe)
./healthcheck.sh
```

Never use `docker compose down -v` in production: `-v` deletes the database volume.

## Updating, backup and restore

```bash
sudo /opt/obsydia-ai/update.sh                                     # backup → pull → rebuild → health check
sudo /opt/obsydia-ai/backup.sh                                     # → backups/obsydia-YYYYMMDD-HHMMSS.tar.gz
sudo /opt/obsydia-ai/restore.sh backups/obsydia-20261101-144305.tar.gz            # asks you to type RESTORE
sudo /opt/obsydia-ai/restore.sh backups/obsydia-….tar.gz --with-env --yes         # also restore .env, no prompt
```

A backup contains a gzip `mongodump` archive, the `/data` volume (uploads and ZIP artifacts) and a copy of `.env`. The last 14 are kept (`BACKUP_KEEP`). Copy them off the server, for example via `scp` or a cron job to object storage. A daily backup with cron:

```
15 3 * * * root /opt/obsydia-ai/backup.sh --quiet
```

## Environment variables

See [`.env.example`](.env.example). Every variable is validated at startup, and the server refuses to start with a clear message if a value is invalid or a production secret is missing or weak. Secrets are never sent to the browser: the frontend only receives `/api/public/config`.

Key groups: identity (`APP_*`, `AI_*`), provider (`AI_*`, `TRANSCRIPTION_*`), database (`MONGODB_URI` or `MONGO_ROOT_*`), secrets, SMTP, Google OAuth, Stripe, PayPal, domain, plan limits (`FREE_/PRO_/PREMIUM_TOKEN_LIMIT`, `*_RESET_HOURS`, prices), referrals, teams, upload limits.

## AI provider (DeepSeek) and multiple keys

- Default provider **DeepSeek**: base URL `https://api.deepseek.com`, model **`deepseek-v4-flash`**, through the official `openai` SDK with a custom `baseURL`. Flash is DeepSeek's fast, low-cost model; its *thinking* mode is disabled by default (`AI_EXTRA_BODY`) so answers do not spend extra reasoning tokens. Set `AI_MODEL=deepseek-v4-pro` (or add it to `AI_MODELS`) for harder tasks.
- If the API refuses the `thinking` parameter, the manager drops it automatically and keeps working.
- Any OpenAI-compatible provider works: set `AI_PROVIDER`, `AI_BASE_URL`, `AI_MODEL` and `AI_API_KEYS`. Older `XKIRO_*` variables are still honoured when `AI_PROVIDER=xkiro`.
- **Unlimited keys:** `AI_API_KEYS=["sk-1","sk-2",…]` in `.env` (comma-separated also accepted), plus any number added in **Administration → Provider keys** (encrypted with AES-256-GCM, shown masked, never logged). Dashboard keys are stored per provider, so keys saved for another provider are not used.
- **Selection:** round-robin across enabled keys that are not cooling down. **429:** cooldown for `Retry-After` (or exponential backoff), then another authorized key. **401/403:** key quarantined 30 minutes. **5xx/timeouts:** backoff, then another key. **4xx:** not retried.
- Model overrides saved in the admin are tied to the provider they were saved for; after switching provider, the new provider's model is used until you save again.
- Per-key stats (requests, errors, 429s, tokens, last success/error, latency) are persisted daily in `provider_usage`. Provider-side quotas are shown as *Unavailable* when the provider does not expose them.

## AI personalization

Defaults come from `AI_DISPLAY_NAME`, `AI_PERSONALITY`, `AI_SYSTEM_PROMPT` (multiline via `\n` or quotes), `AI_WELCOME_MESSAGE` and `AI_DEFAULT_LANGUAGE`. Administrators can override them, as well as the model list and output limits, in **Administration → AI configuration**. *Reset to .env* restores the defaults. The creator-identity rules are appended automatically, whatever the prompt.

## MongoDB

Collections: `users, sessions, verification_tokens, conversations, messages, pinned_conversations, projects, project_files, artifacts, artifact_versions, uploaded_files, subscriptions, payments, webhook_events, promo_codes, promo_redemptions, token_balances, token_transactions, api_keys, api_usage, referrals, referral_rewards, teams, team_members, invitations, admin_settings, provider_keys, provider_usage, audit_logs`. Indexes and unique constraints are created at startup. TTL indexes expire verification tokens, sessions and old API usage. Balance changes use atomic `findOneAndUpdate` with `$expr` guards and pipeline updates.

On the VPS, MongoDB runs in Compose with authentication and is **not exposed** outside the Docker network. On Render, use MongoDB Atlas.

## Email

Gmail: enable 2-step verification, create an *App Password*, then:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=inconnuboytech@gmail.com
SMTP_PASSWORD=<app password>
SMTP_FROM=inconnuboytech@gmail.com
```

Templates (EN/FR): welcome, verification code + link, password reset, email change, subscription activated, payment succeeded, payment failed, subscription cancelled, referral reward, team invitation. Without SMTP in production, emails are not sent and the installer warns you.

## Stripe

1. Set `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`.
2. Dashboard → Developers → Webhooks → add endpoint `https://YOUR_DOMAIN/api/webhooks/stripe` with these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`.
3. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`, then run `update.sh`.

Prices come from the plan settings, so no Stripe products need to be created in advance. Promo codes become single-use Stripe coupons.

## PayPal

1. Create a REST app (developer.paypal.com → Apps & Credentials) and set `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` and `PAYPAL_MODE` (`sandbox`/`live`) in `.env`. `APP_URL` must be HTTPS.
2. Run `sudo ./scripts/paypal-setup.sh`. It creates the product, the Pro and Premium monthly plans (prices from `PRO_PRICE_USD`/`PREMIUM_PRICE_USD`) and the webhook, writes `PAYPAL_PLAN_ID_PRO`, `PAYPAL_PLAN_ID_PREMIUM` and `PAYPAL_WEBHOOK_ID` into `.env`, and restarts the app. It is safe to re-run: existing IDs are kept.

Webhooks are verified through PayPal's `verify-webhook-signature` API. Promo discounts apply to the first billing cycle through a plan override.

## Developer API

The full documentation, with cURL, Node.js, Python, PHP, streaming and OpenAI-SDK examples, schemas, limits and error codes, is **built into the site at `/docs`** (EN/FR).

```bash
curl https://YOUR_DOMAIN/api/v1/chat \
  -H "Authorization: Bearer $OBSYDIA_API_KEY" -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"Hello"}],"stream":false}'
```

```js
import OpenAI from "openai";
const client = new OpenAI({ apiKey: process.env.OBSYDIA_API_KEY, baseURL: "https://YOUR_DOMAIN/api/v1" });
```

**Token accounting:** each request reserves the estimated prompt tokens plus `max_tokens`. When it finishes, the provider-reported `prompt_tokens + completion_tokens` are charged and the rest is released. When the provider reports no usage, an estimate (about 3.6 characters per token, images about 1,100 tokens) is charged and flagged `estimated`. Attachments count as input. Usage comes from the plan allowance first, then from bonus tokens. Bonus tokens are never reset.

## Render deployment

1. Push the repository, then in Render: **New → Blueprint** and select it (`render.yaml`).
2. Fill the `sync: false` values: `APP_URL` (e.g. `https://obsydia-ai.onrender.com`), `MONGODB_URI` (Atlas), `ADMIN_PASSWORD`, `AI_API_KEYS`, SMTP, Stripe and PayPal.
3. Build: `npm ci --include=dev && npm run build` · Start: `npm start` · Health check: `/health`.
4. The blueprint uses the **Starter** plan with a 5 GB persistent disk at `/var/data` for uploads and ZIPs. On the Free plan there is no persistent disk (uploaded files and artifacts are lost on restart) and the service sleeps after inactivity.

Graceful shutdown handles `SIGTERM`, CORS is limited to `APP_URL` plus `CORS_ORIGINS`, and logs are JSON on stdout (pino).

## UptimeRobot

Create an **HTTP(s)** monitor on `https://YOUR_DOMAIN/health` with a 5-minute interval and the keyword `"status":"ok"`. The endpoint is lightweight: it returns 200 when MongoDB is connected and 503 otherwise. On Render Free, UptimeRobot only *observes* availability. It does not guarantee uptime, and cold starts of 30–60 seconds can still happen. Use a paid instance or the VPS for production.

## Local development and tests

```bash
npm install
docker run -d --name obsydia-mongo -p 27017:27017 mongo:7.0
cp .env.example .env    # set MONGODB_URI=mongodb://127.0.0.1:27017/obsydia, the 3 secrets, NODE_ENV=development, APP_URL=http://localhost:5173
npm run dev             # API on :8080, Vite on :5173 (proxied)
```

In development without SMTP, verification codes are printed in the server log.

```bash
npm run typecheck
MONGODB_TEST_URI=mongodb://127.0.0.1:27017/obsydia-test npm test
```

**61 tests.** The 39 unit tests cover config validation, unlimited keys, encryption, signed links, provider rotation, Retry-After, failover, timeouts, stream adaptation, creator identity, the project file protocol, validation, ZIP bombs/traversal/symlinks, file sniffing and emails. The 22 integration tests run against a real MongoDB and cover signup/verify/login/lockout/CSRF/NoSQL injection, streaming chat, regenerate/edit/pin/search, cross-account isolation, insufficient balance, provider outage, concurrent token reservations, resets, referral rewards (exactly once), developer API keys and `/api/v1`, team limits and permissions, project generation → ZIP → signed download → sandboxed preview → AI edit → restore, upload validation, admin controls and Stripe webhook signature/idempotency/lifecycle. Without `MONGODB_TEST_URI`, `mongodb-memory-server` is used if it can download a binary; otherwise the integration suite is skipped. CI runs everything with a MongoDB service.

## Security

- Passwords hashed with bcrypt (cost 12). Constant-time login, an 8-failure lockout, and rate limits on auth, chat, uploads, checkout and the API (Redis-backed when `REDIS_URL` is set).
- Sessions: a signed JWT inside an httpOnly, SameSite=Lax cookie (Secure in production), tracked server-side so they can be revoked. Password change and reset revoke all sessions.
- CSRF double-submit token on every state-changing `/api` request. Webhooks rely on signatures; `/api/v1` uses Bearer keys.
- NoSQL injection: `$`/`.` keys are stripped from bodies and queries, all inputs are validated with zod, and regex input is escaped.
- Helmet CSP (`script-src 'self'`), HSTS on HTTPS, `X-Content-Type-Options`, frame restrictions.
- Ownership checks on every conversation, message, project, file, artifact, subscription and key (other users get 404). Team access respects roles.
- Uploads: magic-byte detection, plan-based size limits, ZIP limits (entries, total size, ratio, actual decompressed bytes), path traversal and symlink rejection.
- Generated code runs **only** in the visitor's browser inside a sandboxed, opaque-origin iframe served with `CSP: sandbox`, never on the server. For stronger isolation, set `PREVIEW_URL` to a separate subdomain.
- API keys are stored as SHA-256 hashes; provider keys with AES-256-GCM.
- Audit log for auth events, admin actions, key management, billing and team changes.
- `.env` is git-ignored, and secrets are never logged (pino redaction plus key scrubbing).

## Troubleshooting

| Symptom | Fix |
|---|---|
| Installer: "does not resolve" / HTTPS pending | Create an A record for the domain pointing to the server IP, open 80/443, re-run `install.sh`; check `docker compose logs caddy` |
| App not healthy | `docker compose logs app`. Invalid configuration is listed variable by variable |
| "AI provider has not been configured" | Add keys in `.env` (`AI_API_KEYS`) or in Admin → Provider keys, then use **Test** |
| All keys in *cooldown* | The provider returned 429 with Retry-After; wait, or reset the cooldown from the admin page after checking your quota |
| Users never receive codes | Configure SMTP (Gmail requires an App Password) and run `update.sh` |
| Paid plan not activated | Check the webhook endpoint and secret; Stripe/PayPal delivery logs; `webhook_events` collection |
| Voice button says "not configured" | Set `TRANSCRIPTION_BASE_URL`/`TRANSCRIPTION_API_KEY` (any OpenAI-compatible `/audio/transcriptions`) |
| Preview shows "not previewable" | The project has no HTML entry; ask OBSYDIA to "add a preview page" |

---

## Community and engagement features

All of these work out of the box except the four that need an external service:

| Feature | What to set in `.env` | Then |
|---|---|---|
| Web search | `TAVILY_API_KEY` (free tier at tavily.com) **or** `BRAVE_SEARCH_API_KEY` **or** `SEARXNG_URL` | `sudo ./update.sh` |
| Published websites | `SITES_BASE_DOMAIN=example.com` and a DNS record `*` (A) → your server IP | `sudo ./update.sh` (Caddy reloads; certificates are issued on first visit, only for slugs that exist) |
| Telegram bot | `TELEGRAM_BOT_TOKEN` from @BotFather (`APP_URL` must be HTTPS) | `sudo ./update.sh`; the webhook and commands are registered automatically |
| Push notifications | nothing: VAPID keys are generated and stored on first start (or set `VAPID_*`) | On iOS, push works only from the installed app (iOS 16.4+) |

### Card payments on the site

With `STRIPE_PUBLISHABLE_KEY` set (next to `STRIPE_SECRET_KEY`), the payment form opens inside OBSYDIA instead of redirecting to a Stripe page. It shows every payment method enabled in the Stripe dashboard that supports monthly USD subscriptions (cards, Apple Pay, Google Pay, Link…), as tabs the customer picks from. The site's domain is registered for Apple Pay and Google Pay automatically on the first payment. Without the publishable key, the hosted Stripe Checkout page is used as before.

### Pix and Boleto

Pix and Boleto only work in Brazilian reais and cannot renew monthly, so they are offered as a separate prepaid option next to the card subscription. The plan's USD price is converted at the live rate (open.er-api.com, falling back to frankfurter.dev, cached for one hour) and charged in BRL. A paid Pix or Boleto gives `STRIPE_BRL_DAYS` days (30 by default, no automatic renewal); paying again for the same plan extends it. Pix confirms within seconds; Boleto can take up to 3 business days. Activation comes from the `payment_intent.succeeded` webhook event, so add that event to the Stripe webhook. Needs a Stripe account that can accept Pix and Boleto (a Brazilian account) and `STRIPE_PUBLISHABLE_KEY`.

| Variable | Default | Meaning |
|---|---|---|
| `STRIPE_BRL_ENABLED` | `true` | Offer the Pix/Boleto option |
| `STRIPE_BRL_METHODS` | `pix,boleto` | Methods to offer |
| `STRIPE_BRL_DAYS` | `30` | Days of access per payment |
| `BRL_RATE_MARGIN_PERCENT` | `0` | Percentage added to the exchange rate |
| `BRL_RATE_FALLBACK` | `0` | Rate used if no rate source answers (0 = refuse the payment) |

### Sharing the server with other websites

If the server already runs Caddy (installed with apt, as a system service) for other websites, do not let the bundled Caddy take ports 80/443. Set `PROXY_MODE=system` in `.env` and run `sudo ./update.sh`: the bundled Caddy container is removed, the app listens on `127.0.0.1:APP_HOST_PORT` (8787 by default), and `/etc/caddy/obsydia.caddy` is written and imported into `/etc/caddy/Caddyfile`. With `SITES_BASE_DOMAIN` set, an `on_demand_tls` option is added to the global block. The existing sites are left as they are; the Caddyfile is backed up first, checked with `caddy validate` and restored automatically if the check fails.

If another proxy already owns ports 80/443 (nginx, Traefik, or a Caddy running in another container), set `PROXY_MODE=none`: only `app` and `mongo` run, and your proxy forwards the domain to `127.0.0.1:APP_HOST_PORT`, or to `obsydia-app-1:8080` if it runs in Docker on the `obsydia_default` network.

### Telegram without a website account

People who write to the bot without a linked account get a Telegram-only account automatically (no email, no password) on the Free plan. `/plans` shows Pro and Premium with the same token quota and reset interval as on the website, and they pay inside Telegram with Stars (currency `XTR`, no payment provider needed). A payment gives `TELEGRAM_PLAN_DAYS` days (30 by default, no auto-renewal); paying again for the same plan extends it. If the person later links a website account with `/start CODE`, their conversations, payments and any higher Telegram plan move to that account.

| Variable | Default | Meaning |
|---|---|---|
| `TELEGRAM_GUEST_ACCOUNTS` | `true` | Create Telegram-only accounts for unknown chats |
| `TELEGRAM_STARS_ENABLED` | `true` | Sell plans with Telegram Stars |
| `TELEGRAM_STARS_PRO` | `250` | Price of Pro in Stars (about $1.99) |
| `TELEGRAM_STARS_PREMIUM` | `628` | Price of Premium in Stars (about $5) |
| `TELEGRAM_PLAN_DAYS` | `30` | Days of access per payment |

Bot commands: `/plans`, `/balance`, `/account`, `/new`, `/paysupport`, `/terms`. Stars payments appear in the admin payments list with provider `telegram`.

Daily bonus (`DAILY_BONUS_TOKENS`, `STREAK_BONUS_TOKENS`, `STREAK_BONUS_EVERY`), memory (`MEMORY_ENABLED`, `MEMORY_MAX_ITEMS`) and search quotas (`SEARCH_FREE_DAILY`, `SEARCH_PAID_DAILY`) are tunable. The admin **Community** tab shows counts, the active services, and lets you feature or hide assistants, prompts and sites.

The public API reports branded model ids (`obsydia-1`, `obsydia-1-b`, …); the underlying provider model is never exposed to users.

## Français — résumé

**OBSYDIA AI** est une plateforme IA complète créée par **Inconnu Boy Sensei**, son développeur : discussions en streaming, agent de développement qui planifie, génère, valide et empaquette des projets, ZIP versionnés, aperçu en direct isolé, fichiers/images/ZIP/voix, offres à jetons (Free, Pro 1,99 $, Premium 5 $, Sur mesure), Stripe et PayPal, API développeur documentée sur `/docs`, parrainage, équipes, administration et interface bilingue.

**Installation VPS en une commande :**

```bash
curl -fsSL https://raw.githubusercontent.com/syrixpierre-creator/OBSYDIA-AI/main/install.sh | sudo bash
```

**Mise à jour :** `sudo /opt/obsydia-ai/update.sh` · **Sauvegarde :** `sudo /opt/obsydia-ai/backup.sh` · **Restauration :** `sudo /opt/obsydia-ai/restore.sh <fichier>` · **État :** `./healthcheck.sh`.

Les clés DeepSeek s'ajoutent sans limite dans `.env` ou dans *Administration → Clés fournisseur* (chiffrées). L'identité de l'IA (nom, personnalité, prompt, message d'accueil) se configure dans `.env` puis peut être modifiée depuis le tableau de bord.

---

© OBSYDIA AI · Inconnu Boy Sensei · inconnuboytech@gmail.com
