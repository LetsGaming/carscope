# Redesign audit (baseline)

Superseded on 2026-12-24: the direction chosen from this document is no longer in use.
The current direction and its rules are in [design.md](design.md).

State of the web app before the redesign. Measured on 2026-12-08 at commit `0d31e8d`.

Surface type: product tool first, public-facing site second. All design tokens are
open. The redesign may change visuals, layout and text.

## Method

A production build served by the API on a throwaway database from `npm run seed`
(152 generated cars, 12 active, one saved search). Chromium through Playwright at
360, 544, 1024 and 1440px, light and dark. Contrast is computed from the rendered
colours.

Limits of the test data: one saved search, no merged cars, no held adverts, no
running or failed collection, drawn photos. States that need them were read in the
code, not seen.

## Measurements

| Measure | Value |
|---|---|
| Distinct text sizes on the offer list | 10 (10 to 22px) |
| Elements below 12px on the offer list | 24 |
| Radius values | 4px, 2px, 99px, 50% |
| Shadows | 0 |
| Font families | 1 (system) |
| Failing contrast pairs, offers (light / dark) | 16 / 14 |
| Failing contrast pairs, market | 13 / 13 |
| Targets below 24px | 3 on offers |
| Horizontal overflow | none at any width |
| Page height, offers, 12 results (360 / 1440) | 6683 / 2667px |
| First result starts at y (360 / 544 / 1024 / 1440) | 1162 / 925 / 629 / 343px |
| Tab presses to reach the first result | 41 |
| Chart label size at 360 (market / detail) | 3.1 / 3.5px |
| `main` landmarks, skip link | 0, none |
| Page title | "Fahrzeugmarkt" on every route |

## Findings

Severity: 1 blocks or misleads, 2 slows or confuses, 3 polish.

### The page says something that is not true

| # | Where | Finding | Sev | Fix |
|---|---|---|---|---|
| F1 | `WorkspaceView.vue` `counts` | Only the active search has a count. All others show "0 aktuell". (code) | 1 | Show real counts from the API, or none. |
| F2 | `services/market.ts` `medianDays`, `MarketPane.vue` | "bis verkauft oder zurückgezogen", but the median includes cars that are still listed. (code) | 1 | Compute over ended adverts, or change the label. |
| F3 | `MarketPane.vue` "Steht im Schnitt" | The value is a median, not an average. | 2 | Say median. |
| F4 | `PriceChart.vue`, `WorkspaceView.vue` `target` | The upper price filter is drawn as "dein Ziel". It is a filter bound. It also stretches the axis and flattens the data. (seen) | 1 | Remove, or make a target its own input. |
| F5 | `WorkspaceView.vue` empty state | "Links unter Quellen". The control is in the header. | 2 | Correct the text. |

### Information order

| # | Where | Finding | Sev | Fix |
|---|---|---|---|---|
| L1 | `FilterBar.vue` | The full filter form is always open. At 360px the first car is more than one screen down. | 1 | Collapse filters to a summary of the active criteria. |
| L2 | `WorkspaceView.vue` | The market median is on a second tab. Offers show a percentage to a median that is not visible. | 1 | Put the median and spread with the offers. |
| L3 | `ResultRow.vue` | The deviation from the market is 13px, below the price and as quiet as the drop text. It is the reason to use the tool. | 2 | Give it a position and a shape that compare down a column. |
| L4 | `ResultRow.vue` | "unter Median" appears twice per row (figure and flag). "gesenkt" repeats the drop line. | 2 | One statement per fact. |
| L5 | `ResultRow.vue` | Rows are about 120px tall with a large empty middle at 1440. Three cars per screen. | 2 | Denser rows, aligned columns. |
| L6 | `VehicleView.vue` | The photo takes the first screen. At 360 the price is below the description and the chart. No market comparison on this page. | 1 | Price and market position first. |
| L7 | `VehicleView.vue` "Gefunden auf" | Source names are not links. Only the first advert can be opened. No price per portal. (code) | 1 | One row per advert with link and price. |
| L8 | `MarketPane.vue` | Four large figures with captions as a hero (a known template pattern). | 3 | One sentence or a compact strip. |

