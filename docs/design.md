# Design

Source of truth for the web app. Direction: **Ledger with change marks**, chosen
2026-12-08 (see [redesign-directions.md](redesign-directions.md)). Findings behind
these rules are in [redesign-audit.md](redesign-audit.md).

## Principle

Every car is one line on a shared price scale. The page answers "what changed" and
"is this one cheap" before it offers controls.

Decision budget, two axes:

1. **The price strip.** Market range, median, this car, its first price.
2. **A strict column grid** with tabular figures.

Everything else is quiet: one signal colour, small photos, no motion except a
press and a progress state.

## Tokens

Components use tokens only. `tokens.css` is the only file with raw values.

| Role | Token | Light | Dark |
|---|---|---|---|
| Page | `--bg` | #fbfcfd | #0f141a |
| Recessed (strip track, form) | `--sunk` | #eef2f5 | #171e27 |
| Text | `--ink` | #10171f | #e8edf2 |
| Secondary text | `--ink-2` | #4a5663 | #a3afbc |
| Control border | `--edge` | #6b7785 | #6f7d8c |
| Row rule | `--rule` | #d8dee5 | #28323d |
| Signal: focus, primary action, change marks, this car | `--signal` | #1546c8 | #8fb0ff |
| Below median | `--under` | set in step 2 | set in step 2 |
| Above median, stale, warning | `--over` | set in step 2 | set in step 2 |

There is no third grey. `--ink-3` is removed.

- **Type.** IBM Plex Sans (text) and IBM Plex Sans Condensed (figures in rows),
  self-hosted, regular and semibold. Scale `--t1` 13px, `--t2` 15px, `--t3` 17px,
  `--t4` 22px, `--t5` 28px. 13px is the floor. Inputs are 16px on narrow screens.
- **Space.** 4, 8, 12, 16, 24, 32, 48px. Three meanings: tight 4, related 12,
  new group 32.
- **Shape.** Radius 2px. Border 1px. No shadow. No pill.
- **Motion.** `--fast` 120ms for press and hover. Nothing on scroll.

## Components, one form each

| Role | Form |
|---|---|
| Primary action | Filled `--signal`. One per view |
| State change | Bordered button |
| Navigation, quiet action | Underlined text |
| Either-or choice | Segmented control |
| Set of choices (countries) | Checkboxes with full names |
| Status | Plain text, coloured only with a word that says the same |
| Change mark | Signal text "Neu" or "Preis geändert" before the title |
| Change count | Signal text beside the list heading, such as "2 neu, 1 Preis geändert" |
| Undo | A line in the place of the removed row |

## Layouts

**Workspace**, in this order: header (name, one sentence for visitors, source state), saved searches,
criteria as one summary line that opens the form, market line (median, middle
half, set and size, "Verlauf" disclosure), counts of adverts left out, list.

Row columns: photo, car (title, data, place and age, portals), price strip, price
and deviation, remove (owner only; a visitor row has no column for it). Below 64rem the strip moves under the car. Below 34rem the
row is one column with a small photo beside the price, and saved searches and the
list's view controls (period, below median, sort) are each behind a disclosure
that names what is selected. There, "Entfernen" shares the line of place and
portal. The deviation from the median and the change mark use `--t2`.

**Car page**, in this order: title, price and market position, adverts (one row per
portal: price, date seen, link), price history, photos, data, description. The
market position comes from the saved search the list showed, or else from the
first one that lists the car, which the page then names.

## Honest data

- Each comparison names its set and size: "Median 37.550 € aus 12 aktiven Angeboten".
- Thin, missing and not yet computable values say which of the three they are.
- A merged car shows price differences between its adverts.
- The market line names the portals without new data, and since when.
- A market history is drawn only with two months and at least one reliable one;
  otherwise one sentence says why there is none.
- A car's price line needs two prices of one portal; otherwise the table is open.
- The price distribution needs 10 cars, has at most 8 rows and collects outliers
  in an open first or last row.
- Where no feature is listed as moving the price, the page says whether the
  groups are too small or the difference is.
- A source is shown as fresh, stale (no success for 24 h), failed (with the time
  of the last good run), empty or never run. Stale data never looks fresh.
- An ended advert says so in the list and on its page. Ended is not "sold".

## Copy

German, specific, short. Plain institutional voice: no "dein", no "ich". No em
dash. No significance tags. A label never repeats its heading.

## Access

WCAG AA in both themes. Visible focus, which stays in place through every action
(see [frontend.md](frontend.md#focus)). Skip link, one `main`, one `h1` per route,
a title per route. Targets at least 24px. DOM order equals visual order. Chart
text never scales below 13px and every chart has its values as text.

## Banned

Cards, gradients, glass, glow, pills, stat tiles, eyebrow labels, uppercase or
letter-spaced labels, arrows in link text, icon tiles, entrance animation, raw
colour, size or spacing values outside `tokens.css`.

## Budgets (12 results)

| Measure | Before | Budget |
|---|---|---|
| First car, y at 1440 / 360 | 343 / 1162px | 280 / 420px |
| Page height at 1440 | 2667px | 1600px |
| Tab presses to the first car, with skip link | 41 | 2 |

`npm run a11y` measures all four, for a visitor and for the owner, on a first
visit and on a return with two kinds of left-out adverts and a change count. The
first car stays at least 8px inside its budget (272 / 412px).
