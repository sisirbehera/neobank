# Neobank Interview Prep: Tech Stack Deep Dive

_Last updated: 2026-10-21. Live doc: [Neobank Interview Prep](https://claude.ai/artifact/S32eLVQZNDUJbhfe7SySAk)._

## Interview plan

We run nine mock-interview sessions, one layer of the stack each, in the order below. In each one I play the interviewer and you answer out loud before reading the model answers.

| #   | Session                    | Read before (in the repo)                                      | What the interviewer is probing                         |
| --- | -------------------------- | -------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | Project pitch              | `README.md`, `docs/architecture.md`                            | Can you explain the whole system in 2 minutes?          |
| 2   | Nx monorepo and shared Zod | `nx.json`, `libs/shared/models`, decision 0001                 | Why a monorepo; how one rule reaches form, API and docs |
| 3   | Angular frontend           | `app.config.ts`, `app.routes.ts`, `core/*/*.store.ts`          | Signals, zoneless, SSR/hydration, i18n, state           |
| 4   | Express backend            | `apps/api/src/app.ts`, `middleware/`, `modules/`               | Layering, error handling, validation, OpenAPI           |
| 5   | MongoDB and money          | `transactions/posting.ts`, `idempotency/`, decisions 0002–0004 | Transactions, ledger, concurrency, idempotency          |
| 6   | Auth and security          | `modules/auth/`, `lib/totp.ts`, decisions 0005–0006            | JWT vs cookie, rotation, 2FA, step-up, CSP              |
| 7   | Testing and CI             | `apps/api/src/test/`, `web-e2e/`, `.github/workflows/`         | Test pyramid, what each layer catches                   |
| 8   | Docker, deploy, operations | `Dockerfile`, `render.yaml`, `docs/runbook.md`                 | Multi-stage builds, free-tier limits, observability     |
| 9   | Rapid-fire and behavioural | `docs/learning-log.md`                                         | Trade-offs, bugs you fixed, what you'd change           |

**How each session runs (about 45 minutes):**

1. Warm-up: "Explain this layer to a non-engineer" (2 minutes).
2. Core questions: 5 to 8 questions from the section below, each with a follow-up that goes one level deeper.
3. Code walk: open one named file and explain it line by line.
4. Curveball: "What breaks at 100x users?" or "Why not X instead?"
5. Debrief: I mark answers as strong, okay or needs work, and you note gaps in `docs/learning-log.md`.

**How to use this doc:** each section below has the facts to know, then questions with short model answers. Say your answer first, then compare. To start a session, tell me "Session 3" and I'll begin asking.

## Session 1: Project overview

NeoBank is a full-stack retail banking demo on the MEAN stack (MongoDB, Express, Angular, Node), live at [neobank-sisir.onrender.com](https://neobank-sisir.onrender.com) since 2026-10-09. It was built in 12 days across two weeks, with 290 unit tests and 20 browser tests.

**The 30-second pitch (practise saying this):**

> "NeoBank is a retail banking app built with Angular 22, Express 5 and MongoDB, in one Nx monorepo. Customers open accounts, move money between them and to saved payees, download statements, and protect their login with two-step verification. Money is stored as integer paise with a double-entry ledger, and every transfer runs in one MongoDB transaction with an idempotency key, so it can't overdraw or pay twice. It ships as one Docker container on Render with MongoDB Atlas, in English and Hindi."

**Architecture (practise drawing this on a whiteboard):**

```mermaid
flowchart LR
  B["Browser<br/>Angular 22 app<br/>/en/ or /hi/"] -- "HTTPS, same origin" --> E
  subgraph R["Render: one Docker container"]
    E["Express 5 on Node 24"]
    E -- "/api/*" --> API["REST API<br/>13 modules"]
    E -- "everything else" --> S["Angular files<br/>pre-built + shell"]
  end
  API -- "Mongoose over TLS, transactions" --> M[("MongoDB Atlas<br/>M0, 3-node replica set<br/>Singapore, free")]
  GH["GitHub Actions<br/>CI on every push<br/>Docker smoke test<br/>Monday keep-alive"] -.-> R
```

Express routes `/api/*` to the REST API and serves the built Angular files for every other address, so there is no CORS and the refresh cookie can be `SameSite=Strict`.

**Features to name:** register and log in, accounts, deposits and withdrawals, transfers to own accounts and beneficiaries, a daily limit, transaction history with CSV statements, a money chart, an admin area with an audit log, 2FA with backup codes, step-up for risky actions, security activity, idle sign-out, in-app notifications, English and Hindi.

**One request end to end** (a favourite interview question): Priya sends ₹500 to Ravi.

1. The Angular form checks the amount with the shared Zod schema.
2. The review screen creates an idempotency key.
3. The auth interceptor attaches the in-memory access token, refreshing it once on a `401`.
4. Express validates the body, checks the token, and checks the idempotency key.
5. One MongoDB transaction: conditional debit, daily-limit counter, credit, two ledger entries, idempotency record, Ravi's notification.
6. The response updates the accounts store, so every screen showing the balance updates.
7. Ravi's app picks up the notification on its next poll (within a minute).

**Questions**

- **"Why MEAN and not MERN or a Java backend?"** One language (TypeScript) end to end lets the API and the browser share types and validation rules. Angular brings routing, forms, HTTP, i18n and SSR built in, which suits a form-heavy banking app. Spring Boot would be the usual bank choice; say so, and say what you'd gain (mature transactions, strong typing on the JVM).
- **"Why one container for API and website?"** One origin means no CORS and the refresh cookie can be `SameSite=Strict`. It's also one service to run on a free plan.
- **"What isn't real?"** Deposits are simulated, there's no payment network (UPI/IMPS), no KYC, and the free tier has no backups yet. Being upfront about limits scores well.

## Session 2: Nx monorepo and shared Zod schemas

The repo is one Nx 23.2 workspace with three apps and three libraries. The key idea: `libs/shared/models` holds Zod schemas that the Angular forms, the Express API and the OpenAPI docs all use, so the rules can't drift apart.

| Project              | What it is                                        | Tag            |
| -------------------- | ------------------------------------------------- | -------------- |
| `apps/api`           | Express 5 backend                                 | `scope:api`    |
| `apps/web`           | Angular 22 frontend                               | `scope:web`    |
| `apps/web-e2e`       | Playwright browser tests                          | —              |
| `libs/shared/models` | Zod schemas and types: the contract               | `scope:shared` |
| `libs/shared/utils`  | Money formatting, paise, account-number checksums | `scope:shared` |
| `libs/web/ui`        | `nb-*` components, three themes, the SVG chart    | `scope:web`    |

**Facts to know**

- ESLint's module-boundary rule fails the build if `web` imports `api` code or the reverse; both may import `shared`.
- `nx affected -t lint typecheck test build` runs only on projects changed since `main`, with local caching.
- The browser uses `zod/mini` (functional API that tree-shakes): Zod went from about 450 KB to about 25 KB in the first download. The API uses classic `zod`. Both share Zod's core.
- TypeScript 6.0 in strict mode everywhere.

**Questions**

- **"Why a monorepo over two repos?"** One pull request changes the schema, the API and the form together, and the build fails if they disagree. Two repos would need a published package and versioning for every rule change.
- **"What does Nx give you that npm workspaces don't?"** A project graph, `affected` commands, computation caching, generators, and enforced boundaries via tags.
- **"Show me how one rule reaches three places."** Open `TransferRequestSchema` in `libs/shared/models/src/lib/`. The API's `validateBody` middleware parses with it, the form uses `zodValidator` from `libs/web/ui`, and the OpenAPI document at `/api/docs` is generated from it.
- **"Why parse API responses in the browser too?"** A broken response fails loudly at the edge instead of producing `undefined` deep in a template.
- **"A bug your checks missed?"** Nx's `typecheck` target skipped spec files, so a type error in a test went unnoticed until Day 6. Lesson: check what your checks actually check.
- **Curveball: "When would you split the monorepo?"** When separate teams deploy on separate schedules and the shared contract is stable enough to version, for example a mobile app consuming the API.

## Session 3: Angular frontend

The web app is Angular 22: standalone components, signals and zoneless change detection, NgRx SignalStore for shared state, Bootstrap wrapped in our own UI library, and public pages pre-rendered at build time. The startup download is about 155 KB gzipped.

| Feature                            | How it's used here                                     | Where                          |
| ---------------------------------- | ------------------------------------------------------ | ------------------------------ |
| Standalone components              | No NgModules; each component imports what it uses      | every `*.component.ts`         |
| Signals, zoneless                  | UI updates when a signal changes, no Zone.js           | `app.config.ts`                |
| Control flow `@if` `@for` `@defer` | `@defer (on idle)` loads the notification bell later   | shell template                 |
| Lazy routes                        | Each page is a 1–4 KB chunk                            | `app.routes.ts`                |
| HTTP interceptors                  | Attach token, refresh once on `401`, step-up on `403`  | `core/http/`, `core/security/` |
| Reactive forms + Zod               | Same rules as the API, messages in the page's language | `libs/web/ui` `zodValidator`   |
| NgRx SignalStore                   | User, accounts, beneficiaries, notifications           | `core/*/*.store.ts`            |
| `@angular/ssr` (static)            | Home, login, register pre-rendered and hydrated        | `app.routes.server.ts`         |
| `@angular/localize`                | Separate builds under `/en/` and `/hi/`                | `src/locale/messages.hi.json`  |

**Facts to know**

- State flows one way: page calls a store method → store calls the API → store patches state → every reader updates. Presentational components only use `input()` and `output()`.
- Each store clears itself when the user changes (`core/state/reset-on-user-change.ts`), so one user's data never shows to the next.
- Event replay records clicks and typing made before hydration and replays them afterwards.
- Signed-in pages are never pre-rendered: banking data must not be baked into cacheable HTML.
- Lighthouse home page (mobile, slow 4G): performance 74 → 87, layout shift 0.139 → 0.001.

**Questions**

- **"Signals vs RxJS: when do you use each?"** Signals for state the template reads (synchronous, glitch-free, no subscriptions to manage). RxJS for streams over time: HTTP, polling, debouncing, retries. `rxMethod` from `@ngrx/signals` bridges the two.
- **"What does zoneless change?"** Angular no longer patches every browser async API to guess when to re-render. Change detection runs when a signal, input or event says so. Smaller bundle, faster, and fewer surprise re-renders; third-party code that mutates state outside signals won't update the view.
- **"Why SignalStore and not classic NgRx?"** No actions, reducers or effects boilerplate for an app this size; stores are plain signals with methods. Classic NgRx earns its keep with many teams and time-travel debugging needs.
- **"How does the token refresh work in the interceptor?"** On a `401`, it calls `/api/auth/refresh` once, then retries the original request with the new token. Concurrent `401`s share one refresh: `auth.store.ts` keeps a `refreshInFlight$` observable with `shareReplay(1)`. If the refresh fails, the user goes to the login page.
- **"Explain hydration."** The server-built HTML is shown immediately; Angular then attaches to the existing DOM instead of re-drawing it. Without it you get a flash and a layout shift.
- **"Why one build per language instead of runtime translation?"** Compile-time i18n has zero runtime cost, and a missing translation fails the build. The trade-off: switching language reloads the page and the build takes twice as long.
- **"Why wrap Bootstrap?"** Pages use `nb-card`, `nbButton`, `nbInput`, never Bootstrap classes directly. One look everywhere, and Bootstrap could be replaced in one library.
- **Curveball: "Your biggest frontend performance problem now?"** The Bootstrap stylesheet blocks first paint, and 89% of it is unused on public pages. Fix: critical CSS inlining or purging unused rules.

## Session 4: Express backend

The API is Express 5 on Node 24, split by business area into 13 modules, each with routes (HTTP only), a service (business rules) and models (Mongoose). Every failure leaves through one error handler as `{ error: { code, message, fields?, meta? } }`.

| Folder               | What lives there                                                                      |
| -------------------- | ------------------------------------------------------------------------------------- |
| `main.ts`, `app.ts`  | Start-up (env check, DB connect, seeding) and the Express app                         |
| `config/`            | Env vars validated by Zod; the API refuses to start in production without its secrets |
| `middleware/`        | `requireAuth`, `requireRole`, `validateBody`, the error handler                       |
| `modules/<feature>/` | `*.routes.ts`, `*.service.ts`, `*.model.ts`, `*.spec.ts`                              |
| `lib/`               | Framework-free helpers: TOTP, AES-GCM `crypto-box`, CSV, IST dates, `HttpError`       |
| `seed/`              | Demo users with 6 months of history, and the admin                                    |

The modules: `auth`, `users`, `security`, `accounts`, `transactions`, `transfers`, `beneficiaries`, `idempotency`, `history`, `notifications`, `admin`, `docs`, `health`.

**Facts to know**

- Express 5 forwards errors thrown in `async` handlers to the error handler natively (Express 4 needed a wrapper).
- Middleware order in `app.ts`: `trust proxy` → `helmet` → compression → `express.json` (100 KB limit) → cookie parser → `/api` routes → static Angular files → error handler. Rate limits sit on the `auth` and `security` routes only.
- Caching: hashed bundles cached for a year, HTML never cached, API responses `no-store`.
- OpenAPI 3.1 is generated from the Zod schemas; Swagger UI is served at `/api/docs`.
- Notifications use polling (one small request a minute while the tab is visible), not WebSockets, because the free server sleeps.

**Questions**

- **"Why keep routes thin?"** Routes translate HTTP to a service call; services hold the rules. Tests target services directly, and the rules could move behind a queue or GraphQL without rewriting them.
- **"How do you validate input?"** `validateBody(Schema)` runs the shared Zod schema before the handler. On failure it returns `400` with per-field errors in `fields`, which the form maps back to its inputs.
- **"Why error codes and not messages?"** The API stays in English; the browser translates `INSUFFICIENT_FUNDS` into English or Hindi. Codes are also stable for tests and clients.
- **"Why `trust proxy`?"** Render sits behind a proxy, so without it every request looks like it comes from one IP and the rate limiter would block everyone together.
- **"Why Express over NestJS?"** Small, well understood, and the module folders give most of Nest's structure without decorators and DI. Nest would pay off with a larger team.
- **"Why polling over WebSockets for notifications?"** A sleeping free server drops sockets; one GET a minute while the tab is visible is cheap and survives restarts. With real users: Server-Sent Events or WebSockets behind a message bus.
- **Curveball: "How would you version this API?"** Add `/api/v2` routes for breaking changes, keep the schemas side by side in `libs/shared/models`, and retire v1 after clients move.

## Session 5: MongoDB and moving money

This is the session that impresses banking interviewers most. Seven techniques together guarantee a transfer never overdraws, never pays twice, and never leaves one side updated without the other.

| Technique                  | How                                                                                                 | What it prevents                                                        | Where                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------- |
| Integer paise              | ₹10.50 stored as `1050`                                                                             | Floating-point rounding errors                                          | decision 0002                               |
| Multi-document transaction | Debit, credit, 2 ledger entries, idempotency record, limit counter, notification commit together    | Half-finished transfers                                                 | decision 0003                               |
| Conditional debit          | `findOneAndUpdate({ balance: { $gte: amount }, status: 'ACTIVE' }, { $inc: { balance: -amount } })` | Overdraft under concurrent requests                                     | `transactions/posting.ts`                   |
| Double-entry ledger        | Every balance change writes an append-only entry with `balanceAfter`                                | Unexplained balances; gives an audit trail                              | ledger model                                |
| Idempotency key            | Created at "Review", stored in the same transaction                                                 | Paying twice on double click or retry                                   | `idempotency/idempotency.ts`, decision 0004 |
| Daily-limit counter        | Per user per IST day, conditional upsert + unique index                                             | Two parallel transfers slipping past the limit                          | `transfers/daily-limit.ts`                  |
| TTL indexes                | Documents expire themselves                                                                         | Old refresh tokens, 90-day security events, old notifications piling up | models                                      |

**Facts to know**

- Transactions need a replica set: Atlas M0 is a 3-node one, and development starts an in-memory replica set with `mongodb-memory-server` when `MONGODB_URI` is empty (or uses the Docker MongoDB when it's running).
- A transaction is the business event; a ledger entry is its effect on one account (`CREDIT` or `DEBIT`). A transfer makes one transaction and two entries.
- When the conditional debit matches nothing, `explainFailure` re-reads the account to return the right error: `404` not found, `409 ACCOUNT_NOT_ACTIVE`, or `422 INSUFFICIENT_FUNDS`.
- Secret fields (`passwordHash`, encrypted TOTP secret, backup-code hashes) are excluded from queries unless explicitly selected.
- Indexes are created at API start-up, so deploys need no migration step.

**Questions**

- **"Why not read the balance, check it, then write?"** Two requests can both read ₹1,000 and both withdraw ₹800. Putting the check in the update filter makes it one atomic operation; a test fires five withdrawals at once and proves no overdraft.
- **"If you have a transaction, why also the conditional update?"** MongoDB transactions use snapshot isolation, not serializable. The conditional filter plus write-conflict detection is what stops the race; the transaction makes the multi-document write all-or-nothing.
- **"Walk me through idempotency."** The browser generates a key once on the review screen and sends it as `Idempotency-Key`. The API looks it up; if seen, it returns the stored response with `Idempotent-Replayed: true`. If new, the record is written in the same transaction as the money movement, so a crash can't leave money moved without the record.
- **"Why MongoDB for a bank? Isn't SQL better?"** Honest answer: a relational database is the conventional choice, with stronger constraints and serializable isolation. MongoDB works here because it has multi-document ACID transactions, and the document model fits users with embedded 2FA state. At scale, I'd consider PostgreSQL for the ledger.
- **"Why integer paise and not `Decimal128`?"** Integers are exact, fast, and identical in MongoDB, JSON and JavaScript. Only `<nb-amount>` and the `inr` pipe turn them into `₹1,050.00`. `Decimal128` would need conversion at every boundary.
- **"How do you reconcile?"** Credits minus debits for an account must equal its balance. A nightly job could check this and alert on drift.
- **Curveball: "Interest is coming in Week 3. How would you post it?"** A scheduled job, idempotent per account per period (a key such as `interest:<account>:<month>`), posting through the same transaction helpers, with rounding rules stated in paise.

## Session 6: Authentication and security

Sign-in uses two tokens: a 15-minute JWT access token kept only in memory, and a 7-day opaque refresh token in an `HttpOnly`, `SameSite=Strict` cookie that rotates on every use. Reusing a rotated token more than 30 seconds later is treated as theft and signs out every session.

| Layer          | How                                                                                              | Why                                                           |
| -------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Passwords      | `scrypt` from `node:crypto`, stored as `scrypt$N$r$p$salt$hash`, compared with `timingSafeEqual` | Memory-hard, so leaked hashes are slow to crack               |
| Access token   | JWT, 15 minutes, in memory; claims `sub`, `role`, `mfa`, `sid`                                   | Injected scripts can't read it from storage                   |
| Refresh token  | Random value, `HttpOnly` cookie scoped to `/api/auth`, stored as SHA-256, rotated each use       | A copied token is detected on reuse                           |
| JWT audiences  | `neobank-web`, `neobank-mfa`, `neobank-step-up`                                                  | A challenge or step-up token can never act as an access token |
| 2FA            | TOTP in about 100 lines of `crypto`, secret encrypted with AES-256-GCM, single-use backup codes  | No third-party service; tested against RFC test vectors       |
| Step-up        | New beneficiary or transfer to others above ₹10,000 returns `403 STEP_UP_REQUIRED`               | A stolen session alone can't move large amounts               |
| Brute force    | Per-IP rate limits; 15-minute lockout after 5 wrong attempts                                     | Slows guessing                                                |
| Headers        | `helmet`: strict CSP (inline scripts allowed only by hash), HSTS, `nosniff`                      | Blocks injected scripts                                       |
| Accountability | Admin audit log; customer security activity log                                                  | Who did what, when and why                                    |
| Idle sign-out  | 5 minutes, shared across tabs                                                                    | Protects an unattended screen                                 |

**Facts to know**

- `REUSE_GRACE_MS = 30_000` in `auth.service.ts`: a 30-second grace stops two tabs refreshing at once from looking like theft.
- The `nb_session` cookie holds no secret; it only tells the app whether calling `/refresh` on page load is worth it.
- The step-up interceptor retries the original request with `X-Step-Up-Token` and the same `Idempotency-Key`, so pages don't know step-up exists.
- The shared demo login has read-only security settings, is never locked out, and sees only its own session.

**Questions**

- **"Why not keep the JWT in localStorage?"** Any XSS can read localStorage. In memory, a script can still make calls while the page is open, but can't steal a token to use elsewhere. The cookie can't be read by scripts at all.
- **"What stops CSRF with a cookie?"** `SameSite=Strict` plus same origin: the browser won't send the cookie from another site. The cookie only reaches `/api/auth`, and it only mints access tokens, which must then be sent as a header.
- **"Walk me through refresh token rotation and reuse detection."** Each refresh marks the old token rotated and issues a new one in the same chain. If a rotated token comes back after the grace period, someone has a copy, so every session for that user is revoked.
- **"A bug you fixed here?"** Originally any revoked token triggered "sign out everywhere", so a device you'd signed out could sign you out everywhere by retrying. Fix: only a reused _rotated_ token counts as theft. "Revoked" has several causes; only one means an attack.
- **"Why scrypt over bcrypt?"** It's built into Node (no native dependency) and memory-hard, which resists GPU cracking. Argon2id is the modern first choice; it needs a native package.
- **"How does TOTP work?"** HMAC-SHA1 of the shared secret and the current 30-second time step, truncated to 6 digits. The server accepts one step of clock drift either way, and moves `mfa.lastUsedStep` forward with one atomic update, so each code works once even under parallel requests (`security/mfa.service.ts`).
- **"How is the CSP strict with pre-rendered pages that have inline scripts?"** At start-up the server hashes the inline scripts in the built pages and lists only those hashes in `script-src`.
- **Curveball: "What's missing for a real bank?"** Device binding, KYC, fraud scoring, a secrets manager instead of env vars, a WAF, and penetration testing.

## Session 7: Testing, CI and quality

The project has about 290 unit tests (Vitest), 20 browser tests (Playwright), and a 19-check smoke test that runs against the Docker image in CI and against the live site every Monday. API tests hit a real in-memory MongoDB replica set, so transactions and indexes are tested for real.

| Layer              | Tool                                                                        | Count        | Catches                                                          |
| ------------------ | --------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------- |
| Unit and component | Vitest 4.1 + Analog Angular plugin                                          | ~290         | Logic in services, stores, pipes, validators                     |
| API integration    | Supertest + `mongodb-memory-server`                                         | (in the 290) | Real HTTP, real transactions, races, indexes                     |
| Browser            | Playwright, two projects: dev server and production build in both languages | 20           | Hydration, typing before load, idle sign-out, two users at once  |
| Smoke              | `tools/smoke.mjs`                                                           | 19 checks    | Headers, CSP hashes, languages, login, cookies on a running copy |
| Static             | ESLint, Prettier, TypeScript strict                                         | —            | Mistakes, formatting, types, module boundaries                   |

**CI pipeline** (`.github/workflows/`), in order:

1. `npm audit --omit=dev --audit-level=high`, then `nx format:check`.
2. `nx affected -t lint typecheck test build`.
3. Build the production app, then Playwright browser tests (the pre-build turns Playwright's own build into a cache hit, which fixed a CI timeout).
4. Build the same Docker image Render runs, start a single-node MongoDB replica set, start the app, run the smoke test.
5. Weekly keep-alive (Mondays 09:00 IST): smoke test against the live URL, which also keeps the free Atlas cluster active.

Dependabot opens weekly update pull requests, grouping Angular, Nx and Vitest packages that must move together.

**Questions**

- **"Why not mock MongoDB?"** The riskiest code is transactions, conditional updates and unique indexes. A mock would pass while the real database fails; an in-memory replica set tests the real behaviour in seconds.
- **"How do you test a 5-minute idle sign-out without waiting 5 minutes?"** Playwright's clock API controls the page's time, so the test fast-forwards.
- **"Give me a bug the browser tests found that unit tests couldn't."** Pre-rendered login pages are visible before Angular loads. A slow-network test (holding back `main.js`) showed that text typed early was wiped when the form controls wrote their empty starting values, and an early click on "Log in" did a native page reload. Fixes: the shared `nbInput` directive puts the early text back into the form, and an early script in `index.html` blocks native submits so event replay hands the click to Angular. Lesson: test the gap between "visible" and "working".
- **"How do you test a race condition?"** Fire five withdrawals in parallel with `Promise.all` against the real API and assert the balance never goes negative and exactly the right number succeed.
- **"Why Vitest over Jest or Karma?"** One fast runner for API, Angular and shared code, native ESM and Vite-based. Karma is deprecated in Angular.
- **"What does the smoke test give you that CI tests don't?"** It tests the actual built image with production settings: CSP hashes, caching headers, compression, deep links. Many deploy bugs live only there.
- **Curveball: "What's your coverage, and does it matter?"** Coverage is a hint, not a goal. The question is whether the money paths, auth and the race cases are tested, and they are.

## Session 8: Docker, deployment and operations

The app ships as one two-stage Docker image (Node 24 Alpine, non-root `node` user, built-in health check) that Render builds on every push to `main`, talking to MongoDB Atlas M0, both in Singapore and both on free plans.

| Piece     | Choice                                                                                            | Trade-off to mention                                                      |
| --------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Image     | Stage 1 builds with Nx; stage 2 copies only the API bundle, 11 runtime packages and the web files | Small, no build tools or source in production                             |
| Host      | Render free web service                                                                           | Sleeps after 15 idle minutes; first visit takes up to a minute            |
| Database  | Atlas M0, 3-node replica set, same region as the server                                           | No backups on M0; one page makes several DB calls, so co-location matters |
| Health    | `HEALTHCHECK` hits `/api/health`; Render restarts on failure                                      | Health doesn't yet report DB latency or version (Day 17)                  |
| Config    | Env vars validated by Zod at start-up                                                             | Fails fast on a missing secret                                            |
| Local dev | Docker MongoDB when running, else in-memory replica set                                           | Zero setup for a new developer                                            |

**Facts to know**

- The same image is tested in CI, run by Render, and runnable locally, so "works on my machine" problems show up before deploy.
- HTML is never cached and bundles are content-hashed, so a deploy takes effect on the next page load.
- `docs/runbook.md` covers day-to-day operations: running locally, changing translations, deploying, resetting demo data.

**Questions**

- **"Why a multi-stage build?"** The build stage needs dev dependencies, compilers and source; the runtime stage needs none of them. A smaller image starts faster and has less to attack.
- **"Why run as a non-root user?"** If the app is compromised, the attacker doesn't get root in the container.
- **"How would you do zero-downtime deploys?"** Render starts the new container, waits for the health check, then switches traffic. Schema changes must stay backward compatible for one release (expand, then contract).
- **"What would you monitor in production?"** Request rate, error rate and latency per route; DB latency; failed logins and lockouts; transfer volume. Day 17 adds structured JSON logs with a request ID on every line.
- **"There are no backups. How do you fix that?"** Day 17 plan: a nightly encrypted `mongodump` from GitHub Actions kept for 7 days, plus a restore drill into the local Docker setup written into the runbook. A backup you haven't restored isn't a backup.
- **Curveball: "What changes for 100,000 real users?"** Paid always-on instances behind a load balancer, a dedicated Atlas tier with point-in-time recovery, a queue for notifications and email, Redis for rate-limit state shared across instances, a secrets manager, and real observability (OpenTelemetry traces, alerts).

## Session 9: Rapid-fire and behavioural

The final session mixes one-line answers with stories. For stories use STAR (situation, task, action, result) and end with the lesson; the learning log has one for nearly every day.

**Rapid-fire (answer in one sentence each)**

| Question                                   | Short answer                                                                |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| Where does the access token live?          | In memory only; a reload restores it via `/refresh`.                        |
| How long does it last?                     | 15 minutes; the refresh cookie lasts 7 days.                                |
| How is money stored?                       | Integer paise.                                                              |
| What isolates web from API code?           | Nx tags + ESLint module boundaries.                                         |
| What does `@defer (on idle)` load?         | The notification bell, in its own 3 KB chunk.                               |
| How do the two languages ship?             | Two complete builds under `/en/` and `/hi/`.                                |
| Why does dev need a replica set?           | Multi-document transactions require one.                                    |
| What triggers step-up?                     | Adding a beneficiary, or a transfer to others above ₹10,000, for 2FA users. |
| How are inline scripts allowed by the CSP? | By SHA hash, computed from the built pages at start-up.                     |
| How fresh are notifications?               | Polled once a minute while the tab is visible.                              |

**Behavioural stories to prepare**

- **A design you got wrong:** "revoked" token meant theft, so a signed-out device could sign you out everywhere. Fixed by treating only a reused _rotated_ token as theft.
- **A bug only real conditions revealed:** typing into the pre-rendered login page before Angular loaded (Session 7).
- **Measuring honestly:** Day 7 Lighthouse scores came from a different machine state; re-measuring both versions back to back showed the real gain, 74 → 87.
- **A default stored as a choice:** every profile defaulted to English, which would have switched Hindi visitors back after login. Now the profile language stays empty until chosen.
- **A flaky test you didn't hide:** one browser test failed once in four runs and didn't reproduce; CI now retries and records a trace rather than deleting the test.

**"What would you do differently?"**

- Start structured logging and request IDs on Day 1, not Day 17.
- Fix the render-blocking Bootstrap CSS earlier (89% unused on public pages).
- Consider PostgreSQL for the ledger if this became a real bank.

**"What's next?" (Week 3 plan from the README)**

1. Day 13: email service and forgot password (single-use hashed token, 30 minutes, same answer whether the email exists).
2. Day 14: email verification, profile and settings.
3. Day 15: scheduled jobs and monthly savings interest in paise.
4. Day 16: closing an account.
5. Day 17: structured logs, richer health check, nightly encrypted backups and a restore drill.
6. Day 18: wrap-up, docs and Week 3 summary.

**Questions to ask the interviewer:** how they handle ledger reconciliation, what their release process for money-moving code looks like, and how they test against payment networks.
