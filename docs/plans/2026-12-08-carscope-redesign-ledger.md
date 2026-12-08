# Plan: redesign carscope as Ledger with change marks

Design: [../design.md](../design.md). Findings: [../redesign-audit.md](../redesign-audit.md)
(codes below). Status: approved 2026-12-08.

One commit per step on main. The app works after each step. Gates after each step:
`tsc`, `vue-tsc`, `npm test`, web build. Subagents (Sonnet) do not commit.

Deviation from the brief: the lints are step 1, not a phase before the plan,
because their rules depend on the chosen direction.

## Decisions at approval

- Days on market: a survival (Kaplan-Meier) estimate over ended and listed
  adverts, "half of these adverts end within N days"; says so when fewer than half
  have ended. Shown next to each car's own age.
- Comparison set: live cars of the search; under 5, all cars of the last 12 months,
  named on screen; under 5 there too, no percentage. (Step 2 data, step 5 display.)

## Deviations

- Work happens on branch `redesign` in `.claude/worktrees/redesign`, not on main:
  another session edits the same checkout.

## Steps

### 1. Checks first
Files: `tests/web/design.test.ts`, `scripts/a11y.mjs`, `scripts/states.mjs`, `package.json`.
- Token and design lint as a test (runs in CI). Existing violations are held by a
  per-file ratchet that may only go down.
- `npm run a11y`: every route, 360/544/1024/1440, both themes; contrast, targets,
  overflow, headings, skip link, first focus, chart text size; exit 1 on failure.
- `states.mjs` builds throwaway databases: 0, 4 and 200 cars, long names, merged
  car with differing prices, ended, held, source stale/failed/never run.
- Done when: each lint rule fails on a bad fixture; a11y reports the audit baseline.

### 2. True statements
Files: `packages/core/src/stats.ts`, `apps/api` market, searches and schemas, `MarketPane.vue`,
`PriceChart.vue`, `WorkspaceView.vue`, `SearchRail.vue`, tests.
- F1 counts per saved search from the API. F2/F3 days on market as decided at
  approval. F4 remove the "Ziel" line. F5 empty-state text. C5 dead code.
- Done when: a test covers each changed number and fails on the old behaviour.

### 3. Tokens and type
Files: `tokens.css`, `apps/web/public/fonts/`, `index.html`, all component styles.
- New tokens, both themes, `--under` and `--over` measured to 4.5:1. Plex files
  with their licence. A1, A2, C1.
- Done when: no contrast failure; raw-value ratchet is zero.

### 4. Shell and workspace order
Files: `App.vue`, `router.ts`, `WorkspaceView.vue`, `FilterBar.vue`, `SearchRail.vue`,
`SourcePanel.vue`, `HeldList.vue`, `ApiKeyField.vue`, `lib/`.
- L1 criteria summary line. L2 market line, trend behind a disclosure, no tabs.
  S3 left-out counts above the list. A4 to A7, C2, C3, C4. S1 delete with undo.
  S2 source states.
- Done when: budgets for first car and tab presses hold; all source states viewed.

### 5. The row and the price strip
Files: `ResultRow.vue`, new `PriceStrip.vue`, `lib/priceScale.ts`, tests.
- L3, L4, L5. One scale per list. Out-of-range, no median and ended states.
- Done when: page height budget holds; scale logic is unit tested; 0, 4, 200 cars viewed.

### 6. Change marks
Files: result query and DTO in `apps/api`, `lib/useLastVisit.ts`, `ResultRow.vue`, tests.
- "Neu" and "Preis geändert" against the previous visit, per saved search, kept in
  the browser. A reload within 6 hours does not clear the marks.
- Done when: unit tests for the visit rule; no marks on a first visit.

### 7. Car page and charts
Files: `VehicleView.vue`, `PriceHistory.vue`, `PriceChart.vue`, `PhotoGallery.vue`,
vehicle detail API and DTO, tests.
- L6, L7 (price per advert), S4, S5, A3, A8.
- Done when: chart text is 13px or more at 360; values readable by keyboard.

### 8. Verify, critique, docs
- Full a11y run, screenshots of all states, widths and themes. Two isolated
  critiques (judgement, measurement) compared with the audit.
- Update `docs/frontend.md`, `docs/testing.md`, `docs/domain.md`, `CHANGELOG.md`.
- **Stop for your direction on the critique.**

## Not included

No analytics, no new npm dependency, no deploy. The deploy to the Docker host
needs your go.
