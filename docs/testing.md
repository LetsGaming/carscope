# Testing

`node:test`, run directly against TypeScript through Node's type stripping. No
Jest, no Vitest, no transform step.

```
npm test                          # node:test over tests/**
npm run typecheck                 # tsc + vue-tsc
npm -w @carscope/web run build    # vue-tsc + vite build
```

## The four gates

CI runs `tsc`, `vue-tsc`, the test suite and the web build on Node 24, and every
one has to be green. The build is a gate because `vue-tsc` checks templates that
`tsc` never sees, and because a broken import only shows up when Vite resolves it.

The same strictness applies to test code. A test that needs an assertion to
compile is testing the wrong thing or reading a value the wrong way.

## Layout

```
tests/core/       statistics and dedup scoring, called directly
tests/collector/  parsing, the run loop, adapters against fixtures
tests/api/        the HTTP surface through app.inject, on an in-memory database
tests/web/        web composables and helpers, error texts, the design lint and the state generator
tests/bench/      the recorded searches replayed against their answer keys
tests/fixtures/   captured result pages, trimmed to a few listings
```

The suites mirror the source tree. A test for `packages/core/src/stats.ts` goes
in `tests/core/stats.test.ts`.

## What each layer tests

**core** is pure functions, so tests call them with values and assert the result.
Percentile interpolation, monthly reliability thresholds, the effect gate on
price factors, `identityKey` bucketing and `matchScore` thresholds are all
testable without any environment.

**collector** tests parsers against saved pages. `parseList` is a pure
`string → Result<ListPage>`, so a fixture is the entire test environment. The run
loop is tested against `mock`, a deterministic in-process adapter, and a store
double. `HttpClient` takes a `transport`, so a test serves a canned `Response`
without a network.

**api** builds a real app with `DATABASE_FILE=":memory:"` and
`COLLECT_ENABLED_SOURCES="mock"`, then drives it with `app.inject`. Collection is
a background job, so `helpers.ts` exposes `finish(app)`, which waits for the job
rather than the response.

A test that changes data sends `ownerHeaders(app)` from `helpers.ts`, which
inserts an admin key. `auth.test.ts` holds a table of every `/api` route as
visitor or owner; a route that is missing from it fails the test.
`session.test.ts` covers the login and `submissions.test.ts` the review queue.

`npm run a11y [-- <screenshot-dir>]` is not a CI gate. It builds the web app and
checks seeded states in a real browser, as visitor and as owner, at five widths
(360, 544, 768, 1024, 1440) in both themes: contrast, text and target size,
horizontal overflow (also with an 80-character search name without spaces), a page
that scrolls beside the list and the pane, landmarks, headings, titles, and the
layout and script budgets of [design.md](design.md). It also drives every action
that removes or replaces a control by keyboard and checks that the focus and the
scroll position survive. It starts one server per role and theme, because a
visitor's reads are limited per minute. Each state database carries a
`carscope.offline` file, so no portal is contacted.

`scripts/states.ts <data-dir> empty|one|few|twelve|notices|many|thousand` builds
the same states for a look by hand. It refuses a directory that already holds a database.

On Windows, three data-directory tests in `tests/api/` fail because they rely
on POSIX file permissions. CI runs on Linux.

Nothing in the suite touches the network. Photos and detail pages are switched
off in most API tests and exercised deliberately in `photos.test.ts`.

## The benchmark

`tests/fixtures/bench/<search>/` holds seven recorded searches. `pages.json.gz`
is every result page the collector was served, after its parser ran, with phone
numbers, addresses and seller names removed. `truth.json` is a hand-made answer
key: for each advert whether the search should list it, which adverts are the
same car, and whether it is still online.

`npm run bench` replays the pages through the collector, the store, the grouping,
the result query and the market report, and prints per search: matching adverts
missed, adverts listed wrongly, cars stored as one, cars stored as several,
adverts ended wrongly, and the reported count and median against the true ones.
`--scenarios` adds later runs built from the recording by a known change (every
fifth advert removed, repriced, posted again, a run cut short).

`npm run bench:record -- r1 <search>` records a search from the portals into
`DATA_DIR/bench`, which is not in the repository. With those raw pages present
the benchmark runs the parsers too. After a parser change run
`npm run bench -- --derive`, or the committed pages hold the old parser's output.

`tests/bench/baseline.test.ts` replays the five open searches in CI. No advert
that was ever listed correctly may be lost (`baseline.json`), and no figure may
fall behind the best state reached (`accepted.json`, rewritten with
`npm run bench -- --accept`, so a step back is a visible change to that file).
`tests/bench/order.test.ts` replays the pages in shuffled order and expects the
same cars. Two searches are held out and are not replayed by any test.

A replay answers by address. The first two rounds were recorded while the
Kleinanzeigen address still carried the model filter, so their pages answer the
address without it. A replay of those rounds therefore shows at least what the
filter let through. An address that a round does not hold counts as "not
recorded" and fails, so after a change to an address, record the search again.

`tests/core/properties.test.ts` checks rules over 10,000 generated cases from a
seeded generator (`tests/helpers/random.ts`): every duplicate rule gives the same
answer whichever advert is named first, percentiles rise with the share asked
for, every price lands in one band.

## What earns a test

- **A fixed bug gets a regression test**, named for the behaviour rather than the
  function. `tests/api/contracts.test.ts` and `tests/collector/photos.test.ts`
  exist because each case in them was a real defect.
- **A new adapter** gets a fixture and a `parseList` test before the adapter is
  finished. Three of the four adapters here were written twice because the first
  version guessed at the markup.
- **A new contract** between layers gets a test that would fail if the two sides
  drifted, such as asserting the request schema offers exactly the domain's
  country list.

Assertions carry a message where the failure would otherwise be a bare
`false !== true`. "It renders" is not a test.

## Fixtures

Real captures, trimmed to a handful of listings. To refresh one, run the search
by hand, save the page and cut it down. `COLLECT_BROWSER_DEBUG=true` writes every
fetched page and a screenshot to `DATA_DIR/debug`, which is the fastest way to get
a current capture of a portal that only answers a browser. Pages fetched through
the challenge solver are written there too, without a screenshot, since the
solver drives its own browser and does not hand one back.