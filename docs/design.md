# Design

Source of truth for the web app. Direction: **List and pane**, chosen 2026-12-24
from four rendered mockups. It replaces "Ledger with change marks" (2026-12-08),
which the owner judged plain, hard to understand, and too text-heavy with the
cars too small.

## Direction

- **Thesis.** A buyer judges a rare car by its photo and by one sentence about its
  price. The list shows both for every car, and the selected car opens large beside
  the list without a page change. It refuses the marketplace card grid with a
  traffic-light badge, and the text ledger.
- **World.** White page, near-black ink, hairline rules in place of boxes. Source
  Serif 4 for titles and prices, Source Sans 3 for everything else. Colour is kept
  for a price outside the middle half. Signature detail: one price scale with
  printed bounds, the middle half as a band, the median as a tick, and this car as
  a marker, repeated in every row on the same scale.
- **Story.** The buyer sees what the model costs, which cars are cheap or dear
  against that, and what changed, then opens the advert on the portal.
- **First viewport.** Header with name, saved searches and the search field. Left
  column: filters in one line, market block, list heading with its controls, rows.
  Right column: the selected car with photos, price, verdict, scale, adverts per
  portal, then the price history.
- **Risk.** Fewer cars per screen than a table, and a nested scroll beside a fixed
  pane. A search with 40 cars needs paging and a compact market block.

Decision budget, two axes:

1. **Composition.** List and pane, with large photography.
2. **Typography.** A serif for what the buyer compares: titles and prices.

Everything else is quiet: no accent colour, flat surfaces, no motion except a
press and a progress state.

## Tokens

Components use tokens only. `tokens.css` is the only file with raw values.
Contrast is measured against the page (`--bg`) unless a second ground is named.

| Role | Token | Light | Contrast | Dark | Contrast |
|---|---|---|---|---|---|
| Page | `--bg` | #ffffff | | #121416 | |
| Recessed (scale track, form, photo ground) | `--sunk` | #f0f2f4 | | #1e2226 | |
| Selected row | `--sel` | #eef1f4 | | #1c2126 | |
| Text, primary action | `--ink` | #14171a | 17.99, on `--sel` 15.87 | #eceef0 | 15.87, on `--sel` 13.94 |
| Secondary text | `--ink-2` | #55606b | 6.42, on `--sel` 5.66, on `--sunk` 5.72 | #a6afb8 | 8.30, on `--sel` 7.29, on `--sunk` 7.20 |
| Control border | `--edge` | #7b8794 | 3.66 | #7d8894 | 5.12 |
| Rule between rows and sections | `--rule` | #dde1e6 | | #2b3138 | |
| Middle half on the scale | `--band` | #808b96 | on `--sunk` 3.09 | #6f7a86 | on `--sunk` 3.66 |
| Price in the cheapest quarter | `--under` | #1d6b45 | 6.48, on `--sel` 5.72 | #6cc59a | 8.87, on `--sel` 7.79 |
| Price in the dearest quarter, warning | `--over` | #8f5300 | 6.17, on `--sel` 5.44 | #e3ab55 | 8.99, on `--sel` 7.89 |
| Focus ring | `--focus` | #1546c8 | 7.66 | #8fb0ff | 8.64 |

There is no accent colour. The primary action is filled ink. A link is underlined ink.

- **Type.** Source Serif 4 (titles, prices, headings) and Source Sans 3 (text,
  controls, figures in rows), self-hosted variable files, OFL-1.1. Scale `--t1` 13px,
  `--t2` 15px, `--t3` 16px, `--t4` 20px, `--t5` 26px, `--t6` 40px. 13px is the
  floor. Inputs are 16px on narrow screens. Figures are lining and tabular. Bold
  figure, regular unit: "**162.598** km".
- **Space.** 4, 8, 12, 16, 24, 32, 48px. Three meanings: tight 4, related 12, new group 32.
- **Shape.** Radius 3px. Rule 1px. No shadow. No pill. No box around a section.
- **Motion.** `--fast` 120ms for press and hover. Nothing on scroll.
- **Targets.** 28px with a pointer, 44px with a finger (`pointer: coarse`).

## Components, one form each

