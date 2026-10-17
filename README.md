# NeoBank

A demo retail banking app built with the **MEAN** stack (MongoDB, Express, Angular, Node) in an **Nx monorepo**. It's a learning project: no real money moves.

**Live demo:** https://neobank-sisir.onrender.com (log in with the demo button on the login page; the first visit after a quiet spell takes up to a minute while the free server wakes up). **API docs:** [/api/docs](https://neobank-sisir.onrender.com/api/docs/).

## Stack

| Layer      | Tech                                                         |
| ---------- | ------------------------------------------------------------ |
| Monorepo   | Nx 23                                                        |
| Frontend   | Angular 22 (standalone, zoneless, signals), NgRx SignalStore |
| UI         | Bootstrap 5.3 + ng-bootstrap, wrapped in `@neobank/web/ui`   |
| Backend    | Node 24, Express 5, Mongoose 9                               |
| Validation | Zod 4 schemas shared by API and web                          |
| Tests      | Vitest, Supertest, Playwright                                |
| Hosting    | Render (Docker, free) + MongoDB Atlas M0 (free)              |

## Layout

```
apps/
  api/          Express API (also serves the built Angular app in production)
  web/          Angular SPA
  web-e2e/      Playwright tests
libs/
  shared/models @neobank/shared/models  Zod schemas + types (API and web)
  shared/utils  @neobank/shared/utils   INR / paise helpers
  web/ui        @neobank/web/ui         nb-* components, themes, ThemeService
```

Lint rules enforce the boundaries: `scope:web` and `scope:api` may only import their own scope and `scope:shared`.

## Getting started

```bash
npm install
npm start            # Angular on http://localhost:4200 + API on :3333
```

No database setup is needed. With `MONGODB_URI` empty, the API uses the **Docker MongoDB** from `docker-compose.yml` if it is running (`docker compose up -d`; data survives restarts), and otherwise starts an **in-memory MongoDB replica set** whose data resets when the API restarts. The first log line says which one it chose. Set `MONGODB_URI` in `.env` to use any other database (see `.env.example`).

In development the API seeds these logins on every start:

| Who                    | Email               | Password     |
| ---------------------- | ------------------- | ------------ |
| Demo customer (Priya)  | `demo@neobank.dev`  | `Demo@1234`  |
| Second customer (Ravi) | `ravi@neobank.dev`  | `Demo@1234`  |
| Admin                  | `admin@neobank.dev` | `Admin@1234` |

The admin must set up two-step verification on the first sign-in. Scan the QR code with any authenticator app.

Priya has 6 months of history (salary, rent share, bills, transfers with Ravi). In production, demo data is controlled by `SEED_DEMO_DATA`, and an admin exists **only** if you set `ADMIN_PASSWORD`.

| Command         | What it does                          |
| --------------- | ------------------------------------- |
| `npm start`     | Run web + API with live reload        |
| `npm test`      | Unit tests for every project          |
| `npm run lint`  | Lint every project                    |
| `npm run build` | Production build of API and web       |
| `npm run e2e`   | Playwright tests (starts the servers) |
| `npm run graph` | Interactive project dependency graph  |

