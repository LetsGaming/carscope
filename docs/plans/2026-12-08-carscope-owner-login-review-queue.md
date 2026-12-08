# Owner login and review queue implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task.

**Goal:** Visitors view and propose; only the owner changes data or makes carscope contact a portal.

**Architecture:** A password login creates a server-side session next to the existing API keys, and one guard (`requireScope`) accepts either. Visitor proposals live in their own table until the owner accepts them.

**Tech stack:** Fastify 5, TypeBox, `node:sqlite`, `node:crypto`, Vue 3. No new dependency.

**Spec:** [../specs/2026-12-08-owner-login-review-queue-design.md](../specs/2026-12-08-owner-login-review-queue-design.md)

Status: waiting for review. Runs before the redesign plan.

## Global constraints

- `OWNER_PASSWORD`: at least 12 characters, shorter stops the server at start. Unset: no login, one warning in the log.
- Session: 30 days, cookie `carscope_session`, `HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` when `HTTPS=true`.
- A cookie-authenticated write needs the header `x-carscope-request`.
- Login: 5 tries per 15 minutes per address. Submissions: 3 per hour per address, 20 waiting at most.
- Search text: 8 words at most.
- Applied migrations are never edited. No `any`, no new cast sites, no `!`.
- UI text is German; code, comments, logs are English. Components never call `fetch`.
- One commit per task on main. Gates after each task: `npx tsc`, `npx vue-tsc --noEmit -p apps/web/tsconfig.json`, `npm test`, `npm -w @carscope/web run build`. On Windows three data-directory tests fail before and after; that is the baseline.
- No push and no deploy without the owner's OK.

## Review focus

1. A wrong, empty or very long password (10,000 characters): 401 or 400, never 500. (Task 2)
2. An expired session or a session from an old password: treated as a visitor. (Task 2)
3. A malformed `Cookie` header: treated as a visitor. (Task 2)
4. The owner accepts the same submission twice (two tabs): second call 404, one saved search. (Task 4)
5. A session that expires while the owner's page is open: the page falls back to the visitor view. (Task 5)

## Task 1: cap the search text

**Files:** `packages/core/src/criteria.ts`, `apps/api/src/validation.ts`; test `tests/api/search.test.ts`.

**Produces:** `MAX_SEARCH_WORDS = 8` in core. `assertRangesValid` is renamed `assertCriteriaValid(criteria: Criteria): void` and also throws `Invalid` when make, model and text together have more than 8 words.

- [ ] Test `"a search text over eight words is refused"`: `GET /api/market?text=` with 9 words gives 400; with 8 words gives 200. `POST /api/searches` with 9 words gives 400. Run it; it fails.
- [ ] Implement, rename all call sites, run the gates.
- [ ] Commit: `fix: cap the words of a search`

## Task 2: owner login (additive, no route gets stricter)

**Files:**
- Create: `apps/api/src/db/migrations/008_sessions.sql`, `repositories/sessions.ts`, `services/sessions.ts`, `routes/session.ts`, `tests/api/session.test.ts`
- Modify: `config.ts`, `plugins/auth.ts`, `plugins/db.ts`, `app.ts`, `errors.ts` if needed

**Produces:**
- `Config.ownerPassword: string | null`.
- Table `sessions(token_hash TEXT PRIMARY KEY, created_at TEXT NOT NULL, expires_at TEXT NOT NULL)`.
- `SessionRepository`: `insert(tokenHash: string, expiresAt: string): void`, `isLive(tokenHash: string, now: string): boolean`, `remove(tokenHash: string): void`, `removeExpired(now: string): void`. Reached as `app.sessions`.
- `services/sessions.ts`: `verifyPassword(attempt: string, expected: string): Promise<boolean>` (`scrypt` + `timingSafeEqual`), `newSessionToken(): string` (32 random bytes, base64url), `sessionHash(token: string, password: string): string` (HMAC-SHA256 keyed by the password), `readSessionCookie(header: string | undefined): string | null`.
- `request.ownerSession: boolean`, set in `onRequest`.
- `GET /api/session` returns `{ owner: boolean, loginAvailable: boolean }`. `owner` is true for a session or a `write` key.
- `POST /api/session` body `{ password: string }` (maxLength 200): 204 with cookie, 401 on a wrong password or when no password is set. `DELETE /api/session`: 204, row removed, cookie cleared.

- [ ] Tests in `session.test.ts`: short `OWNER_PASSWORD` makes `loadConfig` throw; login sets a cookie with `HttpOnly` and `SameSite=Strict`; `Secure` only with `HTTPS=true`; the cookie makes `GET /api/session` report `owner: true`; logout ends it; a session row past `expires_at` is a visitor; the same database opened with another password treats the old cookie as a visitor; wrong, empty and 10,000-character passwords give 401 or 400; `Cookie: ;;=x%` is a visitor; the 6th try in the window gives 429. Run; they fail.
- [ ] Implement. Register the session routes after the rate limit plugin; the login route sets its own `config.rateLimit` of 5 per 15 minutes.
- [ ] Run the gates. Commit: `feat: add an owner login with server-side sessions`

## Task 3: protect everything that is not viewing

**Files:** `plugins/auth.ts`, `config.ts`, `routes/{searches,market,vehicles,sources,webhooks,events}.ts`, `plugins/rate-limit.ts`, `tests/api/helpers.ts`, every API test that writes; test `tests/api/auth.test.ts`.