| Role | Form |
|---|---|
| Primary action | Filled ink. One per view |
| State change | Bordered button |
| Navigation, quiet action | Underlined text |
| Either-or choice | Segmented control |
| Set of choices (countries) | Checkboxes with full names |
| Status | Plain text, coloured only with a word that says the same |
| Price verdict | A sentence: distance to the median in euros, then the quarter or half it lies in |
| Price scale | Track with printed bounds, band for the middle half, tick for the median, marker for this car |
| Selected row | `--sel` ground and an ink bar on its leading edge, with `aria-current` |
| Change mark | "Neu" or "Preis geändert" before the title |
| Ended advert | Grey photo, grey price, "Beendet am" on the photo, "Zuletzt" before the verdict |
| Undo | A line in the place of the removed row |

The ink bar on the selected row shows real state. It is the only bar of its kind.

## Layouts

**List**, from 75rem: two columns under the header. The left column is `--list`
wide and scrolls by itself; the right column is the pane and scrolls by itself.
The left column holds, in this order: filters as one line that opens the form,
market block (median, scale, legend of the middle half, set and size, monthly
median with the number of cars per month), counts of adverts left out, list
heading with period, "Unter Median" and sort, rows, pager.

A row: photo (`--photo` wide, 3:2), then title and price on one line, verdict
sentence, data, place with age and running portals, price change with its date,
scale.

**Pane**: photo across the pane (16:9) and thumbnails, then two columns: title,
price, verdict, price change, set and size, scale, data on the left; adverts per
portal with price, state and link on the right. Then the price history, and a link
to the car page for the data table and the seller's text.

**Below 75rem** there is no pane. A row leads to the car page. The row puts the
photo beside the text from 30rem, and above the text below 30rem. The market block
keeps the median, the scale, the middle half, set and size. Below 34rem the monthly
median is in the market details, one tap away, so that the list starts sooner. Period and sort sit behind "Ansicht ändern".

**Car page**, in this order: photos, title, price and verdict, price change, scale,
adverts, price history, data, description. From 62.5rem the photos, history, data
and description are the left column, and title to adverts stay in view on the right.

## Honest data

- Each comparison names its set and size: "aus 13 Angeboten der letzten 12 Monate
  (4 aktiv, 9 beendet)".
- The distance to the median is in euros. Colour marks only a price in the cheapest
  or the dearest quarter; a price in the middle half is ink.
- The monthly median is shown without a click from 34rem, titled as the median of
  the adverts that ran in that month, with the number of cars per month. On a phone
  it is in the market details. It is a different set than the
  headline median, and the title says so.
- Thin, missing and not yet computable values say which of the three they are.
- A merged car shows price differences between its adverts. An ended car names the
  advert its last price and its end date come from.
- "Online laut Portal" is the portal's date; "beobachtet seit" is the first time
  this app saw the advert. Both are labelled.
- The header names the freshest source run with date and time, and the portals
  without new data.
- A car's price line shows the price that counts over time, changes only. With one
  price it says so in a sentence.
- A source is shown as fresh, stale (no success for 24 h), failed (with the time
  of the last good run), empty or never run. Stale data never looks fresh.
- An ended advert says so in the list and on its page, is grey, and sorts after the
  running ones. Ended is not "sold". Amber is never used for "ended".

## Copy

German, specific, short. Plain institutional voice: no "dein", no "ich". No em
dash. No significance tags. A label never repeats its heading.

## Access

WCAG AA in both themes. Visible focus, which stays in place through every action
(see [frontend.md](frontend.md#focus)). Skip link, one `main`, one `h1` per route,
a title per route. DOM order equals visual order. Chart text never scales below
13px and every chart has its values as text. Selection is never shown by colour alone.

## Banned

Cards and boxes around sections, gradients, glass, glow, shadows, pills, stat
tiles, eyebrow labels, uppercase or letter-spaced labels, arrows in link text, icon
tiles, labels on photos other than "Beendet am", middle dots as separators,
entrance animation, an accent colour, raw colour, size or spacing values outside
`tokens.css`.

## Budgets (12 results)

| Measure | Ledger | Budget |
|---|---|---|
| First car, y at 1440 / 360 | 244 / 378px | 520 / 540px |
| Tab presses to the first car, with skip link | 2 | 2 |
| JS bundle | 172,361 bytes | 182,000 bytes |

The first row starts lower than before, because the market block is part of the
list column; from 75rem the pane shows the selected car from y 90. The budgets hold
with a stale-data warning and two notices above the list. The bundle grew by the
pane and the chart that is always visible. `npm run a11y`
measures the budgets for a visitor and for the owner.
