# Frontend

Vue 3 with `<script setup lang="ts">`, Vite, vue-router. No state library: the
app has one workspace and one detail page, and a store would be ceremony.

## Layering

```
views/       route-level containers. Wire children, hold page state, stay thin.
components/  render and emit. No fetching, no routing, no business rules.
lib/         composables (reactive state), the API client, formatters, wire types.
styles/      tokens.
```

The test for placement: logic you cannot unit-test without mounting a component
is in the wrong layer.

- `WorkspaceView.vue` composes the header with the search rail, the filter bar,
  the market block, the result list and, from 75rem, the pane with the chosen car.
  It holds view-only state such as the sort order and the open disclosures.
- `VehicleBody.vue` shows one car, in the pane and on the car page. `useVehicle`
  loads the car, its price history and the market of the saved search in
  `?suche=`. Without one, or if it no longer exists, it takes the first saved
  search that lists the car (`comparisonSearch`) and names it. In the pane the
  list hands its own market report in, so the pane and the row judge the car
  against the same set, also after a filter change.
- `VehicleView.vue` is the car page: the way back to the list and `VehicleBody`.
- `useWorkspace` owns searches, criteria, results and the report.
- `useCollectionProgress` owns the SSE stream, the reconnect attempts and the
  polling fallback.
- `useSession` owns the login state, one for the whole app.
- `useReviewQueue` owns the proposals that wait for the owner.
- `useLastVisit` keeps the visit time per saved search for the change marks, the
  change count and the "Änderungen zuerst" sort.