### Access

| # | Where | Finding | Sev | Fix |
|---|---|---|---|---|
| A1 | `tokens.css` `--ink-3` | 2.78 to 4.15:1 in both themes. Used for labels, places, captions. | 1 | New token value. |
| A2 | `tokens.css` `--over`, dark `--accent` | 4.07:1 and 4.43:1 on small text. | 1 | New token values. |
| A3 | `PriceChart.vue`, `PriceHistory.vue` | The SVG scales its text. 3px labels at 360. (seen) | 1 | Draw to the measured width. |
| A4 | App shell | No `main`, no skip link, one title for all routes. | 2 | Add all three. |
| A5 | Workspace | 41 Tab presses to the first result. | 2 | Skip link and a collapsed filter form. |
| A6 | `WorkspaceView.vue` tabs | `role="tab"` without tab panels or arrow keys. | 2 | Complete the pattern or use plain buttons. |
| A7 | Sort select, title link, "Entfernen" | 19 to 22px high. | 2 | 24px minimum. |
| A8 | `PriceChart.vue` | Values are not available as text or on hover. | 2 | Point readout and a table fallback. |

### State and safety

| # | Where | Finding | Sev | Fix |
|---|---|---|---|---|
| S1 | `SearchRail.vue` | The × deletes a saved search at once. No undo. (code) | 1 | Undo. |
| S2 | `WorkspaceView.vue` | A source that is stale but not failing looks fresh. Only "zuletzt" in the header, taken from the newest source. | 1 | State per source, visible where the data is. |
| S3 | `WorkspaceView.vue` | Notes about held, unknown and excluded adverts sit below the pager. At 24 results nobody reaches them. | 2 | Put the counts above the list. |
| S4 | `VehicleView.vue` | A delisted car has no ended marker on its page. (code) | 1 | Add it. |
| S5 | `MarketPane.vue` | Thin months are veiled only at the start of the series. (code) | 2 | Mark every thin month. |

### Consistency and text

| # | Where | Finding | Sev | Fix |
|---|---|---|---|---|
| C1 | Components | 13 declared font sizes, no scale. | 2 | A type scale as tokens. |
| C2 | Components | Pills, 4px boxes and underlined text all act as toggles or actions. | 2 | One form per role. |
| C3 | `FilterBar.vue` chips | Country codes with the name only in `title`. | 3 | Names, or a list control. |
| C4 | `FilterBar`, `ResultRow`, `SourcePanel`, `WorkspaceView` | Em dashes in files, some in visible text. | 3 | Remove. |
| C5 | `MarketPane.vue` | Dead expression `pct(0) === "+0 %" ? "" : ""`. | 3 | Delete. |
| C6 | `docs/frontend.md`, `docs/testing.md` | Claim no raw values and 203 tests. Both are out of date. | 3 | Update with the redesign. |

## Tell inventory, current state

Present: stat row as hero (market), pill shapes with no rule (chips, flags,
presets), a ruled list repeated for every row. Absent: gradients, gradient text,
glass, glow, eyebrow labels, numbered sections, arrow link text (one back arrow
only), pulsing badges.

The app does not read as generated. It reads as unranked: everything has the same
small, grey weight, and the controls come before the answer.

## Persona walk

- **First visit.** The page is named "Fahrzeugmarkt" and opens on a form. Nothing
  says that cars are merged across portals or that prices are tracked. With no
  saved search there is no example of an answer.
- **Keyboard.** No skip link. 41 stops before the first car.
- **360px.** Filters fill the first screen and more. Charts are unreadable.
- **Daily hunter of one rare car.** Cannot see what is new since the last visit.
  A sort by days listed exists, but nothing marks what is new or what dropped.
  This is a main task, and the page has no answer to "what changed".
