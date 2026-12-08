# carscope implementation plan: redesign, owner login, review queue

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task.

**Goal:** Visitors view and propose; only the owner changes data or makes carscope contact a portal.

**Architecture:** A password login creates a server-side session next to the existing API keys, and one guard (`requireScope`) accepts either. Visitor proposals live in their own table until the owner accepts them.

**Tech stack:** Fastify 5, TypeBox, `node:sqlite`, `node:crypto`, Vue 3. No new dependency.

**Spec:** [../specs/2026-12-08-owner-login-review-queue-design.md](../specs/2026-12-08-owner-login-review-queue-design.md)

Status: approved 2026-12-08, built with subagents. This is the only plan to work from.

## Order

The redesign session was cancelled on 2026-12-08, so one executor does all of it,
in this order:

| Task | Work |
|---|---|
| 0 | Finish redesign step 5 and merge `redesign` into main |
| 1 to 6 | Search cap, login, protection, review queue, web, docs |
| 6a | Delisting per search (issue #1) |
| 6b | Portals stop overwriting each other's photos (BUG-002) |
| 7 | One price rule for a merged car (issue #2) |
| 8 | Change marks (redesign step 6) |
| 9 | Car page and charts (redesign step 7) |
| 10 | Verify, critique, docs (redesign step 8) |

Redesign steps 1 to 4 are committed (`e1028f3`, `9cb3a33`, `6a04ee6`, `c15d05a`).
Their text and the approval decisions stay in
[2026-12-08-carscope-redesign-ledger.md](2026-12-08-carscope-redesign-ledger.md).
Rules: [../design.md](../design.md). Findings: [../redesign-audit.md](../redesign-audit.md).

### Redesign audit coverage

Checked against branch `redesign` at `c15d05a` by reading the code, not by running
the app. "Step" means the redesign step that owns the finding.

| Findings | State |
|---|---|
| F1 to F5, C5 (false statements) | Done, step 2 |
| A1, A2, C1 (contrast, type scale) | Done, step 3. Not measured here |
| L1, L2, S1, S2, S3, A4, A6, C3 | Done, step 4 |
| A5, A7, C2, L8 | Probably done, step 4. Needs the `a11y` run to confirm |
| C4 (em dashes) | One file left, `lib/useApiKey.ts`; login task 5 deletes it |
| L3, L4, L5 | In progress, step 5 |
| "What changed since my last visit" (persona walk) | Open, step 6 |
| L6, L7, S4, S5, A3, A8 | Open, step 7 |
| C6 (stale docs) | Test count fixed on main (`9f8cd10`); the rest in step 8 |

Related code audit items: step 7 shows a price per advert (L7). It must use the
rule from issue #2 (lowest live price) where it names the price of the car.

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

## Task 0: finish step 5 and merge

**State:** uncommitted in `.claude/worktrees/redesign`: `ResultRow.vue`,
`WorkspaceView.vue`, new `PriceStrip.vue` and `lib/priceScale.ts`, two tests.
On 2026-12-08 `tsc`, `vue-tsc` and the web build passed, 353 of 356 tests passed
(the 3 known Windows failures), and a trial merge into main had no conflict.

**Done when** (from step 5): page height at 1440 with 12 results is at most 1600px,
the scale logic is unit tested, and 0, 4 and 200 cars have been looked at.

- [ ] In the worktree run `npm run a11y -- <scratch dir>`. Look at the screenshots for `empty`, `few` and `many`. Fix findings that belong to steps 1 to 5. Record those that belong to later steps here.
- [ ] Run the gates. Commit: `feat: show each car on one price scale`
- [ ] On main: `git merge --no-ff redesign -m "feat: merge the ledger redesign"`, then run the gates and `npm run a11y` again.
- [ ] Remove the worktree and the branch only after the owner confirms.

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
- Owner only (`SCOPE.write`): `POST /api/collect`, `GET /api/collect`, `GET /api/events`, `PATCH /api/sources/:id`, all search and vehicle writes, `GET /api/vehicles?held=true`. Webhooks stay `SCOPE.admin`.
- `GET /api/searches` returns `postalCode: null` and `radiusKm: null` to visitors. Keep the per-search counts the redesign added.
- `GET /api/sources` stays open. Visitors get the same shape with `note: null`, so state, times and failure counts show and error texts do not.
- Anonymous reads of `/api/vehicles`, `/api/market`, `/api/searches*`, `/api/vehicles/:id*` are limited to 120 per minute per address. Owner and keys use `keyMax`.
- Writes carry `rateLimitTiers.write` (audit SEC-004).
- `tests/api/helpers.ts`: `ownerHeaders(app: FastifyInstance): { authorization: string }`, which inserts an `admin` key.

- [ ] Rewrite `auth.test.ts`: a table of every owner-only route above, each 401 for a visitor and not 401/403 for the owner; a session write without the header is 403; visitor reads of cars, market, searches and sources are 200; a visitor sees no postal code and no source note, the owner sees the note; `?held=true` is 401; the 121st anonymous read in a minute is 429. Run; it fails.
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

**Starts from the merged redesign.** Follow `docs/design.md`: tokens only (the design lint fails otherwise), one primary action per view, German without "dein", targets of 24px or more, no pills or cards. Extend `scripts/states.ts` with an owner and a visitor state, and let `scripts/a11y.mjs` cover both.

**Files:**
- Create: `lib/useSession.ts`, `lib/useReviewQueue.ts`, `components/LoginForm.vue`, `components/ReviewQueue.vue`
- Modify: `lib/api.ts`, `lib/useWorkspace.ts`, `views/WorkspaceView.vue`, `views/VehicleView.vue`, `components/{FilterBar,SearchRail,ResultRow,SourcePanel,MarketLine}.vue` (as they are after the merge), `scripts/{states.ts,a11y.mjs}`
- Delete: `components/ApiKeyField.vue`, `lib/useApiKey.ts`

**Produces:**
- `api.ts` sends `x-carscope-request: 1` on every request; adds `session`, `login(password)`, `logout`, `submitSearch(name, criteria)`, `submissions`, `acceptSubmission(id)`, `rejectSubmission(id)`.
- `useSession(): { owner: Ref<boolean>, loginAvailable: Ref<boolean>, load(), login(password): Promise<boolean>, logout() }`. Any 401 from a request sets `owner` to false.
- Visitor: "Suchen" refreshes the list only, no `collect` call; the save button reads "Zur Prüfung senden" and then shows "Gesendet. Die Suche erscheint nach der Freigabe."; no delete, hide, release, source switches, source notes, held toggle or job progress. The source state summary stays visible.
- Owner: as today, plus "Zur Prüfung (n)" with "Annehmen" and "Ablehnen", and "Abmelden".
- Components take an `owner: boolean` prop and emit; they hold no rules.

- [ ] Implement.
- [ ] Run the gates. Then check by hand with `OWNER_PASSWORD` set and `COLLECT_ENABLED_SOURCES=mock`: visitor view, submit, login, accept, collect, logout, and review focus 5 (delete the session row, click "Suchen"). Check that the browser console shows no 401 loop. Run `npm run a11y` for both states; no new failure.
- [ ] Commit: `feat: add login, visitor view and review queue to the web app`

## Task 6: settings and docs

**Files:** `.env.example`, `docker-compose.yml` if it needs the variable, `README.md`, `docs/{operating,http-api,data-layer,frontend,testing}.md`, `CHANGELOG.md`, `CLAUDE.md`.

- [ ] Document `OWNER_PASSWORD`, the route table, `TRUST_PROXY` behind a proxy, and the breaking removal of `API_KEYS_REQUIRED` (CHANGELOG, under Unreleased). Add the missing `PUBLIC_*`, `RATE_LIMIT_*`, `WEBHOOK_*` keys to `.env.example` and remove `FX_BASE`.
- [ ] Run the gates. Commit: `docs: describe the login and the review queue`

## Task 6a: delisting per search (issue #1)

**Files:** create `apps/api/src/db/migrations/010_listing_searches.sql`; modify `packages/collector/src/{runner,ports}.ts`, `apps/api/src/services/store.ts`, `repositories/{vehicles,searches}.ts`; test `tests/api/delisting.test.ts`.

**Produces:**
- Table `listing_searches(listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE, search_id TEXT NOT NULL, PRIMARY KEY (listing_id, search_id))`.
- `CollectorStore.upsertListing(vehicleId, raw, adapter, observedAt, searchId)` records the pair.
- `CollectorStore.markDelisted(sourceId, searchId, seenIds, observedAt, runStartedAt): number` ends only listings of that source that this search recorded before and did not see now.
- No sweep after a run that was skipped, covered no market or saw no listing.
- Changing a saved search's criteria or deleting it removes its pairs.
- Listings stored before the migration have no pair and stay live until a search records them.

- [ ] Tests, each failing first: search B does not end search A's car; a car missing from a second run of A is ended; skipped, no-market and empty runs end nothing; editing A's criteria ends nothing on the next run.
- [ ] Implement, run the gates, update the "Known defect" paragraph in `docs/domain.md`.
- [ ] Commit: `fix: end an advert only when a search that saw it no longer does` (`Fixes #1`)

Deviation: `listing_searches` also has `missed_at`. Without it, a car of two saved searches ends and revives from run to run. A miss ends an advert only when no saved search has an unmissed pair; one-off searches never hold an advert, because they may never run again.

## Task 6b: keep photos when a car is on two portals (BUG-002)

**Files:** create `db/migrations/011_listing_image_hash.sql`; modify `packages/collector/src/{runner,ports}.ts`, `apps/api/src/services/store.ts`, `repositories/vehicles.ts`; test `tests/collector/photos.test.ts`, `tests/api/photos.test.ts`.

**Produces:**
- `listings.image_hash TEXT`. A source fetches photos again only when its own listing's set changed.
- A gallery is replaced only by a longer one, or by a changed set from the same listing that is not shorter.
- A failed download never replaces a stored `local_path` with null.
- `vehicles.image_hash` stays the hash of the stored gallery, for matching.

- [ ] Tests, each failing first: two sources with different sets download once each over two runs; a one-photo source does not shrink a six-photo gallery; a failed re-fetch keeps the local file.
- [ ] Implement, run the gates.
- [ ] Commit: `fix: keep the longer gallery when a car is on two portals`

## Task 7: one price rule for a merged car (issue #2)

**Rule:** the price of a car is the lowest latest price among its live listings.
For an ended car it is the lowest latest price of all its sources. Price changes
are counted per source.

**Files:** `apps/api/src/repositories/vehicles.ts` (`search`, `since`, `#hydrate`); test `tests/api/price-history.test.ts`.

**Produces:** `current_price`, `currentPrice` and `priceChangeCount` follow the rule in the list, the feed and the detail. One SQL definition, shared by `search` and `since`.

- [ ] Tests: two sources at a constant 40000 and 41000 give price 40000 and 0 changes, whichever ran last; when the 40000 listing ends, the price is 41000; a drop in one source counts 1. Run; they fail.
- [ ] Implement, run the gates.
- [ ] Commit: `fix: price a merged car by its cheapest live advert` (`Fixes #2`)

## Task 8: change marks (redesign step 6)

**Files:** `services/market.ts`, `routes/market.ts`, `repositories/{vehicles,filter}.ts`; create `apps/web/src/lib/useLastVisit.ts`; modify `lib/types.ts`, `components/ResultRow.vue`, `views/WorkspaceView.vue`; test `tests/web/workspace-lib.test.ts`, `tests/api/market.test.ts`.

**Produces:**
- `Result` gains `firstSeenAt: string` and `priceChangedAt: string | null` (latest time a source reported a price different from its previous one).
- `nextVisit(stored: Visit | null, now: Date): Visit` with `Visit = { visitAt: string; since: string | null }`. No stored visit: `since` is null. Under 6 hours after `visitAt`: unchanged. Later: `{ visitAt: now, since: stored.visitAt }`.
- Stored in `localStorage` per saved search id, read through a checked parser. Works for visitors and the owner.
- Row mark: "Neu" when `firstSeenAt > since`, else "Preis geändert" when `priceChangedAt > since`. Signal-colour text before the title.

- [ ] Tests for the three `nextVisit` cases, a damaged stored value (treated as none), and the two new fields. Run; they fail.
- [ ] Implement. First visit shows no mark.
- [ ] Run the gates. Commit: `feat: mark what changed since the last visit`

## Task 9: car page and charts (redesign step 7)

Covers L6, L7, S4, S5, A3, A8.

**Files:** `routes/vehicles.ts`, `views/VehicleView.vue`, `components/{ResultRow,PriceHistory,PriceChart,PhotoGallery}.vue`, `lib/api.ts`; test `tests/api/search.test.ts`.

**Produces:**
- Vehicle detail gains `delistedAt: string | null`; each listing gains `price: number | null` (latest price of its source).
- Order on the page: title, price and market position, adverts (one row per portal with price, date seen, link), price history, photos, data, description.
- Market position: the list links to `/fahrzeug/:id?suche=<searchId>`, and the page reads `/api/searches/:id/market`. Without `suche` it says that no comparison set is chosen.
- Ended cars say "Inserat beendet" (never "verkauft").
- Charts draw to their measured width, text 13px or more at 360, every value also as text reachable by keyboard. Every thin month is marked.

- [ ] API test for the two new fields; run, it fails; implement.
- [ ] Web changes. `npm run a11y` shows no `chart-text` finding.
- [ ] Run the gates. Commit: `feat: lead the car page with price, market position and adverts`

## Task 10: verify, critique, docs (redesign step 8)

- [ ] `npm run a11y` with 0 findings, for visitor and owner states.
- [ ] Screenshots of all states, widths and themes. Check the budgets in `docs/design.md`.
- [ ] Two isolated reviews (judgement, measurement) compared with the redesign audit.
- [ ] Update `docs/{frontend,testing,domain}.md` and `CHANGELOG.md`. Commit: `docs: describe the redesigned app`
- [ ] **Stop for the owner's direction on the reviews.**

## Not included

User accounts, password change in the app, editing a submission, notification of new submissions, deploy.

Still open from the code audit and not in this plan: the Medium and Low findings.

## Deploy note

Set `OWNER_PASSWORD` in the host's `.env` before the first start, or nobody can change anything. Task 5 removes `ApiKeyField.vue`, which the redesign restyled.
