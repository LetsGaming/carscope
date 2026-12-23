# Operating

Running carscope, configuring it, and what to do when a source stops working.

## Requirements

**Node 24 or newer, plus Chromium.** No compiler, no Python, no Visual Studio
Build Tools.

The project runs TypeScript directly through Node's type stripping, so there is
no build step for the server; `tsc` is a checker only. Storage uses Node's
built-in `node:sqlite`, so there is no native module to compile. That matters
more than it sounds: a native SQLite driver has to ship a prebuilt binary for
every Node major on every platform, and the release after a Node major lands is
exactly when it does not.

`engine-strict=true` is set, so npm refuses to install on an older Node with a
clear message instead of failing later.

## Running it

```
cp .env.example .env
npm install
npx playwright install chromium   # the portals only answer a real browser
npm run seed                      # optional: two years of generated history
npm run dev                       # API on :8080, Vite on :5173
```

`.env` is read at startup. Settings there override the defaults in the
configuration table; `ENV_FILE` points somewhere else. **An empty value means unset**: a key
with nothing after the `=` falls back to its default rather than being read as an
empty string, which is why the optional keys in `.env.example` are commented out
rather than left blank.

Docker, which needs none of that:

```
cp .env.example .env
docker compose up -d --build
```

The same `.env` drives both ways of running this. Compose passes it into the
container and overrides only the handful of keys that describe the container
itself, so `DATA_DIR=./data` stays correct for a checkout while the container
still uses `/data`. Nothing is configured in `docker-compose.yml` that belongs in
`.env`, and `.env` never enters the image.

The image installs Chromium itself. The container serves the built SPA from the
API, so only port 8080 is exposed, and the database and photos live in the
`/data` volume. `CARSCOPE_PORT` and `CARSCOPE_DATA` change where that port and
that volume land on the host. Compose sets `init: true` so Chromium's child
processes are reaped rather than accumulating as zombies.

### The data directory

The database, the photos and the browser profile live in `/data`, a bind mount
from the host. Nothing has to be prepared: the entrypoint starts as root, hands
that directory to the account the server runs as, and drops root before the
server starts. A directory created by Docker, left behind by an earlier run, or
made by hand all work the same way.

The files end up owned by uid 1000. Set `CARSCOPE_UID` and `CARSCOPE_GID` in
`.env` to `id -u` and `id -g` if they should belong to your own account instead.

Setting `user:` on the service in `docker-compose.yml` disables the handover,
because the entrypoint then never has the privilege to chown anything. That is
supported, and the server says which directory it cannot write to if the
ownership does not line up.

### The solver is not started by default

```
docker compose up -d                    carscope alone
docker compose --profile solver up -d   carscope and a bundled Byparr
```

carscope does not depend on the solver: without one, the sources listed in
`COLLECT_SOLVER_SOURCES` fall back to the browser. A solver that already runs
somewhere else is used by pointing `COLLECT_SOLVER_URL` at it and leaving the
profile alone, which is the usual case when it lives in its own container, LXC or
machine:

```
COLLECT_SOLVER_URL=http://192.168.2.41:8191/v1      an LXC or another host
COLLECT_SOLVER_URL=http://host.docker.internal:8191/v1   the Docker host itself
COLLECT_SOLVER_URL=http://byparr:8191/v1            the bundled container
```