The dev server serves one language at `/` (English); `npx nx serve web --configuration=hi` serves Hindi. The production build has both, under `/en/` and `/hi/`. To change any text, see [Changing text and translations](docs/runbook.md#changing-text-and-translations).

## Conventions

- **Money is integer paise.** `₹1,050.00` is stored as `105000`. Display it with `<nb-amount>` or the `inr` pipe.
- **Validate at the edges with Zod.** The API uses `validateBody(Schema)`, and the web app parses responses with the same schema.
- **API errors** always have the shape `{ error: { code, message, fields? } }`.
- **Themes:** `ThemeService` sets `data-bs-theme` and `data-nb-theme` on `<html>`. To add a theme, edit `libs/web/ui/src/lib/styles/_themes.scss` and `THEMES` in `theme.service.ts`.
- **Forms:** use `<nb-form-field>` with `<input nbInput>` and `zodValidator(SharedSchema)`. Show API field errors with `applyServerErrors(form, error.fields)`.

## Features

- **Accounts:** savings and current accounts, simulated deposits and withdrawals, balances backed by an append-only double-entry ledger.
- **Transfers:** to your own accounts or saved beneficiaries, all-or-nothing in one MongoDB transaction, protected by idempotency keys and a ₹2,00,000 daily limit.
- **History and statements:** filters, search, IST dates, CSV export, and an accessible money in/out chart.
- **Security:** a short-lived access token in memory, a rotating refresh cookie, authenticator-app 2FA with backup codes (mandatory for admins), step-up codes for risky actions, password change, a devices list, a security activity log, and sign-out after 5 idle minutes.
- **Notifications:** money received, sign-ins from new devices, security changes and frozen accounts, in a bell with an unread count and as toasts.
- **English and Hindi:** the language in the address (`/en/`, `/hi/`), chosen from the saved choice or the browser; amounts, dates and errors follow it.
- **Admin:** stats, user search, freezing accounts with a required reason, and an audit log.
- **Speed:** public pages pre-built as HTML and hydrated; about 155 KB to start; Lighthouse (mobile, slow 4G) 87 for performance on the home page, 100 for accessibility, best practices and SEO.
- **Quality:** about 290 unit tests and 20 browser tests (including the language tests against the production build), a Docker smoke test, OpenAPI docs generated from the validation schemas.

## Documentation

| Document                                     | Read it for                                                          |
| -------------------------------------------- | -------------------------------------------------------------------- |
| [docs/architecture.md](docs/architecture.md) | How the pieces fit, with diagrams of the money and sign-in flows     |
| [docs/tech-stack.md](docs/tech-stack.md)     | Every technology used, why it was chosen, and where to learn more    |
| [docs/features.md](docs/features.md)         | Every endpoint and the rules behind each feature                     |
| [docs/runbook.md](docs/runbook.md)           | Deploying to Render + Atlas, operating the live app, fixing problems |
| [docs/decisions/](docs/decisions/)           | Why things are built this way: one short note per big decision       |
| [docs/demo-script.md](docs/demo-script.md)   | A 7-minute click-through for showing the app                         |
| [docs/learning-log.md](docs/learning-log.md) | What each day taught, including the bugs we hit                      |

## CI

`.github/workflows/ci.yml` runs on every push and pull request:

1. **Checks:** `npm audit --omit=dev --audit-level=high`, format, lint, typecheck (including test files), unit tests and build, for affected projects only.
2. **Browser tests:** the Playwright suite.
3. **Docker:** builds the production image, starts it next to a MongoDB replica set, and runs `tools/smoke.mjs` against it.

Dependabot (`.github/dependabot.yml`) opens weekly update PRs. Angular, Nx and Vitest updates are grouped, because those packages must move together.

`.github/workflows/keep-alive.yml` runs the smoke test against the live app every Monday at 09:00 IST, and on demand from **Actions → Keep alive → Run workflow**. It catches a broken deployment (GitHub emails you when it fails), and the weekly database activity stops Atlas from pausing the free cluster. The URL comes from the repository variable `APP_URL`, defaulting to `https://neobank-sisir.onrender.com`.

## Roadmap

- [x] Day 1 – Monorepo, API skeleton, DB, themed UI kit, health check, CI, Docker
- [x] Day 2 – Authentication (JWT + refresh cookie)
- [x] Day 3 – Accounts + dashboard
- [x] Day 4 – Transfers, beneficiaries, idempotency
- [x] Day 5 – History, statements, chart, admin, demo data
- [x] Day 6 – Two-step verification, step-up for risky actions, password change, sessions
- [x] Day 7 – Performance, API docs, CI (Playwright + Docker smoke test), deployment setup

**Week 2 (12–18 Oct): fewer features, learned in depth**

- [x] Day 8 – Polish: protect the shared demo login · 404 page instead of the silent redirect · toasts · idle logout with a warning · security activity (sign-ins, failed logins, 2FA and password changes) on the Security page, showing a demo user only their own session's events
- [x] Day 9 – Rendering where it helps: `@angular/ssr` with per-route render modes · public pages (home, log in, register, 404) prerendered at build time, signed-in pages rendered in the browser · hydration with event replay · startup session refresh and timers skipped on the server · theme applied before first paint (no flash) · the API keeps serving plain files, so no Node rendering server on the free plan (decision record)
- [x] Day 10 – Languages: Angular's built-in `@angular/localize`, English and Hindi · the language in the URL (`/en/dashboard`, `/hi/dashboard`) · the switcher keeps the current page · `/` picks the saved choice, then the browser language, then English · choice saved on the profile · amounts and dates formatted per locale · API errors sent as codes and translated in the browser (decision record)
- [x] Day 11 – Notifications: in-app inbox with an unread badge, fetched on page load and tab focus (no websockets) · events: money received, sign-in from a new device, security changes · stored as type + values and worded in the reader's language · new ones shown as toasts
- [x] Day 12 – End-to-end demo: Playwright for the language switch, a page loaded with JavaScript off, and a transfer that notifies the receiver · smoke test covers both languages · Lighthouse before and after · demo script, decision records, learning log

**Every day:** unit and Playwright tests, OpenAPI entries, a check of what the shared demo login can do with the new feature, a learning-log entry.

**Week 3: the gaps that keep it from being a real bank**

- [ ] Day 13 – Email and forgot password: a mail service with one interface, a provider in production (free tier, chosen on the day) and a dev inbox page locally and in tests · password reset by emailed link: a single-use token, stored hashed, valid 30 minutes · the same answer whether or not the email is registered · a reset signs out every device and sends a security notification · emails in the user's language
- [ ] Day 14 – Email verification, profile and settings: verify the email address after registering, with sending money to others blocked until it's verified · a profile page: name, email change (confirmed from the new address, the old one told), notification preferences, language and theme in one place · the shared demo login's profile stays read-only
- [ ] Day 15 – Scheduled jobs and savings interest: a job runner whose runs are recorded once per job and day (idempotent), started on boot and by a daily GitHub Actions call to a secret-protected endpoint, because the free server sleeps · daily interest on savings balances, credited monthly as a ledger entry, in integer paise with one documented rounding rule (decision record)
- [ ] Day 16 – Closing an account: move the remaining balance to another own account, then close · a closed account keeps its history and statement but can't send or receive money · confirmation step-up for 2FA users · admin view and notification
- [ ] Day 17 – Backups and monitoring: structured JSON logs with a request ID on every line and response · version, commit and database latency in `/api/health` · a nightly encrypted `mongodump` from GitHub Actions (Atlas M0 has no backups), kept 7 days · a restore drill into the local Docker setup, written into the runbook
- [ ] Day 18 – Wrap-up: demo script, docs, Lighthouse spot check, Week 3 summary in the learning log

**Later:** scheduled and recurring transfers (reuses the Day 15 job runner) · fixed deposits · spending insights · PDF statements · virtual debit card · UPI-style handles and QR codes · simulated KYC · PWA.