**Produces:**
- `requireScope(scope)` always enforces. It passes for an owner session (any scope) or a key with the scope. A session on a non-GET request without `x-carscope-request` gets 403. No identity gets 401.
- `Config.apiKeysRequired` and `API_KEYS_REQUIRED` are removed.
- Owner only (`SCOPE.write`): `POST /api/collect`, `GET /api/collect`, `GET /api/events`, `GET /api/sources`, `PATCH /api/sources/:id`, all search and vehicle writes, `GET /api/vehicles?held=true`. Webhooks stay `SCOPE.admin`.
- `GET /api/searches` returns `postalCode: null` and `radiusKm: null` to visitors.
- Anonymous reads of `/api/vehicles`, `/api/market`, `/api/searches*`, `/api/vehicles/:id*` are limited to 120 per minute per address. Owner and keys use `keyMax`.
- Writes carry `rateLimitTiers.write` (audit SEC-004).
- `tests/api/helpers.ts`: `ownerHeaders(app: FastifyInstance): { authorization: string }`, which inserts an `admin` key.

- [ ] Rewrite `auth.test.ts`: a table of every owner-only route above, each 401 for a visitor and not 401/403 for the owner; a session write without the header is 403; visitor reads of cars, market and searches are 200; a visitor sees no postal code; `?held=true` is 401; the 121st anonymous read in a minute is 429. Run; it fails.
- [ ] Implement. `events` checks the identity before `reply.hijack()`.
- [ ] Add `ownerHeaders` to the writing tests. Run the gates.
- [ ] Commit: `feat: require the owner for every change and collection`

The web app still works for the owner through the API key field until task 5.

## Task 4: review queue

**Files:**
- Create: `db/migrations/009_search_submissions.sql`, `repositories/submissions.ts`, `routes/submissions.ts`, `tests/api/submissions.test.ts`
- Modify: `plugins/db.ts`, `app.ts`

**Produces:**
- Table `search_submissions(id TEXT PRIMARY KEY, name TEXT NOT NULL, criteria TEXT NOT NULL, created_at TEXT NOT NULL)`.
- `SubmissionRepository`: `list(): SavedSearch[]` (criteria through `readCriteria`), `count(): number`, `add(name: string, criteria: Criteria): SavedSearch`, `take(id: string): SavedSearch | null` (delete and return). Reached as `app.submissions`.
- `POST /api/submissions` (open, body `SearchBody`): 202 with no body; 429 over 3 per hour or at 20 waiting.
- `GET /api/submissions`, `POST /api/submissions/:id/accept` (201, the saved search), `DELETE /api/submissions/:id` (204): `SCOPE.write`. Unknown id: 404.
- `SearchBody.criteria.markets` gets `maxItems` equal to the number of markets.
- Accept runs `take` and `searches.create` in one `transaction`.

- [ ] Tests: a submission appears in the queue and in neither `/api/searches` nor the public list; the scheduler's source (`app.searches.list()`) does not contain it; accept moves it; second accept is 404 and leaves one search; reject removes it; a visitor gets 401 on list, accept, reject; the 4th submission in an hour is 429; the 21st waiting is 429; inverted range and 9 words are 400. Run; they fail.
- [ ] Implement, run the gates.
- [ ] Commit: `feat: queue searches from visitors for review`

## Task 5: web app

**Files:**
- Create: `lib/useSession.ts`, `lib/useReviewQueue.ts`, `components/LoginForm.vue`, `components/ReviewQueue.vue`
- Modify: `lib/api.ts`, `lib/useWorkspace.ts`, `views/WorkspaceView.vue`, `views/VehicleView.vue`, `components/{FilterBar,SearchRail,ResultRow}.vue`
- Delete: `components/ApiKeyField.vue`, `lib/useApiKey.ts`

**Produces:**
- `api.ts` sends `x-carscope-request: 1` on every request; adds `session`, `login(password)`, `logout`, `submitSearch(name, criteria)`, `submissions`, `acceptSubmission(id)`, `rejectSubmission(id)`.
- `useSession(): { owner: Ref<boolean>, loginAvailable: Ref<boolean>, load(), login(password): Promise<boolean>, logout() }`. Any 401 from a request sets `owner` to false.
- Visitor: "Suchen" refreshes the list only, no `collect` call; the save button reads "Zur Prüfung senden" and then shows "Gesendet. Die Suche erscheint nach der Freigabe."; no delete, hide, release, sources, held toggle or job progress.
- Owner: as today, plus "Zur Prüfung (n)" with "Annehmen" and "Ablehnen", and "Abmelden".
- Components take an `owner: boolean` prop and emit; they hold no rules.

- [ ] Implement.
- [ ] Run the gates. Then check by hand with `OWNER_PASSWORD` set and `COLLECT_ENABLED_SOURCES=mock`: visitor view, submit, login, accept, collect, logout, and review focus 5 (delete the session row, click "Suchen"). Check that the browser console shows no 401 loop.
- [ ] Commit: `feat: add login, visitor view and review queue to the web app`

## Task 6: settings and docs

**Files:** `.env.example`, `docker-compose.yml` if it needs the variable, `README.md`, `docs/{operating,http-api,data-layer,frontend,testing}.md`, `CHANGELOG.md`, `CLAUDE.md`.

- [ ] Document `OWNER_PASSWORD`, the route table, `TRUST_PROXY` behind a proxy, and the breaking removal of `API_KEYS_REQUIRED` (CHANGELOG, under Unreleased). Add the missing `PUBLIC_*`, `RATE_LIMIT_*`, `WEBHOOK_*` keys to `.env.example` and remove `FX_BASE`.
- [ ] Run the gates. Commit: `docs: describe the login and the review queue`

## Not included

User accounts, password change in the app, editing a submission, notification of new submissions, the other audit findings (issues #1 and #2, BUG-002), deploy.

## Deploy note

Set `OWNER_PASSWORD` in the host's `.env` before the first start, or nobody can change anything. The redesign plan names `ApiKeyField.vue`; task 5 removes it.
