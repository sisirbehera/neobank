# Tech stack guide

What NeoBank is built with, why each piece was chosen, and where to look in the code to learn more. Read it top to bottom for the big picture, or jump to a layer. The **Learn more** lines point to the files and [decision records](decisions/) that explain each part in depth.

_Last updated: 2026-10-13 (end of Week 2). Update this guide when a layer changes._

## Contents

1. [The big picture](#1-the-big-picture)
2. [The repository: an Nx monorepo](#2-the-repository-an-nx-monorepo)
3. [The shared language: TypeScript and Zod](#3-the-shared-language-typescript-and-zod)
4. [Frontend: Angular](#4-frontend-angular)
5. [Backend: Node and Express](#5-backend-node-and-express)
6. [Data: MongoDB and Mongoose](#6-data-mongodb-and-mongoose)
7. [Security, layer by layer](#7-security-layer-by-layer)
8. [Quality: how we know it works](#8-quality-how-we-know-it-works)
9. [Delivery: Docker, Render, Atlas, GitHub Actions](#9-delivery-docker-render-atlas-github-actions)
10. [One request end to end](#10-one-request-end-to-end)
11. [Known limits](#11-known-limits)
12. [Versions at a glance](#12-versions-at-a-glance)
13. [Topics to explore next](#13-topics-to-explore-next)

## 1. The big picture

```
Browser (Angular app, English /en/ or Hindi /hi/)
   │  HTTPS, one address for pages and API
   ▼
Render (free plan, Singapore): one Docker container, Node 24
   └─ Express 5
        ├─ /api/*           → the REST API (auth, accounts, transfers, …)
        └─ everything else  → the built Angular files (pre-built pages + app shell)
   │  TLS
   ▼
MongoDB Atlas M0 (free, Singapore): a 3-node replica set

GitHub Actions: checks every push, builds and smoke-tests the Docker image,
and smoke-tests the live site every Monday
```

**Why one container serves both the API and the website:** the browser sees a single origin (address). There are no cross-origin (CORS) rules to configure, and the sign-in cookie can be the strictest kind (`SameSite=Strict`). That's one less class of security problem, and one service to run instead of two.

**Learn more:** [architecture.md](architecture.md), [0011 Render and Atlas](decisions/0011-render-and-atlas.md).

## 2. The repository: an Nx monorepo

| Folder               | What it is                                                               |
| -------------------- | ------------------------------------------------------------------------ |
| `apps/api`           | The Express backend                                                      |
| `apps/web`           | The Angular frontend                                                     |
| `apps/web-e2e`       | Playwright browser tests                                                 |
| `libs/shared/models` | **Zod schemas** shared by API and web: the data rules                    |
| `libs/shared/utils`  | Pure helpers both sides use: money formatting, account-number checksums  |
| `libs/web/ui`        | Our own small UI library: cards, buttons, form fields, the chart, themes |
| `tools/`             | Scripts outside the apps, such as the smoke test                         |

**Why Nx:**

- **One set of rules everywhere.** "An amount is at most ₹1,00,000" is written once in `libs/shared/models`. The form validates with it, the API validates with it, and the API docs are generated from it, so they can't drift apart.
- **Only what changed is rebuilt and tested** (`nx affected`), and results are cached. Building the production app before the browser tests turns Playwright's own build into a cache hit; that fixed a CI timeout.
- **Boundaries:** project tags stop the web app from importing API code by accident.

**Learn more:** [0001 Nx monorepo with shared schemas](decisions/0001-nx-monorepo-shared-schemas.md), `nx.json`, `npx nx graph`.

## 3. The shared language: TypeScript and Zod

- **TypeScript in strict mode** on both sides. An API response and the code that reads it share one type, so renaming a field breaks the build, not the app.
- **Zod** turns runtime checks into types: each schema answers both "is this valid?" and "what type is it?". It is used to:
  - validate API requests (`validateBody` middleware);
  - validate forms (`zodValidator` in the UI library);
  - parse API responses in the browser, so a broken response fails loudly;
  - generate the OpenAPI document.
- **`zod/mini` in the browser.** The same rules written as functions, which bundlers can trim. Zod went from about 450 KB to about 25 KB in the first download.

**Learn more:** `libs/shared/models/src/lib/`, [0009 zod/mini](decisions/0009-zod-mini.md).

## 4. Frontend: Angular

### Core Angular features used

| Feature                                             | Why it matters                                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Standalone components**                           | No NgModules; each component lists what it uses. Simpler, and better for lazy loading.                                       |
| **Signals, zoneless**                               | The UI updates exactly when a signal changes, without Zone.js patching the browser. Faster, smaller, easier to reason about. |
| **Built-in control flow** (`@if`, `@for`, `@defer`) | Clearer templates. `@defer (on idle)` loads the notification bell later, so signed-out visitors never download it.           |
| **Lazy-loaded routes**                              | Each page is its own small chunk (1–4 KB), so the first download stays about 155 KB gzipped.                                 |
| **HTTP interceptors**                               | One place adds the access token, refreshes it after a `401`, and asks "Confirm it's you" (step-up) for every page.           |
| **Reactive forms with Zod validators**              | Forms use the same rules as the API, with messages in the page's language.                                                   |

**Learn more:** `apps/web/src/app/app.config.ts`, `app.routes.ts`, `core/auth/auth.interceptor.ts`, `core/security/step-up.interceptor.ts`.

### State: NgRx SignalStore

Shared data (the signed-in user, accounts, beneficiaries, notifications) lives in small stores built on signals. They are lighter than classic NgRx (no actions or reducers to write), and every component reading a store updates by itself. Each store clears itself when the user changes, so one user's data never shows to the next.

**Learn more:** `core/*/*.store.ts`, `core/state/reset-on-user-change.ts`, [0007 SignalStore](decisions/0007-signalstore-for-state.md).

### UI: Bootstrap and ng-bootstrap, wrapped in our own library

Bootstrap 5.3 gives a tested, accessible base; ng-bootstrap gives Angular versions of the dropdown, modal and pagination. Pages don't use them directly but go through `libs/web/ui` (`nb-card`, `nbButton`, `nbInput`, the chart). That keeps one look everywhere, and Bootstrap could be replaced in one place.

- **Three themes** (Light, Dark, Emerald) are only CSS variables, each checked for contrast. The saved theme is applied before the first paint.
- **The money chart is plain SVG:** no chart library, colours safe for colour blindness, keyboard support, and a table view.

**Learn more:** `libs/web/ui/src/lib/`, [0008 Bootstrap UI library](decisions/0008-bootstrap-ui-library.md), [0010 SVG chart](decisions/0010-svg-chart.md).

### Rendering: pages built ahead of time (`@angular/ssr`, static output)

- **Public pages** (home, log in, register) are rendered to HTML at build time, so they show before any JavaScript runs, even with JavaScript off.
- **Hydration** lets Angular reuse that HTML instead of drawing it again. **Event replay** records clicks and typing made before the app has loaded and replays them afterwards.
- **Signed-in pages are not pre-built:** the server doesn't know who is asking, and banking data must never be baked into cacheable HTML.
- **No rendering server:** the build outputs plain files that Express serves, so the free plan copes.
- **Result:** Lighthouse home page 74 → 87 (mobile, slow 4G), and the layout shift practically gone.

**Learn more:** `apps/web/src/app/app.routes.server.ts`, `apps/api/src/lib/web-app.ts`, [0012 Pre-render public pages](decisions/0012-prerender-public-pages.md), Performance in [features.md](features.md).

### Languages (`@angular/localize`)

English and Hindi are compiled separately: two complete apps under `/en/` and `/hi/`.

- **Readable message IDs** (`login.title`, `error.invalidCredentials`) in `apps/web/src/locale/messages.hi.json`.
- **A missing translation fails the build**, and a unit test checks that placeholders like `{$amount}` match.
- **Amounts and dates follow the language** through `Intl`: Hindi keeps ₹12,34,567.89 and writes "₹1.2 लाख" on charts.
- **The API stays in English** but sends error codes; the browser writes the message in its language.

**Learn more:** `apps/web/src/app/core/i18n/`, [0013 One build per language](decisions/0013-built-in-i18n-per-language-builds.md), "Changing text and translations" in the [runbook](runbook.md).

## 5. Backend: Node and Express

The code is split by business area: `auth`, `security`, `accounts`, `transactions`, `transfers`, `beneficiaries`, `history`, `notifications`, `admin`, `docs`, `health`. Each area has routes (HTTP), a service (the business rules) and models (the data). The shared Zod schemas validate every request body before the route code runs.

**Why Express 5:** small, well understood, and version 5 handles errors thrown in `async` route handlers natively. One error handler turns every failure into the same JSON shape: `{ error: { code, message, fields?, meta? } }`.

Other pieces:

- **Compression** (Brotli/gzip). Hashed bundle files are cached for a year, and HTML is never cached, so a deploy is picked up at once. API responses are `no-store`.
- **OpenAPI 3.1 docs** generated from the Zod schemas, with Swagger UI at `/api/docs`.
- **Notifications** are stored as a type plus values and fetched by light polling (one small request a minute while the tab is visible). On a server that sleeps, that is sturdier than WebSockets.

**Learn more:** `apps/api/src/app.ts`, `apps/api/src/modules/`, [0014 Notifications](decisions/0014-notifications-polling-type-and-values.md).

## 6. Data: MongoDB and Mongoose

| Technique                                             | Why it matters for money                                                                                                                                                                                             |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Multi-document transactions** (needs a replica set) | A transfer's debit, credit, two ledger entries, idempotency record, daily-limit counter and "money received" notification are saved together or not at all. Nobody is debited without the other side being credited. |
| **Money as integer paise**                            | ₹10.50 is stored as `1050`. No floating-point rounding errors.                                                                                                                                                       |
| **Double-entry ledger**                               | Every balance change writes a ledger entry; the balance always equals the entries. An audit trail by design.                                                                                                         |
| **Conditional updates**                               | "Debit only if the balance is enough" is one atomic database operation, so two withdrawals at once can't overdraw.                                                                                                   |
| **Idempotency keys**                                  | Pressing "Confirm transfer" twice, or retrying after a lost response, returns the first result instead of paying twice.                                                                                              |
| **TTL indexes**                                       | Expired refresh tokens, 90-day security events and old notifications delete themselves.                                                                                                                              |

Mongoose adds schemas and types on top of MongoDB. Indexes are created when the API starts, so deploys need no manual migration steps.

**Learn more:** `apps/api/src/modules/transactions/posting.ts`, `modules/idempotency/idempotency.ts`, `modules/transfers/daily-limit.ts`, [0002 Integer paise](decisions/0002-money-as-integer-paise.md), [0003 Transactions](decisions/0003-mongodb-transactions.md), [0004 Idempotency keys](decisions/0004-idempotency-keys.md).

## 7. Security, layer by layer

| Layer                 | How                                                                                                                        | Why                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Passwords             | `scrypt` from Node's built-in `crypto`                                                                                     | Deliberately slow, so leaked hashes are hard to crack                     |
| Access token          | A JWT valid 15 minutes, **kept in memory only**                                                                            | Injected scripts can't read it from browser storage                       |
| Refresh token         | A random value in an `HttpOnly`, `SameSite=Strict` cookie, **rotated on every use**, stored hashed                         | A copied token is detected: reusing it signs out every device             |
| Two-step verification | TOTP (authenticator-app codes) in about 100 lines of `crypto`, secrets encrypted with AES-256-GCM, single-use backup codes | No third-party auth service; tested against the official RFC test vectors |
| Step-up               | Risky actions (a new payee, large transfers) ask for a fresh code                                                          | A stolen session alone can't move large amounts                           |
| Brute force           | Rate limits per IP; a 15-minute lockout after 5 wrong attempts                                                             | Slows guessing                                                            |
| Headers               | `helmet`: a strict Content-Security-Policy (inline scripts allowed only by their hash), HSTS, `nosniff`                    | Blocks injected scripts and other classic web attacks                     |
| Accountability        | An audit log for admin actions, a security activity log for customers                                                      | Who did what, when and why                                                |
| Idle sign-out         | After 5 minutes without activity, shared across tabs                                                                       | Protects an unattended screen                                             |
| Shared demo login     | Read-only security settings, never locked, sees only its own session                                                       | Anyone can try the app without breaking it for others                     |

**Learn more:** `apps/api/src/modules/auth/`, `modules/security/`, `lib/totp.ts`, `lib/crypto-box.ts`, [0005 Tokens](decisions/0005-tokens-memory-and-cookie.md), [0006 TOTP and step-up](decisions/0006-totp-and-step-up.md), Authentication in [features.md](features.md).

## 8. Quality: how we know it works

| Tool                                        | What it tests                                                                                    | Why it matters                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| **Vitest** (with the Analog Angular plugin) | About 290 unit tests across API, web, UI library and shared code                                 | Fast; one test runner for backend and frontend                                                 |
| **Supertest + mongodb-memory-server**       | API tests over real HTTP against a **real in-memory MongoDB replica set**                        | Transactions and indexes are tested for real, not mocked                                       |
| **Playwright**                              | 20 browser tests in two projects: the dev server, and the **production build** in both languages | Controls the page's clock (5-minute idle tests run in seconds), runs two users in two browsers |
| **Smoke test** (`tools/smoke.mjs`)          | 19 checks of a running copy: headers, CSP hashes, languages, login, cookies                      | Run in CI against the Docker image, and weekly against the live site                           |
| **ESLint, Prettier, TypeScript**            | Mistakes, formatting, types                                                                      | Run in CI on every push                                                                        |

Several real bugs were found by tests built around real-world conditions: typing before the page has loaded, a slow network, two users at once. A plain click-through would have missed them. See the bug sections in the [learning log](learning-log.md).

**Learn more:** `apps/web-e2e/playwright.config.mts`, `apps/api/src/test/`, `*.spec.ts` next to each file.

## 9. Delivery: Docker, Render, Atlas, GitHub Actions

- **Docker, multi-stage:** stage 1 builds everything with Nx; stage 2 is a small Node 24 Alpine image with only the API bundle, its runtime packages and the web files, running as a non-root user. The same image is tested in CI, run by Render, and can be run locally.
- **Render and Atlas, both in Singapore:** the database sits next to the server, because one page makes several database calls. Both are free; the server sleeps after 15 minutes, and Atlas M0 has no backups.
- **GitHub Actions** (`.github/workflows/`):
  1. checks: audit, format, lint, typecheck, tests and build, only for what changed;
  2. browser tests;
  3. the Docker image built and smoke-tested;
  4. a weekly keep-alive that smoke-tests the live site and keeps the free database active.
- **Dependabot** opens weekly update pull requests, with Angular, Nx and Vitest packages grouped because they must move together.

**Learn more:** `Dockerfile`, `render.yaml`, [runbook.md](runbook.md).

## 10. One request end to end

Priya sends ₹500 to Ravi:

1. **Form:** the transfer form checks the amount with the shared Zod schema.
2. **Review screen:** the browser creates an **idempotency key**.
3. **Confirm:** the auth interceptor attaches the in-memory access token. If it has expired, it refreshes it once with the rotating cookie and retries.
4. **API checks:** Express validates the body, checks the token, and checks the idempotency key; a repeat gets the first result back.
5. **One MongoDB transaction:**
   - the conditional debit (only if the funds are there);
   - the daily-limit counter;
   - the credit;
   - two ledger entries;
   - the idempotency record;
   - Ravi's "money received" notification.
6. **Response:** the browser updates the accounts store, so every screen showing that balance updates, and a toast confirms.
7. **Ravi's side:** within a minute, or as soon as he returns to his tab, his app sees the new notification. It writes "₹500.00 received from Priya Sharma" in his language and refreshes his cached balance.

## 11. Known limits

- **Free hosting:** the first visit after 15 idle minutes takes up to a minute while the server wakes.
- **No backups or forgot-password yet:** planned for Week 3 (Days 17 and 13).
- **First paint is held back by the Bootstrap stylesheet,** 89% of which is unused on the public pages.
- **Simulated money:** deposits are pretend, and there is no real payment network or KYC.

## 12. Versions at a glance

| Area          | Package                                  | Version   |
| ------------- | ---------------------------------------- | --------- |
| Runtime       | Node                                     | 24        |
| Language      | TypeScript                               | 6.0       |
| Monorepo      | Nx                                       | 23.2      |
| Frontend      | Angular (core, build, ssr, localize)     | 22.2      |
| State         | @ngrx/signals                            | 22        |
| UI            | Bootstrap / ng-bootstrap                 | 5.3 / 21  |
| Validation    | Zod                                      | 4         |
| Backend       | Express                                  | 5.2       |
| Data          | Mongoose / MongoDB                       | 9 / 8     |
| Security      | helmet, express-rate-limit, jsonwebtoken | 8 / 8 / 9 |
| Unit tests    | Vitest (+ Analog Angular plugin)         | 4.1       |
| Browser tests | Playwright                               | 1.x       |

The exact versions are in `package.json`.

## 13. Topics to explore next

Questions to pick up in later sessions; tick them off and note what you learned in the [learning log](learning-log.md).

- [ ] **Security model in depth:** how token rotation and reuse detection work step by step; what an attacker can and can't do with a stolen cookie.
- [ ] **The money design:** why double-entry; how the conditional debit prevents overdrafts; what happens in a transaction when two transfers race.
- [ ] **Rendering pipeline:** what exactly happens between the HTML arriving and Angular taking over (hydration, event replay, the early script in `index.html`).
- [ ] **Signals vs RxJS:** when this codebase uses each, and why.
- [ ] **Testing strategy:** unit vs API vs browser vs smoke tests: what each catches and what it costs.
- [ ] **Performance:** reading a Lighthouse report; why the stylesheet now limits the first paint, and how to fix it.
- [ ] **Deployment:** what the Docker build does stage by stage; how CI decides what to run.
- [ ] **Scaling up:** what would change with real users: paid hosting, backups, queues, observability, real payment rails.
