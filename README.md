# Habitual `v1.0.0`

[![Version](https://img.shields.io/badge/version-1.0.0-blue.svg)](package.json)
[![Status](https://img.shields.io/badge/status-active-success.svg)]()
[![Tests](https://img.shields.io/badge/tests-30%20passed-brightgreen.svg)]()
[![Node](https://img.shields.io/badge/node-%3E%3D20.9.0-orange.svg)]()

Habitual is a local-first habit tracker for creating routines, recording check-ins, reviewing progress, and writing daily reflections. It combines user-scoped MongoDB sync with an installable web app, device notifications while the app is open, safe backups, and a mobile-friendly daily check-in flow.

## Demo Account & Live App

You can test and evaluate the application immediately using the pre-seeded demo account:

- **Live URL**: [https://habit-tracker.522h0071.workers.dev](https://habit-tracker.522h0071.workers.dev)
- **Email**: `test@example.com`
- **Password**: `Password@123`

This account is pre-configured with multiple workspaces (*Personal*, *Practise rubik cube*), daily habit routines, streaks, and journal reflections.

## Product features

- **Overview** — Today’s scheduled habits, completion progress, current streaks, and newest-first ordering with nearest due times as the tie-breaker.
- **Habit management** — Create, edit, archive, and remove habits; configure category, goal, schedule, accent, and optional due time; filter by category.
- **Routine starters** — Apply a curated morning, evening, focus, or movement routine to create several editable habits at once. Starter routines use the existing local-first persistence and MongoDB sync flow.
- **Saved routine stacks** — Save selected habits as reusable workspace routines, edit routine details, apply copies later, and delete a saved stack without deleting habits already created from it.
- **Flexible recurrence** — Schedule habits daily, on weekdays or selected weekdays, a fixed number of times each week/month, every N days/weeks, or on a monthly date.
- **Check-ins and streaks** — Track pending, completed, skipped, and missed occurrences. Intentional rest days do not count as failures or break streaks.
- **Goals** — Create independent workspace goals with a target, current value, unit, dates, status, and optional linked habits.
- **Insights** — Workspace completion rate, current and best occurrence streaks, weekly status review, a four-week activity heatmap, per-habit weekday patterns, and week/month comparisons.
- **Weekly review** — Compare the current week with the prior week and send a prefilled reflection into the existing journal.
- **Reminders** — Configure per-habit times, time zones, applicable weekdays, workspace defaults, quiet hours, missed-habit nudges, reminder sound, and a weekly review reminder.
- **Reminder suggestions** — After three or more check-ins, Habitual can suggest a reminder time based on recorded completion times. Applying a suggestion requires confirmation.
- **Retention** — Positive 7-day and 30-day consistency, 100 check-in, and first-goal milestones, plus a non-punitive recovery message after missed habits.
- **Quick actions** — Complete, undo, skip, and snooze from the Today list or a notification action.
- **Installable PWA** — App manifest, icons, install prompt where supported, an offline app shell, and mobile-friendly touch targets/navigation.
- **Journal** — Date-based reflections, mood selection, and draft recovery.
- **Workspaces** — Keep separate habit routines, settings, and journal histories in distinct spaces.
- **Profile and preferences** — Set a display name and optional email, rename a workspace, choose light or dark appearance, and select the start page.
- **Backups** — Export and restore JSON backups, or clear check-in and journal history while keeping habits.
- **Local-first use** — User changes update the interface and browser storage immediately. MongoDB synchronization runs in the background and retries after network failures.
- **Account isolation** — Separate accounts receive separate local storage namespaces and MongoDB ownership scopes.
- **Accessibility** — Semantic controls, labelled habit actions and form fields, visible keyboard focus, and reduced-motion support.
- **Privacy-safe diagnostics** — API, sync, authentication, database, and notification failures use allow-listed event codes; passwords, tokens, journal text, and personal data are not logged.

## Tech Stack

| Layer | Technology | Details & Purpose |
| --- | --- | --- |
| **Frontend Framework** | **Next.js (App Router)** & **React** | Authenticated application shell, layout, and client/server components |
| **Languages** | **TypeScript** & **JavaScript (ES Modules)** | Type-safe server routes, DTOs, and schemas; pure ES modules for habit recurrence calculation |
| **Styling** | **Vanilla CSS3 (Modular & Custom Properties)** | Zero-overhead CSS modules (`palette.css`, `motion.css`, `insights.css`, `journal-pro.css`) with light/dark theming |
| **Offline & PWA** | **Service Worker & Web App Manifest** | Standalone PWA installability, offline app shell caching, and browser notifications |
| **Client Storage** | **Browser `localStorage`** | Immediate local-first persistence partitioned by user ID (`habitual:workspace:{userId}`) |
| **Backend / API** | **Next.js Route Handlers** (Node.js runtime) | User-scoped RESTful API endpoints (`/api/auth`, `/api/sync`, `/api/health`, `/api/telemetry`) |
| **Database** | **MongoDB (Atlas / Community)** | Document store with strict JSON Schema validators, unique composite indexes, and TTL counters |
| **Security & Auth** | **Node.js `crypto.scrypt` & Signed Cookies** | Salted scrypt password hashing, 7-day `HttpOnly` / `SameSite=Lax` signed cookies, and rate limiting |
| **Testing & Quality** | **Node.js Test Runner (`node:test`) & `tsx`** | 30 automated unit, conflict, and scalability tests; load benchmark simulations (`scripts/load-test.ts`) |
| **Linting & Standards** | **ESLint (Flat Config)** | Strict code quality enforcement (`eslint.config.mjs`) with Next.js core rules |

### Architecture and Data Flow

- **Local-first persistence**: User actions immediately mutate client state and browser storage for instant responsiveness with zero UI latency.
- **Resilient background sync**: `app.js` (and `public/legacy/app.js`) queues and debounces cloud updates via `workspace-repository.js` and `/api/sync`, featuring automatic retries with capped exponential backoff (`scheduleMongoRetry`) and deterministic conflict resolution.
- **Gradual React migration**: The existing high-performance JavaScript/CSS UI is served at `/legacy/index.html` within the Next.js App Router shell to guarantee continuous feature stability while migrating.
- **Multi-tenant isolation**: Every database query, update, and local storage key is scoped to the authenticated `userId`.
- **Privacy-safe diagnostics**: Error telemetry only accepts allow-listed error codes without logging passwords, tokens, or personal reflections.

## Getting started

### Requirements

- Node.js 20.9 or newer
- npm
- MongoDB Atlas or another MongoDB deployment

Install dependencies:

```bash
npm install
```

Create `.env.local` from the example file and set the server-only values:

```bash
cp .env.example .env.local
```

```dotenv
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-host>/habitual?retryWrites=true&w=majority
MONGODB_DB=habitual
SESSION_SECRET=<random-secret-at-least-32-bytes>
```

Generate a strong session secret with Node.js:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Keep `.env.local` private. It is excluded from version control, and no database credentials or session secrets are exposed to client code. For Atlas, configure a database user with the minimum required permissions and allow the development machine or deployment network in Atlas network access rules.

Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) (or the live URL), and sign in with the pre-configured demo account (`test@example.com` / `Password@123`), or register a new account. MongoDB is required for account creation and cloud sync; once authenticated, changes are still saved locally before synchronization.

### Optional migration of existing single-user MongoDB data

The first version of Habitual stored cloud data under a fixed owner key. To allow only the intended account to claim that data, set `LEGACY_DATA_CLAIM_EMAIL` to the exact email address that should own the old records **before that account signs up**:

```dotenv
LEGACY_DATA_CLAIM_EMAIL=you@example.com
```

The migration runs only for that matching account and only while it is the first registered account in the database. It moves the legacy ownership fields to the account ID and adds user ownership/version fields to child records without deleting habits, check-ins, journals, or settings. The old owner-only indexes are replaced with user-scoped indexes. Remove the migration variable after the account has been created.

If a browser has pre-authentication local data, the sign-in/sign-up page offers to import it into that account. The app stores a user-scoped local copy immediately and retains it if the network is offline. Do not accept this prompt on a shared device unless the old browser data belongs to the account you are signing into.

## Authentication and security

- Sign-up, sign-in, sign-out, and session inspection are handled by server routes.
- Passwords are never stored in plaintext. They are hashed with Node.js `scrypt`, a random per-password salt, and timing-safe verification.
- Sessions use a signed, seven-day, `HttpOnly`, `SameSite=Lax` cookie. The cookie is `Secure` in production. `SESSION_SECRET` must be configured and is used only on the server. The signed session can be verified without a database round-trip so a previously signed-in user can still open the locally saved app while MongoDB is temporarily unavailable. On a known device, a cached browser identity selects only that device’s local data offline; it never authorizes API requests.
- The Next.js home page redirects unauthenticated visitors to `/login`. The sync API independently checks the session; the client cannot authorize itself by submitting a user ID.
- Account email addresses are normalized and protected by a unique index. Sign-in and sign-up attempts are rate-limited by a privacy-preserving hash of the request identity, with temporary records removed by MongoDB TTL indexes.
- API request bodies have size limits, reject malformed and unexpected fields, and return a consistent error envelope. Database failures return generic messages without credentials or stack traces.
- Every cloud query and write is scoped to the user ID read from the authenticated session. Workspace IDs are also scoped in child collection queries.

## MongoDB collections and indexes

The schema is applied on first authenticated API use, or manually with:

```bash
npm run db:setup
```

| Collection | Contents |
| --- | --- |
| `users` | Normalized email, display name, scrypt password hash, and version metadata |
| `workspaces` | User-owned workspace names and active-workspace state |
| `habits` | User- and workspace-owned habit definitions, recurrence, and optional per-habit reminders |
| `routineStacks` | User- and workspace-owned reusable habit sets with recurrence snapshots |
| `habitCompletions` | User-, workspace-, habit-, and date-keyed completion status; missed status is derived from due dates |
| `goals` | User- and workspace-owned goals with linked habit IDs and progress |
| `journalEntries` | User- and workspace-owned dated journal entries |
| `workspaceSettings` | User-owned appearance, start page, journal draft, and reminder preferences |
| `userProfiles` | User-owned profile name and optional email |
| `authRateLimits` | Hashed, expiring authentication-attempt counters |

Collections use MongoDB JSON Schema validators. Unique indexes enforce account email uniqueness and prevent duplicate user/workspace/date records. User ID is included in ownership and lookup indexes. Schema setup is repeatable; existing documents are not dropped by the setup command.

## Local-first sync and conflict policy

The browser saves each action immediately to that account’s local storage, then schedules a cloud save. Only one write runs at a time; changes that arrive during a write are queued. When a request fails, the local copy stays available and a retry runs with exponential backoff, capped at one minute. The browser retries when it comes back online and displays the sync state plus the last successful sync time.

Mutable MongoDB records carry `updatedAt` and an incrementing `version`. Completion records use `(userId, workspaceId, habitId, date)` as their natural key. Independent completion dates are upserted separately rather than replacing the entire completion collection. If two devices edit the same completion, the newer client `updatedAt` wins; equal timestamps deterministically prefer completed, then skipped, then pending. Explicit unchecks and clear-history operations write timestamped pending records so a stale device cannot silently restore an older check-in.

Workspace, habit, goal, completion, and journal snapshots are saved transactionally. Journal entries are keyed by workspace and date and upserted individually; explicit clear-history removes journal entries. MongoDB Atlas deployments should use a replica set because sync writes and the legacy ownership migration use transactions.

## Reminders and PWA behavior

Browser notifications are opt-in in **Settings → Reminders**. Habit reminder settings can inherit workspace defaults or explicitly enable/disable reminders and use an IANA time-zone name plus selected weekdays. Workspace settings control quiet hours, missed-habit nudges, the in-page reminder sound, and the weekly review day/time. Browser permission is requested only after the user presses the enable button.

Reminders run while Habitual is open and visible. The service worker can display a notification already generated by the foreground app and handle its quick actions; it cannot reliably schedule new reminders after the browser closes. Closed-browser delivery would require push subscriptions, VAPID keys, a server scheduler, and a push service, none of which are part of this release. The optional sound is a short in-page tone; OS notification sounds remain device-controlled.

The web manifest, app icons, install affordance, and service worker make the site installable in supported browsers. The worker caches the app shell and public static assets, while API requests always use the network. After signing in online once, a user can reopen the cached app and work against that device’s local copy offline. Sync resumes after connectivity returns. Initial sign-in and account creation still require a network connection.

## Backup format

New exports use `format: "habitual-backup"`, `schemaVersion: 4`, `version: 4`, and an ISO export timestamp. Restore accepts earlier version-2 and version-3 full-workspace formats, migrates them to the current in-memory version, validates workspace, habit, routine, check-in, journal, reminder, and goal data, rejects malformed files, and asks before replacing workspace data. Imports are limited to 10 MB. Clearing history and restoring a backup remain explicit confirmation actions.

## Retention and progress

Milestones are derived from recorded completion dates, completion totals, and completed goals; no achievement appears without supporting data. Recovery copy stays constructive and skipped occurrences remain intentional rest days. XP, levels, social/accountability features, health/wearable integrations, and AI coaching are not included; any future gamification should remain optional and secondary to consistency, completion, and goal progress.

## Diagnostics

Server logs contain a timestamp, allow-listed event name, severity, and short error code only. The authenticated `POST /api/telemetry` route accepts an allow-list of client sync and notification errors and rejects arbitrary payloads. The app does not configure a third-party monitoring provider.

## Recurrence and calculation rules

`lib/habit-engine.js` is the shared pure date engine used by the browser interface and sync input validation. Dates are stored as `YYYY-MM-DD` keys and iterated as UTC date-only values to avoid daylight-saving and midnight conversion errors. Habits use typed recurrence objects; the old weekday array is retained for compatibility and normalized when loaded.

- Weekly-frequency habits use stable, evenly spaced weekdays (for example, three times per week uses Monday, Wednesday, and Friday).
- Interval schedules use their saved anchor date; weekly intervals repeat on the anchor weekday.
- A monthly day-of-month schedule clamps to the last calendar day when needed. Monthly frequency distributes the target days through the month.
- Unrecorded past scheduled occurrences are missed. Future occurrences remain pending. Skipped occurrences are excluded from completion-rate denominators and ignored by streak continuity.
- Streaks count consecutive scheduled occurrences rather than calendar days, so weekly and interval schedules use the same unit.
- Consistency is the number of distinct dates with at least one completed scheduled occurrence. Completion rate, current streak, best streak, and consistency are independent metrics.
- Behavioral observations are deterministic and withheld until there is enough recorded data.

Legacy weekday arrays and boolean check-ins remain readable. The next normal sync writes recurrence metadata and adds a status field alongside the legacy completion boolean. Existing workspaces, habits, completions, journals, and ownership records are retained. The repeatable schema setup creates the new goals collection; goal records are scoped to the authenticated user and workspace.

## API routes

| Route | Behavior |
| --- | --- |
| `POST /api/auth/register` | Validate credentials, create an account, establish a session, and optionally claim legacy data |
| `POST /api/auth/login` | Verify credentials and establish a session |
| `POST /api/auth/logout` | Clear the session cookie |
| `GET /api/auth/session` | Return the current public user or `null` |
| `GET /api/health` | Report whether MongoDB is configured and reachable, without returning secrets |
| `GET /api/sync` | Read the authenticated user’s workspace store |
| `POST /api/sync` | Initialize an authenticated user’s cloud store from local data |
| `PUT /api/sync` | Validate and save the authenticated user’s workspace store |
| `POST /api/telemetry` | Accept allow-listed, privacy-safe client sync/notification error events |

Errors use `{ "success": false, "error": { "code": "...", "message": "..." } }` with codes such as `UNAUTHORIZED`, `FORBIDDEN`, `VALIDATION_ERROR`, `CONFLICT`, `RATE_LIMITED`, and `DATABASE_ERROR`.

## Commands

```bash
npm run dev        # Start the development server
npm run build      # Create a production build
npm run start      # Run the production server
npm run lint       # Run ESLint
npm test           # Run authentication, authorization, recurrence, reminder, backup, and scalability unit tests (30 tests)
npm run test:load  # Run high-concurrency load and latency benchmark simulation
npm run db:setup   # Create/update MongoDB collections and indexes
```

## Project structure

```text
app/                    Next.js pages, authentication UI, and API routes
  api/auth/             Registration, sign-in, sign-out, and session routes
  api/health/           MongoDB health endpoint
  api/sync/             Authenticated workspace sync endpoint
  api/telemetry/        Allow-listed client diagnostics endpoint
  manifest.ts           Installable web app manifest
  pwa-controls.tsx      Service worker registration, install prompt, and offline state
lib/                    Authentication, recurrence engine, reminder/backup validation, sync, schema, and MongoDB helpers
lib/workspace-contracts.ts  Client-safe routine DTOs and workspace repository contract
workspace-repository.js     Browser adapter for local workspace persistence and sync
public/                 Service worker, offline page, app icons, and legacy interface assets
scripts/                 MongoDB schema setup command
tests/                   Authentication, authorization, sync-conflict, habit engine, reminder, and backup unit tests
index.html               Legacy Habitual markup
app.js                   Legacy browser UI and local-first persistence
*.css                    Existing interface styles
```

## Current limitations

The existing habit screens remain JavaScript hosted in an iframe; the UI has not yet been fully converted to React components. The foundation includes password sign-up/sign-in but does not yet include email verification, password reset, OAuth, or account recovery. Sessions are stateless, so logout clears the current browser’s cookie and global session revocation requires rotating `SESSION_SECRET`.

Automated unit tests cover authentication validation, ownership-scope helpers, completion conflict ordering, recurrence/date boundaries, streaks, consistency, goals, reminders, backup validation/migration, and high-concurrency scalability benchmarks (30 automated tests in total). MongoDB-backed API integration tests and browser E2E tests are not yet configured. Production readiness still requires deployment-specific environment setup, monitored health checks, a MongoDB backup/restore plan, real-device PWA/accessibility review, and a decision on whether closed-browser push reminders are required. Browser-only reminders are intentionally not described as reliable background delivery.

## Product expansion roadmap

Implementation-ready plans for the next product phase are maintained in [`docs/product-roadmap/`](docs/product-roadmap/README.md). They cover platform modernization, habit templates, richer targets, planning, analytics, reliable reminders, coaching, retention, sharing, integrations, workspace tools, and release quality. Curated starter routines and user-saved custom routine stacks are shipped in v1.0.0 (documented in [02-habit-templates-and-routine-stacks.md](docs/product-roadmap/02-habit-templates-and-routine-stacks.md)).

## Release history

### v1.0.0 (Current)
- **Local-first core with cloud sync**: Offline-ready browser persistence with user-scoped background MongoDB Atlas sync and deterministic conflict resolution.
- **Routines & Custom Stacks**: Curated routine starters (Morning reset, Evening wind-down, Focus block, Gentle movement) plus user-saved reusable workspace routine stacks (`schemaVersion: 4`).
- **Flexible recurrence engine**: Daily, weekdays, custom weekly days, weekly frequency, intervals, and monthly scheduling.
- **Goals & Reflections**: Workspace-scoped goals with linked habit progress, daily journal with mood tracking and draft persistence.
- **Smart Reminders**: In-app notifications, quiet hours crossing midnight, timezone-aware scheduling, and completion-based smart suggestions.
- **Scalability & Security**: High-concurrency performance benchmarks (`npm run test:load`), scrypt password hashing, rate-limiting, and privacy-safe diagnostics.
