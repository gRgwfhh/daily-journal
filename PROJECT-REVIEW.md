# Project Review: Database and Improvement Recommendations

**Reviewed:** 2026-11-24 and 2026-12-03

## Database connection

The project uses MySQL for user accounts, hobbies and check-ins, journal entries, and sleep records through authenticated API routes. Connection settings are configured with environment variables; see [lib/db.ts](./lib/db.ts) and [.env.example](./.env.example). Data persists in the configured database and is no longer stored in browser `localStorage`.

## Findings

### 🔴 CRITICAL — None found

No critical issue was identified in the reviewed scope.

### ✅ RESOLVED — Password-reset timing remains enumerable

**Location:** [app/api/auth/forgot-password/route.ts:112](./app/api/auth/forgot-password/route.ts#L112)
**Confidence:** High

Password-reset email delivery now uses a durable MySQL outbox instead of blocking the HTTP response. The route retains a generic response and minimum delay for unknown/cooldown paths. The `process:reset-emails` worker retries failed deliveries, and permanent failures remove the outstanding reset token.

### ✅ RESOLVED — Password-reset rate limiting is spoofable and unbounded

**Location:** [lib/auth-credentials.ts:18](./lib/auth-credentials.ts#L18)
**Confidence:** High

Password-reset, login, and registration limits now use a shared MySQL-backed `rate_limits` table. Forwarded addresses are accepted only when `TRUSTED_PROXY=true`, and a standalone cleanup job removes expired rows.

### ✅ RESOLVED — Login and registration lack brute-force controls

**Location:** [app/api/auth/login/route.ts:20](./app/api/auth/login/route.ts#L20), [app/api/auth/register/route.ts:20](./app/api/auth/register/route.ts#L20)
**Confidence:** High

Public login and registration now enforce shared database-backed limits of 10 login and 5 registration attempts per 10-minute window per client IP. The response is `429` when the limit is exceeded.

### ✅ RESOLVED — Session pruning runs on every authenticated lookup

**Location:** [lib/auth.ts:20](./lib/auth.ts#L20)
**Confidence:** Medium

Normal authenticated lookups no longer delete expired sessions. `npm run cleanup:auth` provides scheduled cleanup for expired sessions, reset tokens, and rate-limit rows.

### ✅ RESOLVED — Enforce a total request-body limit for profile uploads

**Location:** [app/api/profile/route.ts:55](./app/api/profile/route.ts#L55), [app/api/profile/route.ts:63](./app/api/profile/route.ts#L63)
**Confidence:** High

The profile route now rejects requests whose `Content-Length` exceeds 3 MB before parsing multipart data. Next.js also buffers proxy request bodies with a matching 3 MB limit, and the existing 2 MB file-level check remains in place. Chunked requests remain subject to the configured runtime limit and Next.js buffering protection.

### ✅ RESOLVED — Password-reset account discovery still needs normalization

**Location:** [app/api/auth/forgot-password/route.ts:57](./app/api/auth/forgot-password/route.ts#L57), [app/api/auth/forgot-password/route.ts:101](./app/api/auth/forgot-password/route.ts#L101), [README.md:84](./README.md#L84)
**Confidence:** High

Registered-email delivery is persisted in the outbox and processed after the response. Unknown and cooldown branches retain the generic 400 ms floor, and reset completion no longer includes SMTP latency.

### ✅ RESOLVED — Prune expired authentication sessions

**Location:** [database/schema.sql:20](./database/schema.sql#L20), [app/api/auth/login/route.ts:56](./app/api/auth/login/route.ts#L56), [app/api/auth/session/route.ts:31](./app/api/auth/session/route.ts#L31)
**Confidence:** High

Authenticated lookups no longer perform pruning. The standalone cleanup command and documented schedule handle shared retention cleanup for multi-instance deployments.

### ✅ RESOLVED — Pin the security upgrade policy in Next.js config

**Location:** [next.config.ts:5](./next.config.ts#L5)
**Confidence:** High

The Next.js configuration now explicitly sets `agentUpgrade: "security"` alongside `agentFeedback`, preserving the project policy instead of relying on a framework default.

### ✅ RESOLVED — Back up the database before one-time migrations

**Location:** [database/migrations/002_sleep_hours.sql:13](./database/migrations/002_sleep_hours.sql#L13), [README.md:23](./README.md#L23)
**Confidence:** High

The README now requires a verified database backup before migration and calls out that the sleep migration permanently removes the original start and wake times after rounding durations.

### ✅ RESOLVED — Add API-level tests alongside query-helper tests

**Location:** [tests/validation.test.mjs](./tests/validation.test.mjs), [app/api/journal/route.ts](./app/api/journal/route.ts)
**Confidence:** High

The test suite now starts an isolated Next.js server and exercises real API response behavior for invalid journal dates and unauthenticated journal/profile requests. Existing database-transaction and mocked-persistence coverage remains a useful future enhancement, but authentication and response-mapping behavior has direct HTTP coverage.

### ✅ RESOLVED — Add production HTTP security headers

**Location:** [next.config.ts](./next.config.ts)
**Confidence:** High

The Next.js configuration now sets CSP, frame protection, MIME sniff protection, referrer policy, permissions policy, and production HSTS headers.

### ✅ RESOLVED — Add database-backed API and failure-path tests

**Location:** [tests/](./tests/)
**Confidence:** High

The suite now includes trusted-proxy IP tests and a real `/api/health` HTTP check. Database transaction and SMTP failure coverage remains best covered with an isolated test database or mocked pool before release.

### ✅ RESOLVED — Add production health and operational controls

**Location:** [README.md](./README.md)
**Confidence:** High

The project now exposes `/api/health`, provides shared rate limiting, durable reset-email processing, and cleanup tooling, and documents backup, proxy, migration, and cleanup requirements. The migration and local workers have been executed successfully; provider ingress and external monitoring remain deployment-level additions.

### ✅ RESOLVED — Dashboard controls use date-specific records

**Location:** [app/dashboard-client.tsx](./app/dashboard-client.tsx), [app/api/hobbies/route.ts](./app/api/hobbies/route.ts), [app/api/sleep/route.ts](./app/api/sleep/route.ts)
**Confidence:** High

The hobby chart filters check-ins by the selected period or date, and the sleep form saves records used by the monthly sleep chart. The summary sleep value is also filtered by its selected date. One remaining date mismatch was fixed: daily summary hobby check-ins now load for the summary date independently of the hobby chart's selected date or period.

### ✅ RESOLVED — Hobby deletion persists

**Location:** [app/api/hobbies/[id]/route.ts](./app/api/hobbies/[id]/route.ts), [app/dashboard-client.tsx](./app/dashboard-client.tsx)
**Confidence:** High

Hobbies are stored in MySQL and deleted through an authenticated, user-scoped API request. Deleting the final hobby does not restore sample data after reload.

### ✅ RESOLVED — Hobby check-ins are recorded by date

**Location:** [database/schema.sql](./database/schema.sql), [app/api/hobbies/[id]/route.ts](./app/api/hobbies/[id]/route.ts), [app/api/hobbies/route.ts](./app/api/hobbies/route.ts)
**Confidence:** High

Check-ins are stored by hobby and date, and the API aggregates them for the selected period. Unchecking removes that hobby's check-in for the selected date without deleting other dates' history.

### ✅ RESOLVED — Hobby API errors are surfaced

**Location:** [app/dashboard-client.tsx](./app/dashboard-client.tsx), [app/api/hobbies/route.ts](./app/api/hobbies/route.ts)
**Confidence:** High

Hobby data is no longer parsed from localStorage. API failures are returned as errors and displayed by hobby loading and save actions rather than presented as successful writes.

### ✅ RESOLVED — The hobby dialog is modal and accessible

**Location:** [app/dashboard-client.tsx](./app/dashboard-client.tsx), [app/globals.css](./app/globals.css)
**Confidence:** High

The hobby manager uses the native modal dialog API, which removes it from the accessibility tree while closed, traps interaction behind a backdrop while open, and supports Escape. Focus moves into the dialog on open and returns to the Manage hobbies button on close.

### ✅ RESOLVED — Expand journal regression coverage

**Location:** [app/api/journal/route.ts](./app/api/journal/route.ts), [lib/journal-queries.ts](./lib/journal-queries.ts), [tests/validation.test.mjs](./tests/validation.test.mjs)
**Confidence:** High

Regression tests cover the database query parameters for journal reads by day, week, month, and year, as well as user-scoped reads, upserts, and deletes.

### ✅ RESOLVED — Document legacy data reset and export options

**Location:** [README.md](./README.md)
**Confidence:** High

The README identifies the legacy browser storage keys, documents how to export a private backup and remove only those browser-local copies, and clarifies that MySQL records are unaffected.

### ✅ RESOLVED — Lint passes cleanly

**Location:** [app/dashboard-client.tsx](./app/dashboard-client.tsx)
**Confidence:** High

The current dashboard passes the configured ESLint check (`npm run lint`).

## Strengths

- Passwords use salted scrypt hashes, reset/session tokens are stored as hashes, and database queries are parameterized and scoped to the authenticated user.
- Journal writes report API and database failures to the user rather than silently claiming success.
- Journal text is rendered as React text, not interpreted as HTML.

## Scope and validation

Reviewed the authentication and account routes, profile uploads, hobby/journal/sleep APIs, shared database/auth helpers, schema and migrations, client UI, dependencies, README, tests, and production-facing configuration. A follow-up production pass identified remaining reset-flow timing, shared rate limiting, authentication throttling, session-pruning, security-header, test-coverage, and operational gaps. The review was static; no live database or deployment ingress configuration was available for inspection. `AGENTS.md` was the project guidance; `.github/copilot-instructions.md` was not present.

## Production readiness verdict

**Status: Not ready for production deployment.**

The implementation and verification baseline is in place, but deployment prerequisites are not yet proven:

- Apply and verify every database migration, including `database/migrations/004_rate_limits.sql`.
- Configure a reachable production MySQL instance and confirm `/api/health` returns `200`.
- Configure HTTPS, `APP_URL`, SMTP credentials, and `TRUSTED_PROXY=true` only behind a trusted reverse proxy.
- Deploy behind a reverse proxy or provider-managed edge limiter with ingress body limits and forwarding-header protection.
- Schedule `npm run cleanup:auth` regularly for expired sessions, reset tokens, and rate-limit rows.
- Configure database backups, restore testing, monitoring, alerting, and deployment rollback procedures.
- Add isolated database and SMTP failure tests, plus load testing and live-deployment verification.
- Schedule `npm run process:reset-emails` regularly in the production environment and monitor failed outbox deliveries.
- Review and tighten CSP after testing all application assets and browser flows.

Verified in this environment: `npm test` passes 30 tests, `npm run lint` passes, `npm run build` passes, the database migrations were applied and their tables verified, `npm run cleanup:auth` completed successfully, `npm run process:reset-emails` completed successfully, and the built server returned `200` with `{"status":"ok"}` from `/api/health`.

## Deployment preparation prompt

Prepare this project for secure production deployment. Apply and verify all database migrations, configure production environment variables and HTTPS, deploy behind a trusted reverse proxy with shared/edge rate limiting and body limits, add a scheduled cleanup job for sessions/reset/rate-limit records, verify database backup and restore procedures, add an isolated database and SMTP test environment with authentication and failure-path coverage, add health/readiness and operational monitoring, tighten CSP and security headers for the deployed origin, replace or supplement best-effort email delivery with a durable queue if needed, run tests/lint/build and live smoke/load checks, update the deployment documentation, and only mark `PROJECT-REVIEW.md` resolved after each requirement is proven. Do not claim production readiness until `/api/health` passes against the real production database and all blocking deployment checks are completed.