`host.docker.internal` resolves on Linux too, because compose maps it to the
host gateway. The bundled solver publishes to loopback only; `BYPARR_PORT`
changes that.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` / `HOST` | `8080` / `0.0.0.0` | Listen address |
| `DATA_DIR` | `./data` | SQLite file and photo store |
| `DATABASE_FILE` | `DATA_DIR/carscope.sqlite` | Overrides the database path alone |
| `ENV_FILE` | `.env` | Read settings from somewhere else |
| `LOG_LEVEL` | `info` | Pino level; `silent` in tests |
| `WEB_ROOT` | unset | Serve a built SPA from this path |
| `HTTPS` | `false` | Behind TLS; enables headers browsers ignore on plain HTTP |
| `CORS_ORIGIN` | unset | Comma-separated allowed origins for `/api/*`; `/api/public/v1/*` always allows any origin |
| `TRUST_PROXY` | `false` | Comma-separated addresses or CIDR ranges of your reverse proxy. Never `true`. A hop count stops the server at startup; see [Behind a reverse proxy](#behind-a-reverse-proxy) |
| `PUBLIC_API` | `true` | `false` removes `/api/public/v1/*` entirely |
| `PUBLIC_DEFAULT_LIMIT` | `50` | Items per page on a public list when `?limit=` is absent |
| `PUBLIC_MAX_LIMIT` | `200` | Hard cap on `?limit=`, regardless of what is asked for |
| `PUBLIC_CACHE_TTL_MS` | `30000` | How long a public response is memoised; `0` disables caching |
| `OWNER_PASSWORD` | unset | The owner login, 12 to 200 characters; see [The owner login](#the-owner-login). Unset: nobody can log in, and changes need an API key |
| `RATE_LIMIT_WINDOW_MS` | `60000` | The window every rate-limit tier below counts against |
| `RATE_LIMIT_ANON_MAX` | `30` | Requests per window to `/api/public/v1/*` with no API key. The viewing routes of `/api/*` have a fixed 120 per minute |
| `RATE_LIMIT_KEY_MAX` | `600` | Requests per window for any key, scoped or not |
| `RATE_LIMIT_WRITE_MAX` | `60` | Requests per window to each changing route |
| `WEBHOOK_TIMEOUT_MS` | `10000` | Deadline for one webhook delivery attempt |
| `WEBHOOK_MAX_ITEMS` | `50` | Vehicles included in one webhook payload |
| `WEBHOOK_MAX_FAILURES` | `10` | Consecutive failures before a webhook disables itself |
| `COLLECT_ENABLED_SOURCES` | the three DE portals | Initial adapter selection |
| `COLLECT_INTERVAL_MINUTES` | `360` | Scheduler tick basis |
| `COLLECT_MIN_HOST_INTERVAL_MS` | `2500` | Minimum gap between requests to one host |
| `COLLECT_MAX_PAGES` | `15` | Pages per source, country and run |
| `COLLECT_TIMEOUT_MS` | `15000` | Deadline for one HTTP request |
| `COLLECT_USER_AGENT` | a current Chrome string | Plain fetches only; the browser sends its own |
| `COLLECT_STORE_PHOTOS` | `true` | `false` records photo URLs without downloading |
| `COLLECT_LOCALE` | `de-DE` | Browser locale and `accept-language` |
| `COLLECT_TIMEZONE` | `Europe/Berlin` | Browser timezone |
| `COLLECT_DEADLINE_MS` | `300000` | Hard stop for one collection run |
| `COLLECT_BROWSER` | `auto` | `auto`, `always` or `never` |
| `COLLECT_BROWSER_HEADLESS` | `true` | `false` shows the window while debugging |
| `COLLECT_BROWSER_CHANNEL` | unset | `chrome` uses real Chrome, not bundled Chromium |
| `COLLECT_BROWSER_DEBUG` | `false` | Write every fetched page and a screenshot to disk |
| `COLLECT_BROWSER_USER_AGENT` | unset | Overrides Chrome's own header; usually leave it alone |
| `COLLECT_CONCURRENCY` | `3` | Sources collected at once |
| `COLLECT_MAX_DETAILS` | `0` | Detail pages per run; off by default, see [collecting.md](collecting.md) |
| `COLLECT_ASSET_INTERVAL_MS` | `150` | Pacing for images, separate from pages |
| `COLLECT_BROWSER_PROFILE_DIR` | unset (`/data/browser-profile` in Docker) | Reuse a profile warmed up once by hand |
| `COLLECT_BROWSER_CDP` | unset | Attach to a browser you already run |
| `COLLECT_BROWSER_STEALTH` | `off` | `patched` applies fingerprint corrections |
| `COLLECT_BROWSER_BLOCK_ASSETS` | `true` | `false` loads images too |
| `COLLECT_BROWSER_TRACE` | `false` | Record every browser step to a trace zip |
| `COLLECT_BROWSER_SLOWMO_MS` | `0` | Pause between actions, for watching |
| `COLLECT_DEBUG_KEEP` | `50` | Traces and debug pairs kept per host |
| `COLLECT_SOLVER_URL` | unset | Byparr or FlareSolverr endpoint |
| `COLLECT_SOLVER_SOURCES` | unset | Which sources go through it |
| `COLLECT_SOLVER_TIMEOUT_MS` | `60000` | How long a challenge may take |
| `COLLECT_SOLVER_CLEARANCE_TTL_MS` | `1800000` | How long a solved host's cookies are replayed before re-solving |
| `COLLECT_BROWSER_SETTLE_MS` | `1500` | Wait for client-side rendering |
| `COLLECT_SOURCE_DEADLINE_MS` | `120000` | Hard stop for one source in one country |
| `COLLECT_PHOTO_BUDGET_MB` | `2000` | Photo store size before pruning |

`COLLECT_ENABLED_SOURCES` only sets the **initial** state. After that, sources
are switched in the UI under "Quellen" and the choice is stored in the database,
so an install is never one undiscovered env var away from finding nothing. Every
source shows its state and the reason for it: off, never run, blocked, or the
error from its last attempt.

`mock` is a deterministic in-process source. It needs no network and is what the
test suite exercises.

## The owner login

Visitors may view and may propose a search. Changes and collection need the
owner: a login with `OWNER_PASSWORD`, or an API key.

```
OWNER_PASSWORD='at least 12, at most 200 characters'
```

- A shorter or longer password stops the server at startup. Spaces at both ends
  are removed.
- Put the value in single quotes if it contains `#`. Without quotes, `.env`
  reading can cut it off at the `#`, and a shorter password then applies.
- Unset: the web app offers no login, and the server logs a warning.
- A login lasts 30 days. A changed password ends every session.
- Docker Compose passes the value from `.env` into the container.

A visitor's proposal waits under "Zur Prüfung" until the owner accepts or
rejects it. A proposal is not collected before that.

## Exposing carscope publicly

Set `OWNER_PASSWORD`, and set `HTTPS=true` behind TLS so that the session cookie
is `Secure`. Scripts and dashboards that only read should use
`/api/public/v1/*`; see [http-api.md](http-api.md). Keys for scripts that
change data:

```
npm run keys -- issue "some-dashboard" --scope admin
```

In the container (the image has no npm):

```
docker compose exec -u 1000:1000 carscope node --experimental-strip-types apps/api/src/tools/keys.ts issue "some-dashboard" --scope admin
```

Keys are issued only by this CLI, never through the API itself. Run it with no
arguments to see its usage. `revoke <prefix>` revokes a key and `list` shows what
exists.

### Tools in the container

`npm run <name>` is for a checkout. The image has no npm; call the file instead:

```
docker compose exec -u 1000:1000 carscope node --experimental-strip-types apps/api/src/tools/<name>.ts
```

`<name>` is `keys`, `capture`, `explain`, `fingerprint` or `session`.

`docker compose exec` does not pass through the entrypoint, so without `-u` the
command runs as root, and a file it creates in `/data` belongs to root. The
server may then be unable to write it. Use the ids of the server: `1000:1000`, or
your `CARSCOPE_UID` and `CARSCOPE_GID`. `docker compose run` does pass through the
entrypoint and needs no `-u`.

`session import` reads a directory that the container can see: copy the export
into the data directory and pass `/data/<folder>`. `warmup` opens a window, so run
it on a desktop checkout.

### Behind a reverse proxy

Set `TRUST_PROXY` to the proxy's address or CIDR range, never `true`. Without
it, every visitor has the proxy's address. All visitors then share one count for
each limit: five wrong passwords from a stranger lock the owner out of the login
for 15 minutes.

Limits count IPv4 addresses one by one and IPv6 addresses per /64.

**`TRUST_PROXY` is false unless a reverse proxy is the only way to reach this
process.** Rate limiting keys its anonymous bucket on `req.ip`, which Fastify
only trusts a client-supplied `x-forwarded-for` for when `trustProxy` is set.
Setting it while the port is reachable by anything other than that proxy lets
any caller spoof the header and pick their own bucket — strictly worse than
not rate-limiting at all, because it looks protected and is not. Leave it
unset unless you know exactly what sits between the internet and this port.

Name the proxy by the address this process sees it connect from:

```
TRUST_PROXY=127.0.0.1                 # proxy on the same host, run from a checkout
TRUST_PROXY=172.18.0.0/16             # proxy in a Docker network (use your subnet)
TRUST_PROXY=192.168.2.10,10.0.0.0/8   # two proxies in a chain: list both
```

`loopback`, `linklocal` and `uniquelocal` also work as names for those ranges.
Do not use `true`. It trusts every caller, so a client can choose its own address
and get past the login limit. The server logs a warning.

A hop count such as `TRUST_PROXY=1` is refused at startup. It cannot check who
connects, and current Fastify versions trust nobody when given one. Replace the
number with the proxy's address or range. An entry that is not an address, a
range or one of the names above also stops the server.

## Keeping a database offline

An empty file named `carscope.offline` in the folder of the database file (the
data directory by default) stops the server from contacting any portal. It
turns off the browser and the solver and refuses every outgoing page and photo
request, whatever the settings say. The `mock` source still works. Use it for a
copy of a database or for test states. The server reads the file at startup and
logs a warning. Webhooks are still delivered.

## Troubleshooting

**`EBUSY: resource busy or locked` during `npm install` on Windows.** A running
dev server or editor is holding files in `node_modules`. Stop `npm run dev`,
close any watching process, then:

```
rmdir /s /q node_modules
npm ci
```

**`Unsupported engine`.** Node is older than 24. `node:sqlite` is unflagged from
Node 23.4 onward; below that it needs `--experimental-sqlite`, which the scripts
do not pass.

**Swapping the storage driver.** Everything SQLite-specific is in
`apps/api/src/db/index.ts` plus the repositories. Row types extend `SqlRow`, a
column-name map, so nothing outside that layer knows which driver is in use.

## Debugging a run

Why a car is missing has three possible answers, and each leaves a different trace.

**The portal never returned it.** The run's `fetched` count says how many came
back, and `nach N Seiten abgebrochen` says the page limit was reached with more
waiting.

**It was returned and then rejected.** Every criterion a source cannot express is
verified afterwards, and each rejection is logged with the criterion and the
value that failed it:

```json
{"source":"autouncle","criterion":"powerPs","found":"200 PS",
 "title":"Nissan Skyline R33 GTS","url":"https://…"}
```

The run also reports `N Treffer nachträglich aussortiert`, so a source whose
query is looser than the search shows up rather than looking merely unlucky.

**Something went wrong in the browser.** Record the whole session:

```
COLLECT_BROWSER_TRACE=true
npx playwright show-trace data/traces/www.autouncle.de/2026-08-09T11-44-02-123Z-001--de-gebrauchtwagen-Nissan-Skyline-page-2.zip
```

Every fetch gets its own trace and its own debug pair, under a directory per
host, named by timestamp and by the page fetched:

```
data/debug/www.autouncle.de/
  2026-08-09T11-44-02-123Z-001--de-gebrauchtwagen-Nissan-Skyline-s-min_hp-280.html
  2026-08-09T11-44-02-123Z-002--de-gebrauchtwagen-Nissan-Skyline-page-2.html
  2026-08-09T11-44-02-123Z-003--de-d-224706435-gebraucht-1998-nissan-skyline.html
```

Names sort into the order the fetches happened, so a directory listing is a
timeline of the run. `COLLECT_DEBUG_KEEP` (default 50) caps how many are kept per
host; the oldest go first. A file named after the host alone is overwritten by
the next fetch of that host, which is a snapshot of whatever happened last rather
than a record of the run.

The trace steps through every navigation, click and network call with a
screenshot and a DOM snapshot at each one. Pair `COLLECT_BROWSER_SLOWMO_MS=500`
with `COLLECT_BROWSER_HEADLESS=false` to watch it happen instead.

## Seeing what a portal actually served

A portal that refuses answers with HTTP 200 and a challenge page, so a status
code tells you nothing. Two ways to look:

```
COLLECT_BROWSER_DEBUG=true      # writes DATA_DIR/debug/<host>/<time>--<page>.{html,png} per fetch
npm run capture -- "<url>"      # fetches one page and saves it, headed if configured
npm run bench                   # replays the recorded searches against their answer keys (docs/testing.md)
npm run bench:record -- r1 <search>   # records one benchmark search from the portals
```

`COLLECT_BROWSER_HEADLESS=false` opens a visible window, but a collection run
closes each page as soon as it has the markup, so the artefacts on disk are
usually more useful than watching. Both write a screenshot, which is the quickest
way to tell a bot wall from a cookie dialog.

## Cleaning up a database

`npm run cleanup` brings a database in line with the current rules: it holds
wanted ads and placeholder prices, moves the adverts named in `KNOWN_REPAIRS`
(`services/cleanup.ts`) off the car a merge put them on, merges duplicates,
points photo rows at the files already on disk, and cuts price rows down to the
first and last of each run of one price. It prints the counts before and after
and the monthly market numbers before and after.

The default is a dry run: it copies the database to a temporary file, changes
the copy and deletes it. `--apply` writes a backup next to the database
(`carscope.sqlite.before-cleanup-<time>`), changes the database and runs
`VACUUM`. Stop the server first, because a collection job running at the same
time would merge or hold cars under the cleanup. In the container:

```
docker compose stop carscope
docker compose run --rm carscope node --experimental-strip-types apps/api/src/tools/cleanup.ts
docker compose run --rm carscope node --experimental-strip-types apps/api/src/tools/cleanup.ts --apply
docker compose up -d carscope
```

The cleanup is safe to run twice; a second run changes nothing.