- `priceScale`, `portalRows`, `sourceState` (also the warning about old portal
  data) and `criteriaSummary` are pure helpers, as are `listQuery`, `listPage`,
  `chartData` (what a chart may show and what to say instead), `verdict` (the
  sentence about a price: distance to the median in euros and the quarter or half
  it lies in), `priceChange` (when the car's price last moved) and `carFigures`
  (the figures of a car with their units). `useWidth` lets a chart draw at its
  real width, and `useWide` says whether the list has a pane beside it.
- `useFocus` and `listReady` place the keyboard focus and the scroll position.
- `errorText.ts` turns an error into the German line on screen.
- `api.ts` is the only module that calls `fetch`. It sends `x-carscope-request`
  on every request and reports every 401 to `useSession`, which then falls back
  to the visitor view.

Splitting the two composables is deliberate. One file did both, so reading how a
search is saved meant reading exponential polling backoff.

## Layout of the two pages

[design.md](design.md) is the source of truth for the look and the budgets. The
header holds the name, the saved searches, the source state with the time of the
last successful run, and the account links. Under it the list column shows, in
order: filters, market block, counts of adverts left out, list heading with its
controls, rows, pager. Each row places its car on one price scale shared by the
list (`PriceScale`).

From 75rem the list column and the pane sit side by side, and each scrolls by
itself; the page does not scroll. The title of a row is a link: with a pane it
leads to the list address with `fahrzeug=<id>`, which chooses the car for the
pane, and without one it leads to the car page. Nothing intercepts the click.
`listReady` keeps the scroll position of the list column for the way back from a
car page, because the router restores only the window.

The pane and the car page lead with the photos, then title, price, the sentence
about the price, the price change, the scale, the adverts per portal and the
price history. The car page adds the data table and the seller's text.

Three or more saved searches take a header row of their own, so that none is cut
off. Below 34rem the saved searches and the view controls of the list sit behind
a disclosure that names what is selected, the search field is part of the filter
form, and the monthly chart is in the market details. A name without spaces must
wrap.

A visitor reads one sentence beside the name that says what the site does. The
market block and the car name the portals whose data is old (`staleNotice`).

## List state

Sort, "Nur unter Median", period, page, the open saved search and the car in the
pane live in the address (`listQuery`), so a reload, a shared link and the way back from a car
page show the same list. The router restores the scroll position once the rows
are on screen (`listReady`). Unsaved edits in the filter form are not kept.

The address is written only after results have arrived, so a failed first load
keeps what was asked for.

## Focus

No action may leave the focus on `body`.

- A control that can be busy or at its limit gets `aria-disabled`, not
  `disabled`, and ignores the press.
- Where an action removes its control, `restoreFocus` takes the first target that
  exists: the next item of the same list, then the control that opened it.
- A route change focuses the `h1`. A step back from a car page focuses that car's
  link without scrolling, and the `h1` only if the car is no longer listed.
- A new page of the list focuses and shows the list heading.

## Undo in place

A removed car leaves an undo line in its place (`withUndo`), so no later row
moves. The line appears and takes the focus before the list has reloaded. A new
search, another saved search, or a change of sort, period or "Nur unter Median"
drops it. A deleted saved search has its own undo line under the searches for 8
seconds.

## Errors

A component never prints `Error.message` of an arbitrary error. `errorText` maps a
missing connection (`ApiError` with status 0) and each status to German. It keeps
a server message that is German, which it tells by an umlaut or "ß"; a German
server message without one is replaced by the status text. A message the web app
writes itself is thrown as `UserError`.

## Visitor and owner

The view passes `owner` down as a prop; components decide only what to render.
A visitor has no delete, hide, release, source switches, source error texts, held
list or job progress. "Suchen" reads the stored cars and starts no collection,
and "Zur Prüfung senden" takes the place of saving. The owner sees "Zur Prüfung
(n)" while proposals wait, and "Abmelden". The server enforces every rule; the
hidden controls are not the protection.

## The domain comes from core

`apps/web` depends on `@carscope/core`. `Criteria`, the country and fuel lists,
`wattToPs`, `DAY_MS`, `DEFAULT_WINDOW_MONTHS` and `LOW_MILEAGE_KM` are imported,
not restated. The client held its own copies once, and the lists drifted: the API
accepted eleven countries and the UI offered eight.

`lib/types.ts` keeps only what is genuinely wire-shaped, plus `EditableCriteria`,
a mutable mapping of the readonly domain `Criteria` for form binding.

## Props and models

Props go down, events come up, and a component never writes to a prop. Where a
child edits a parent's object, it takes a model:

```ts
const criteria = defineModel<EditableCriteria>({ required: true });
defineProps<{ loading: boolean; collecting: boolean }>();
const emit = defineEmits<{ search: [] }>();
```

`FilterBar` used to receive `criteria` as a prop and push into
`props.criteria.markets`. `defineModel` gives the same two-way binding without a
component reaching into its parent's state.

Derived values are `computed`. Watchers are for side effects, not for mirroring
one piece of state into another.

## Design tokens

`styles/tokens.css` holds every colour, spacing step, radius and font stack, plus
the dark theme under `[data-theme="dark"]`, which `App.vue` sets from the system
preference. Components reference tokens and never a raw value:

```css
.chip { padding: var(--s1) var(--s3); border: 1px solid var(--edge); }
.step { background: var(--scrim); color: var(--on-scrim); }
```

That includes overlays over photography (`--scrim`, `--scrim-strong`,
`--scrim-soft`) and the placeholder illustration palette (`--tone-1-back` through
`--tone-6-fore`), which a component picks by index. Inline SVG reads them the
same way. A component holding its own colour array is the half-tokenised failure:
finish the token set instead, and add a token before introducing a raw value.

`<style scoped>` on every component, so none can leak CSS into another. `App.vue`
carries no styles at all; the global layer is `tokens.css`.
`tests/web/design.test.ts` fails on a raw colour or size, a banned decoration or
an unknown token.

## App shell

`index.html` declares an SVG favicon, a 180 px apple-touch-icon and a web
manifest, all served from `public/` and versioned with the build. The fonts (Source
Serif 4 and Source Sans 3, one variable file each, with their licence texts) are
served from `public/fonts/`; there are no third-party style or font requests.

## Safety and accessibility

No `v-html` anywhere. Inputs carry real labels or `aria-label`, the segmented
controls report `aria-pressed`, disclosure buttons report `aria-expanded`, and
the error line is `role="alert"`. A skip link leads to the list, and each route
has one `main`, one `h1` and its own title. Contrast comes from the tokens, so it
stays consistent across both themes.

## Dev and build

`npm run dev` starts the API on 8080 and Vite on 5173, with `/api` and `/media`
proxied. `npm -w @carscope/web run build` runs `vue-tsc` and then Vite, and is one
of the four CI gates. In the container the API serves the built SPA itself, and
`setNotFoundHandler` returns `index.html` for anything that is not `/api/`.
