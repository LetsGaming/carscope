# Redesign directions

Superseded on 2026-12-24: the direction chosen from this document is no longer in use.
The current direction and its rules are in [design.md](design.md).

Three candidates. One becomes binding and goes into the design document.

Fact that bears on all three: the real Skyline search held 4 live cars and 12 in
total on 2026-11-24. A layout must work with 4 cars, not only with 400.

Rules for every direction, from the audit and research: each price comparison
names its set and size; a merged car shows where its adverts disagree; missing and
thin data have their own look.

Contrast is computed against the page background: text, muted text, signal,
control border. The floor is 4.5 for text and 3 for borders.

## A. Ledger

**Idea.** Every car is one line on a shared price scale, for a buyer who compares.

- **Axes.** A price strip in each row (market range, median, this car, its earlier
  prices) on one common scale. A strict column grid with tabular figures.
- **Quiet.** Colour, photos (small), motion.
- **Anchors.** Geizhals offer table, GOV.UK tables, Tufte sparklines, McMaster-Carr.
- **Rejects.** Cards, pills, a hero figure row, verdict badges, a second market tab.
- **Tokens.** Restrained: cool neutral plus one blue for signal. IBM Plex Sans and
  Plex Sans Condensed, self-hosted. Flat, 2px radius.

| | bg | text | muted | signal | border |
|---|---|---|---|---|---|
| Light | #fbfcfd | 17.56 | 7.30 | 7.46 | 4.44 |
| Dark | #0f141a | 15.70 | 8.29 | 8.65 | 4.39 |

- **Cost.** Medium. The strip is one SVG component. Font files, no npm package.
- **Risk.** With 4 cars it can look empty and plain. It is the smallest departure.

## B. Logbook

**Idea.** The page tells what happened to your hunt since you last looked, for a
buyer who watches one rare car for weeks.

- **Axes.** Time order (new, price down, gone, seen on a second portal). The market
  stated in sentences. A serif face for those sentences.
- **Quiet.** Charts, filters (folded to one line of text), colour.
- **Anchors.** Google Flights answer-first, changedetection.io events, Realtime
  Trains observed versus unknown.
- **Rejects.** The result list as the front page, dashboards, stat figures, tabs.
- **Tokens.** Committed warm paper with one red-orange signal for news. Source
  Serif 4 and Source Sans 3. Rules instead of boxes.

| | bg | text | muted | signal | border |
|---|---|---|---|---|---|
| Light | #f6f1e7 | 14.82 | 6.79 | 5.93 | 3.83 |
| Dark | #1a1712 | 14.66 | 7.80 | 7.69 | 4.35 |

- **Cost.** High. Needs an event query in the API, a stored "last visit" and new
  German sentence templates with all their empty and stale cases.
- **Risk.** On a quiet week the front page has nothing to say. The offer list is
  one step away. Cream with a serif is close to a current generated look.

## C. Pit wall

**Idea.** The market is one picture and each car is a point in it, for a buyer who
hunts the outlier.

- **Axes.** A price against mileage plot as the main navigation. A drenched dark
  green with signal yellow. Condensed type.
- **Quiet.** Lists, text, motion.
- **Anchors.** Bloomberg Terminal, rail running boards, Teenage Engineering.
- **Rejects.** The list as primary view, light as the default theme, soft greys.
- **Tokens.** Drenched. Barlow and Barlow Condensed. Square, no radius. One theme.

| | bg | text | muted | signal | border |
|---|---|---|---|---|---|
| Only | #0b2f26 | 13.29 | 7.95 | 10.04 | 3.94 |

- **Cost.** High. A plot with keyboard access, labels, a table fallback and a
  separate phone layout. Dropping the light theme removes something you have now.
- **Risk.** Weak with 4 points, weak at 360px, and cars with unstated mileage have
  no place on the plot.

## Recommendation

A, plus one thing from B: a "new" and "price changed" mark on rows since the last
visit. A answers "is this one cheap" with the smallest build and holds with 4 cars.
B is the better product idea if you mostly wait for something to appear, but it
costs backend work that is outside a visual, layout and text scope.
