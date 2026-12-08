# Redesign research: design references

Date: 2026-12-08. Depth: standard. Mode B (survey). This file gives no visual direction.

## 0. Read this first

### What the marks mean

- **VERIFIED**: I fetched the page in this session. I read its text, converted to markdown by a fetch tool that summarizes it. I did **not** see the rendered page.
- **SECONDHAND**: from a search result summary or a third party.
- **TRAINING DATA**: from model knowledge. No source found in this session.
- *Judgement*: my own conclusion.

**Limit.** No entry has a verified claim about typography, colour or visual density. A headless screenshot run was refused by the permission system, and I did not work around it. Before you decide on type or colour, look at the pages yourself or approve a screenshot run.

**Limit.** Several key sites refused the fetch: mobile.de, CLASSIC.COM market pages, camelcamelcamel, Bring a Trailer, AutoUncle, willhaben, Discogs release pages.

### Findings that go against likely assumptions

1. **The market leader gives no price rating for this user's cars.** All 13 Nissan Skyline adverts on AutoScout24 showed "Ohne Preisbewertung" (VERIFIED, [results](https://www.autoscout24.de/lst/nissan/skyline)). AutoScout24 says it gives no label when comparables are too few, data is missing, or the price is far off ([method](https://www.autoscout24.de/promo/preisbewertung/), VERIFIED). A rating badge copied from mainstream portals will fail in the same place.
2. **One median over "Skyline" has little meaning.** The same 13 adverts ran from about EUR 12,900 to EUR 560,000, across several generations and trims. *Judgement:* any "x % versus median" needs to name its comparison set and its size. The current `ResultRow.vue` shows the percentage and a "deutlich über Median" flag without either.
3. **The same car shows different facts on different portals.** AutoScout24 and [Kleinanzeigen](https://www.kleinanzeigen.de/s-autos/nissan-skyline/k0c216) (both VERIFIED) had apparent matches: Neu-Ulm R34 at EUR 45,999 and EUR 44,999; Passau R33 at 72,400 km and 71,800 km. The matches are my inference from place, model, price and mileage. A merged car has to show disagreement, not only one value.

## 1. Respected products in or next to the category

"Respected" is mostly reputation from my training data. The decisions below carry their own marks.

### 1.1 Geizhals (price comparison, DE/AT)
Source: <https://geizhals.at/dell-alienware-aw2725df-a3098429.html> VERIFIED
- Order: title, actions (price history, alert, wishlist, compare), lowest price "ab", then the offer table. Specifications come after the offers.
- One row per merchant: price, merchant, rating, availability and shipping, and the merchant's own product name. The last column lets the user check that the match is correct.
- Staleness is per offer: "Preis vom: date, time", plus "Preis kann jetzt höher sein!".

### 1.2 CLASSIC.COM (collector car market data)
Source: <https://insights.classic.com/glossary-of-terms/> VERIFIED (glossary only; market pages refused)
- A "market" is a defined group, at least make, model and generation (SECONDHAND, search summary).
- The benchmark weighs how many data points exist and how recent they are. The site states that it is not the value of one car.
- Sell-through rate is a market figure: sold divided by offered. Unsold and withdrawn cars are not counted as sales.

### 1.3 CarGurus
Sources: <https://cargurus-uk.helpscoutdocs.com/article/56-what-is-imv> VERIFIED; <https://www.cargurus.com/about/how-cargurus-works> (fetch refused, SECONDHAND)
- Five ordered ratings: Great, Good, Fair, High, Overpriced.
- "No deal rating" is a named state when data is not sufficient (SECONDHAND).
- The rating mixes price with dealer reputation (SECONDHAND). *Judgement:* this hides what the badge measures.

### 1.4 Auto Trader UK
Source: <https://www.autotrader.co.uk/content/advice/how-can-i-be-sure-i-m-paying-the-right-price-for-a-used-car> VERIFIED
- Five colour-coded price labels (Low, Great, Good, Fair, High) against similar cars for sale.
- A "no analysis" state exists (SECONDHAND). One forum report says two like cars got labels that seemed inconsistent ([forum](https://forums.overclockers.co.uk/threads/auto-trader-price-comments-fair-good-great-etc.18987216), SECONDHAND, anecdote).

### 1.5 AutoTempest (US meta-search)
Source: <https://www.autotempest.com/results?make=nissan&model=skyline&zip=90210> VERIFIED
- Separates sources that it shows from sources that it can only link to.
- States per linked source which filters are **unsupported** and what it does instead (for example: model searched as a keyword, a default minimum price applied). This is the closest match to carscope's `unsupported` criteria.
- Sorts by newest or oldest posting and filters by age. Shows no price trend.

### 1.6 Visor (US market view over listings)
Source: <https://visor.vin/> VERIFIED (home page only)
- Frames the product as the whole market, not pages of listings.
- Puts price history, days on market, saved searches and alerts in the core offer. Sold listings are a paid feature.

### 1.7 Hagerty Price Guide
Source: <https://www.hagerty.co.uk/price-guide/> VERIFIED
- Value depends on condition: four named grades with plain definitions, not one number.
- Names the kinds of data behind the values (auctions, dealers, private sales, estimates). The page shows no sample size.

### 1.8 Keepa (Amazon price tracker)
Sources: <https://keepaapi.readthedocs.io/en/latest/product_history.html> VERIFIED (unofficial client docs); <https://sellerassistant.app/blog/keepa-amazon> SECONDHAND
- History is discontinuous and belongs in a step plot, not a smooth line. This fits `price_snapshots`, which store changes.
- Series are switched on and off from the legend (SECONDHAND).
- A missing series means "no data", not "no stock". I could not establish how gaps are drawn.

### 1.9 Google Flights
Sources: <https://support.google.com/travel/answer/7664728?hl=en> VERIFIED; <https://support.google.com/travel/answer/6235879?hl=en> VERIFIED
- Answers in a sentence first: for example "prices are less than usual" or "likely to increase".
- The graph is a second step for flexible users.
- Tracking sends mail on significant change only.

### 1.10 changedetection.io (self-hosted change and price monitor)
Source: <https://github.com/dgtlmoon/changedetection.io> VERIFIED (README only; Apache-2.0 per TRAINING DATA, check before any reuse)
- The user sets the thresholds: upper price, lower price, percent change.
- Out of stock and back in stock are events of their own.

### 1.11 Discogs marketplace (rare items, many sellers)
Source: <https://support.discogs.com/hc/articles/360007425553> SECONDHAND (fetch refused)
- Shows last sold date, then lowest, median and highest from the 30 most recent sales. The window is fixed and stated.
- A release with no sales shows "Never" and empty values.

## 2. Generic or weak in this category

The verdicts are *my judgement* from page text. I found little published design criticism, so do not read this as public reputation. "Failed to make" means a decision that matters for a person who hunts one rare car over weeks.

| # | Product | Decisions not made | Source and mark |
|---|---|---|---|
| 1 | AutoScout24 results | 13 results, all "Ohne Preisbewertung": the same non-answer repeated on each row, with no fallback comparison. No listing age on results. Default sort "Beste Ergebnisse" does not say what best is. One petrol Skyline shows "Elektro/Benzin": portal data is not checked. | [page](https://www.autoscout24.de/lst/nissan/skyline) VERIFIED |
| 2 | Kleinanzeigen Autos | Wanted adverts, buy-up adverts and other models mix with cars for sale. One wanted advert shows 123 EUR and 999,999 km as placeholders. One advert appeared twice on the page. "VB" with no amount sits in the price slot. | [page](https://www.kleinanzeigen.de/s-autos/nissan-skyline/k0c216) VERIFIED |
| 3 | Marktplaats | Paid placement partly sets the order (disclosed). One dealer holds the top three places. No price context. | [page](https://www.marktplaats.nl/l/auto-s/nissan/q/skyline/) VERIFIED |
| 4 | 2dehands | A Navara and a wanted advert count among 8 "Skyline" results. Missing year and mileage show as "not stated" with no filter response. | [page](https://www.2dehands.be/l/auto-s/nissan/q/skyline/) VERIFIED |
| 5 | Otomoto | A price rating appears on one of four cars only. A second money figure (2 000 zł) has no explanation in the page text. | [page](https://www.otomoto.pl/osobowe/nissan/skyline) VERIFIED |
| 6 | The Parking (EU aggregator) | Likely duplicates stay separate (three 1991 GT-R at the same price and mileage). A sponsored item repeats in the same page. "Good deals" carousel with no method. A wanted advert counts as a car. Paid alert tiers and history-check affiliate links on every card. | [page](https://www.theparking.eu/used-cars/nissan-skyline.html) VERIFIED |
| 7 | coches.net | The Skyline URL returned 8,352 Nissan cars of all models, with averages of price, mileage and colour. The search was widened silently and the statistics describe the wrong set. | [page](https://www.coches.net/nissan/skyline/segunda-mano/) VERIFIED |
| 8 | Autohero | Monthly rate is bold on each card and competes with the price. Strike-through "savings" against the seller's own earlier price, not the market. Promotions and a quiz around the results. | [page](https://www.autohero.com/de/search/) VERIFIED |
| 9 | TC-V (JDM export) | FOB price in the list; the real total is behind a link and a port selector. Exclamation-mark seller text fills the description. An affiliate banner repeats between rows. | [page](https://www.tc-v.com/used_car/nissan/skyline/) VERIFIED |
| 10 | The Classic Valuer | Unfilled placeholders ("[enter model]", "[enter number]") are live. Median, low and high show with no sample size. Generated AI summaries sit above the seller description. | [page](https://www.theclassicvaluer.com/vehicle-details/bring-a-trailer-2026-08-16-nissan-skyline-r33-gt-r-5d6674) VERIFIED |
| 11 | mobile.de | A label from "sehr guter Preis" to "hoher Preis" on almost each advert. I found no public method page that matches the detail of AutoScout24's. | [trade article](https://www.autohaus.de/nachrichten/autohandel/ki-mal-daumen-3712100) VERIFIED (intro only, rest paywalled). The method gap is SECONDHAND. |

12gebrauchtwagen.de now redirects to AutoScout24 (VERIFIED). It is no longer a separate reference.

## 3. References from outside the category

### 3.1 McMaster-Carr (industrial catalogue). Unconventional.
Sources: <https://www.mcmaster.com/llms.txt> VERIFIED; <https://unmatchedstyle.com/?p=62373> VERIFIED (third-party commentary)
- Narrowing by attributes is the navigation.
- A part number opens an order box in the list; the user does not leave the list.
- Items that the account bought before are marked by one reserved text colour. The user's own history is a signal inside the catalogue.
- No carousels or promotional pop-ups. Each product page works the same way.

### 3.2 Bloomberg Terminal. Bold.
Source: <https://www.bloomberg.com/company/stories/how-bloomberg-terminal-ux-designers-conceal-complexity> SECONDHAND (fetch refused)
- Hides complexity as data grows.
- Treats habit as an asset: small moves of a control or a font disrupt expert work.
- Keeps amber on black as a deliberate identity.

### 3.3 Realtime Trains (UK rail running data). Unconventional.
Sources: <https://realtimetrains.co.uk/about/faq>, <https://realtimetrains.co.uk/about/limitations> SECONDHAND
- Separates observed from predicted: actual times are bold.
- "No report" replaces a forecast when a location sends no data. The system does not invent a value.
- Calculated times and weak manual reports are explained to the user.

### 3.4 Tufte, sparklines
Source: <https://www.edwardtufte.com/notebook/sparkline-theory-and-practice-edward-tufte/> VERIFIED
- A word-size chart beside the number it belongs to.
- A grey band for the normal range; marks for first, last, high and low.
- Scale choice changes the claim: per-row scaling invites false comparison between rows.

### 3.5 GOV.UK Design System, tables
Source: <https://design-system.service.gov.uk/components/table/> VERIFIED
- Numbers that are compared align right.
- Each table has a caption that works as its heading.

### 3.6 Teenage Engineering product index. Bold.
Source: <https://teenage.engineering/products> VERIFIED (text only)
- Model codes are the names.
- The index is a grid of image and name. The page text had no prices or stock labels.
- Weak evidence: its main character is visual, and I did not see it.

### Support source for dense tables
<https://www.nngroup.com/articles/data-tables/> VERIFIED: readable identifier in the first column, columns by importance, compared values close together, frozen headers, visible filter state, let users hide records.

## 4. Tell inventory

### 4.1 Category tells (observed in section 2)

| Tell | Evidence |
|---|---|
| A price badge without the comparison set, sample size or date | Rows 5, 6, 10, 11 |
| The same "not rated" label on each row instead of one statement for the page | Row 1 |
| Statistics over a set that is not the user's search | Row 7 |
| Template blanks or placeholder values shown as data | Rows 2, 10 |
| A "deals" strip that repeats the results and has no method | Row 6 |
| Financing rate or seller discount that competes with the price | Row 8 |
| Promotions, affiliate links and quizzes between results | Rows 6, 8, 9 |
| "Similar vehicles" that do not match the search, after a short result list | Row 1 |
| Generated summary text above the primary facts | Row 10 |

### 4.2 Generated-UI tells (from design blogs: weak evidence, no study)
Sources: <https://www.925studios.co/blog/ai-slop-design-tells>, <https://world.hey.com/kostac/spot-the-slop-a-ui-designer-s-guide-to-fixing-ai-defaults-4c448c9c>, <https://uxdesign.cc/ai-design-isnt-ugly-it-s-fluent-and-that-s-the-problem-131b2f4eb78c> (all SECONDHAND, from one search summary; I did not map each tell to one page)
- Purple or indigo to blue gradients.
- Inter or another default face with no reason.
- Rows of equal rounded cards with small icons; one corner radius everywhere.
- Emoji used as icons.
- A thick colour border on one side of a rounded card.
- Glass panels; charts with numbers that mean nothing; invented metrics.
- Small capital labels above each heading.

### 4.3 Where the current code is close to a tell (my reading of the source, not of the screen)
- `MarketPane.vue`: a row of four large headline figures with equal weight. "Steht im Schnitt" and "Gegenüber Vorjahr" can show only a dash.
- `ResultRow.vue`: rounded pill flags that repeat what the price column already says ("unter Median" beside "x % zum Median").
- `tokens.css`: system font stack. No listed tell for colour: the palette is not the purple default.

Already against the tells, and worth keeping as behaviour: "beobachtet" versus "online" in `ResultRow.vue`, the minimum-sample texts and the cold-start runway in `MarketPane.vue`.

## 5. Absent in what I read

- No product read here showed a merged car with the price per portal side by side. Geizhals does it for new goods. *Likely reason (judgement):* portals have no interest, and aggregators do not trust their matching.
- No car product read here marked what changed since the user's last visit. This matters for a hunt over weeks. The sample is small, so treat this as a lead, not a fact.

## 6. Open and unverified

- Type, colour and density of each reference: needs a browser view by a person or an approved screenshot run.
- Whether users read "x % zum Median" correctly on a mixed-trim search: show real Skyline results to the user and ask which cars are cheap.
- How Keepa and camelcamelcamel draw gaps: open one product chart with a known out-of-stock period.
- CLASSIC.COM and mobile.de result layouts: view them by hand.

## 7. Visual check (2026-12-08, approved screenshot run)

One load per page at 1440px, no clicks. This replaces "unverified" for these pages only.

| Page | Seen | Decision for carscope |
|---|---|---|
| AutoTempest results | Three columns, real photos at about a quarter of the row, price in a small chip among other chips, one blue for everything | Price must not be one chip among several |
| AutoScout24 results | Mostly behind a consent dialog. Filter column left, one teal action colour | Nothing about rows |
| GOV.UK tables | Large heading, one ruled table, numbers right aligned, much space | Rules and alignment group enough without boxes |
| Visor home | Photo hero, then market cards with "New" tags and green deltas | Marks for what is new are readable at small size |
| McMaster-Carr | Login wall. Dense header, one green, square controls | Nothing about the catalogue |
| Geizhals product | Bot check. Not bypassed | Nothing |
