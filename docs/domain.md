# Domain rules

What counts as the same car, what a search word means, and what the statistics do
and do not claim.

## Searching

A search by the owner reaches the portals, not only the database. Submitting
returns local results at once and starts a **background collection job** for the
same criteria. A visitor's search reads the stored cars only.
Progress is pushed over SSE (`GET /api/events`) **per offer**, not per source, so
cars appear as they are parsed rather than when a portal finishes. The client
re-queries on a fixed cadence rather than once per event, which would be a request
per car. A proxy that buffers event streams falls back to polling automatically.

Portals search by make and model, not by free text: mobile.de wants numeric make
**and model** ids, and AutoScout24 puts both in the URL path. Free text is
therefore split before it is sent.

The vocabulary is mobile.de's own make list, 182 manufacturers extracted from
its search form, so this is not a hand-maintained list of a few brands. Makes of
several words are matched whole and longest-first, because `Rover` is a make in
its own right and `Land Rover Discovery` must not resolve to it. Common short
names map to what the portals call them (`VW` → Volkswagen, `mercedes` →
Mercedes-Benz, `alfa` → Alfa Romeo), and the canonical name is what goes into a
URL path.

Model names are translated to ids per portal by reading the model selector once
per make and caching it for a month; a model that cannot be resolved falls back
to searching the make and filtering afterwards. A query with no recognisable make
is **skipped with a reason** rather than sent as a bare `/lst`, which would
return the entire site.

Whatever a portal cannot express is verified against the results afterwards, so a
source can never widen a search by ignoring part of it.

Each source has its own deadline on top of the run's, so one portal that never
answers cannot consume the whole budget.

Collection never happens inside a request. Three portals behind a politeness
throttle, with blocked ones burning their full timeout, runs into minutes, long
enough that a synchronous request simply never returns. `POST /api/collect`
answers `202` with the job; `GET /api/collect` reports progress and the
per-source outcome. `COLLECT_DEADLINE_MS` stops a run that overruns and marks the
results partial rather than hanging.

That is safe to do on every submit because each adapter declares its own
`minIntervalMs` and the run is keyed by a hash of the criteria, so repeating a
A run that stopped at its page limit, or was cut off by its deadline, does not
start that window: it saw part of what the portal offered, and treating it as a
read left a source unasked for six hours while every search answered from half a
portal. Such a run is retried after five minutes, doubling per consecutive
failure up to the normal interval, so a portal that keeps refusing is not asked
by every search.

Repeating a search inside the `minIntervalMs` window collects nothing. Nothing
has to be saved first: saving a search only adds it to the rail and to the
scheduler.

Makes and models are settled on the way in: a portal shouting "NISSAN SKYLINE"
is stored as "Nissan Skyline", so one car does not read as two. Only a word that
is entirely upper case is touched, and only when it is longer than three letters,
so BMW, VW and GMC keep their capitals; anything carrying a digit is left exactly
as found, because R34, RB25DET and 320d mean what they say.

A listing records the source it was fetched from. AutoUncle is an aggregator, so
its listings read "AutoUncle", not the portal the advert is on.

When the same car appears on a second portal, each empty column is filled from
whichever advert knows it, and the fuller gallery wins. A source never overwrites
what another already established, so two disagreeing sources cannot make a row
flip between runs. The only exception is `first_registration`, where "1998-08"
replaces "1998" because it is the same fact stated more precisely. Prices are
never merged; they belong to a listing and live per source in `price_snapshots`.

The price of a car is the lowest latest price among the portals that still have a
live advert for it. For an ended car it is the lowest latest price of all its
sources. The first price shown is the first one of the same portal, and price
changes are counted per portal, so two portals that ask different amounts are not
a change. A placeholder (under 100 EUR) counts only when the car has nothing
else. The list, the public feed, the detail page, the price filter and the holds
use one definition (`carPrice` in `apps/api/src/repositories/filter.ts`).

A saved search marks what changed since the last visit: "Neu" for a car first seen
after it, otherwise "Preis geändert" when the shown price moved after it.
`lastPriceChange` in `packages/core/src/stats.ts` replays the history with the
rule above. A portal that repeats its price, or changes a price that is not shown,
sets no mark, and neither does a moving exchange rate. A cheaper advert that
joins or ends does. The browser keeps the visit time per saved search; a return
within six hours is the same visit. A one-off search has no marks.

Prices are stored per portal, not per advert. Two live adverts of one car on one
portal share one series, and the one read last gives that portal's price.
Duplicate matching does not use this rule: it compares with the price stored
last.

Location can be narrowed two ways, and they combine:

Collecting is deliberately broader than searching. An adapter that cannot express
the free text says so in `unsupported`, and the collector then verifies only the
make and model, because requiring every word would discard a "Nissan Skyline
Nismo" for a search that said "Nissan Skyline R34". The SQL query behind the
result list does require every word. A search for "Nissan Skyline R34" therefore
stores every Skyline the portal returned and lists the ones whose make, model,
variant or advert title carry all three words.

Both the collector's check and the SQL query tolerate one typo (a letter
missing, wrong or extra) in a word of five or more letters, such as a seller's
"Skylin". A word that carries a digit is a code and is always exact: 330xi and
330ci are one letter apart and different cars. The SQL side builds the spellings as `LIKE` patterns in
`likePatterns` (`repositories/filter.ts`), so a car the collector stored is also
listed. Shorter words stay exact: R32, R33 and R34 are different cars.

A car's own model field has the last word. A Stagea advertised as "Skyline
RB26" mentions the searched word in its title but is not a Skyline, so when the
search names a model, the collector and the SQL query both require the car's
model to be one of the searched words or an alias of one (`MODEL_ALIASES` in
`packages/core/src/criteria.ts`: R32, R33 and R34 are Skylines). A portal with
no model field is judged by the word after the make in the title. The SQL rule
reads the model from the same make and model split the collector uses, because
the web client sends make, model and text as one string.

Makes and models are compared by name, however a portal writes them. "VW" finds a
Volkswagen (`makeSpellings`). A model that carries a digit is found however it
is spaced: "S 2000", "MX 5" and "330 i" are S2000, MX-5 and 330i, and "Golf8" is
a Golf. A portal that files a 330i under "330" or a Golf Plus under "Golf Plus"
agrees with the search, because one name opens the other. A coupé or convertible
with a C in its code (330Ci) is that model; all-wheel drive (330xi) is another
one. Letters alone are never joined, or "GTI" would be found in "GT Individual".

On a portal without a model field the model need not follow the make directly:
"BMW E46 330i" and "BMW Touring 330i" are 330i. An advert that opens with
another model name and mentions the searched one later is that other model, and
"(no MX-5)" or "kein GTI" in front of the name says what the car is not
(`anotherModelLeads`, `offersName`). Kleinanzeigen prints no make on a card, so
the make comes from the portal's own make filter, and the model from its model
filter only when the title offers that model.

Some search words name a build period rather than a word an advert must carry.
"R34" is one, and so are E46, W124, Mk4, 993, B7 and every other generation or
chassis code, in every market. No list of them could be kept complete, so they
are recognised from the collected data: if the adverts carrying a word occupy
less than half the years the rest of the search spans, and at least four do, the
word is read as that period. A car built in it then counts even when its seller
never wrote the code, which is how a genuine R34 headlined "GT-R V-Spec" used to
be missing from every search for one.

A word spread across the generations stays a word. "GTR" covered twelve of
twenty-one collected Skyline years, so it is matched literally rather than
pulling in every Skyline of the era.

The years a word stands for are the narrowest band that holds nine in ten of the
adverts carrying it, so one advert with a stray year does not stretch the band.
The band is widened by a year at its end, since registration trails production,
and not at its start. A car that names another code of the same shape (an R33 in
a search for the R34) is left out, whatever its year.

Generations overlap: the last 993 and the first 996 were both registered in
1998. A year at either end of the band, and the year added after it, is left out
when it mostly holds another generation: at least four of its cars do not carry
the word, and the word is less than half as common there as in the band as a
whole. A car that carries the word is listed whatever its year.

This only ever widens: a car the literal match returns is always returned, so a
wrong guess costs a few rows to skim rather than a car the search will never
reveal. The report says which words were read this way and over which years, and
`excludedByText` says how many stored cars the wording still leaves out.

- **Country.** Nothing selected means every country a source covers.
- **Radius.** A postal code plus a distance.

Country is a search criterion, never a source setting. Choosing NL asks
AutoScout24 about `autoscout24.nl`; it does not turn a different source on.

A vehicle is filed under the country it **stands in**, not the portal that
advertised it. A car in Linz listed on mobile.de is AT, which is the only way a
country filter can mean anything.

## How deduplication works

The same car cross-posted to three portals must become one vehicle, or the price
history is meaningless.

1. **Exact source identity.** A `(source_id, source_listing_id)` already seen is
   the same car by definition. Fuzzy matching never runs for it.
2. **Candidate narrowing.** A coarse `identityKey` of make, model, first
   registration, a 2.000 km mileage bucket and market, plus a shared image hash,
   and any vehicle of the same make with a mileage within 250 km, the same city,
   the same postal code or the same price. Without that second
   lookup, two portals that name the model differently are never even compared.
3. **Certainty.** Same make, same mileage to the kilometre and the same price to
   the euro is one car listed twice. The **model is deliberately not part of this
   test**: one portal calls a car a Skyline and another an R34, and that
   disagreement says nothing about whether it is the same car. Registration is
   compared by common prefix, because one portal may know only the year where
   another knows the month.
4. **Attributes.** Portals round: one prints 89,750 km and a registration of
   June, the other 89,745 km and July, at the same price. `isAttributeMatch`
   merges when make and gearbox are equal, power is within 1 kW, mileage within
   250 km, price within 1 %, and registration within 2 months (a bare year fits
   any month in it). Every value must be known on both sides: a missing gearbox
   is not agreement. The tolerances are constants in `packages/core/src/identity.ts`.
   The 1 % price limit is what keeps an R34 at €44,900 apart from one at
   €44,444 when their other figures are close.
5. **Re-posted adverts.** A seller re-posts when an advert runs out and edits it:
   a cheaper price, a corrected odometer. `isSamePlaceMatch` merges two adverts
   of one make in the same known town (neither from a dealer) when mileage is
   within 5 %, registration within 12 months, known power and gearbox agree and
   the titles share half their words. The price is not compared. A title that
   is only make, model, year and power (an aggregator card) cannot be compared,
   so the price has to be within 15 % instead.
6. **Sparse cards.** A card with at most one of mileage, registration, power and
   gearbox matches by `isSparseMatch`: same make, same town, exactly the same
   price, and nothing it does state contradicts the other advert.
7. **Scoring.** `matchScore` weights a shared image-set hash most heavily, then
   the identity key, title overlap, seller, price, mileage and power. Merge at
   0.72.

The threshold is deliberately conservative. Duplicates are visible and annoying;
a false merge silently corrupts a price series.

A card with no place, no mileage and no registration (every AutoUncle card) can
only be told by its price and its words. `isDescribedMatch` joins two such cards
when the price is exactly equal and the specific words of their titles and
subtitles agree to 0.8 (words that are not make, model, year, power or filler,
at least two on each side). A dealer's cards need four shared specific words,
because a dealer can hold two cars of one model at one price.

The image hash is evidence only when it tells pictures apart. AutoUncle serves
its pictures through a resize URL that holds the file name in a `url=` parameter;
the hash used to cut that parameter off, so all cards of the portal shared one
hash, and any two with the same price and a similar title scored 0.72 and merged.
That is how the Nismo card joined the Rodenbach car, and how a Potsdam and a
Lennestadt car came to share one vehicle at 49999 EUR. The hash now reads the
file name, and the cleanup forgets a hash that five or more cars share.

Unknown is never evidence. Two cards that state neither a registration nor a
mileage share the key `nissan|skyline|x|x|DE` whatever they are, so the key only
counts when something in it is known on both sides. A Nismo card once joined the
Rodenbach card that way. When several stored cars fit, `matchRank` picks the one
with the strongest rule and then the highest score, not the first the database
returns. Places compare by postal code when both sides have one (a district and
its city share a code, two towns of one name do not) and by city otherwise.

When two cars merge, each fact comes from the fresher one (for sale before
ended, then the later sighting), because after a re-post the old advert's
odometer and registration are the stale ones. Two prices seen at the same
instant from the same source both stay: the clashing one moves a millisecond.

Every advert keeps what it states itself (`listing_facts`: mileage, registration,
power, gearbox, seller, place and its latest price). A car is a group of adverts,
and the group is formed from those rows at the end of every collection job
(`VehicleRepository.regroup`). Three things follow:

- The result does not depend on which portal answered first or where on a page an
  advert stood. Before, an advert was matched against what a car had gathered
  from its earlier adverts, and replaying the same pages in another order grouped
  them differently in 5 of 26 trials.
- A duplicate whose gearbox only arrived with the detail page still becomes one
  car, because the detail page is written to the advert it belongs to.
- A merge that a rule no longer supports comes apart. The adverts leave for their
  own group's car, or for a new one, and each car is described by its own adverts
  again.

An advert is still matched when it arrives, so a running job shows cars joined
at once; the pass at the end decides. A group keeps the vehicle with the lowest
rowid, since the webhook watermark and the public cursor ride on it. Hidden cars
and buyers' adverts take no part. An advert stored before `listing_facts`
existed carries its car's figures and stays with that car until it is seen again.
Photos of an advert that was still being fetched while its vehicle was merged can
fail to save; the next run repeats them.

Two rules protect a dealer's stock. Cars with under 1,000 km on the odometer are
told apart by nothing but the place and the price, so the certain rule needs the
same place for them, the attribute rule needs the same price and mileage to the
unit, and the same-place rule needs the same wording and, for a car registered
within a year, the same price. The attribute rule never joins two adverts that
state different places, and never counts a price that neither states. An old car
whose advert says 350 km has a mistyped odometer and is treated as a used car.

## What a portal is asked

The portal is asked for make, model, registration years and the other things
that never change on a car (`portalCriteria` in `packages/core/src/criteria.ts`).
Price, mileage and power are not sent to any portal; they are applied when the
list is built. Sending them has three costs, all seen on prod:

- A car repriced above the limit leaves the results, and the run read that as
  "removed". A live Kleinanzeigen car (49000 EUR) was stored as ended at 40000.
- A power range drops every car whose seller left power out. Cards show no
  power, so the portal filter was the only check, and it cut 6 candidates to 2.
- Cards without a power cannot be checked afterwards either.

A run marks cars as removed only after it read every page of a country (see
Delisting for searches that take several runs). A page that adds no
unseen advert ends the read (the portal shows its last page again for any page
past the end), and Kleinanzeigen states its own range ("26 - 40 von 40"). Its
query asks for offers only (`anzeige:angebote`); without that the results hold
the buyers' adverts, which is where the wanted ads on prod came from. A card
that shows no amount ("VB") is stored with price 0 and held until one appears.

## Held listings

Some adverts are not cars for sale. They are stored, because the next run has
to recognise them, but they are held: left out of lists, statistics, the feed and
webhooks. `holdReason` in `packages/core/src/hold.ts` decides, and it decides
again after every price and every detail page, so a hold lifts itself.

- **wanted:** a buyer's advert. A title or URL slug that starts with "Suche",
  "Gesuch" or "Ankauf", or a description that says "suche" within 40 characters
  of the car's name. "Suche neuen Besitzer" and "suche keinen Tausch" are
  sellers. A wanted ad never takes part in duplicate matching. Its km and
  registration are the buyer's limits, not a car's.
- **placeholder_price:** under 100 EUR (Kleinanzeigen shows "VB" as 1 EUR, and a
  card that states no amount at all is stored as 0), or a
  description that calls the price a placeholder. Digit patterns such as 44444
  decide nothing: that is a price some sellers choose on purpose. The car is
  listed as soon as it reports a real price.

A person can overrule either with "Freigeben" on the held list. The car then
stays listed whatever the rules say. A car released later is not announced to
webhooks (see the cursor note in `http-api.md`).

## Delisting

A vehicle is retired when none of its listings are live any more. Two details
keep that from retiring cars that are simply mid-collection:

- The listing row is written **immediately** after the vehicle is resolved,
  before the detail page and the photos. Those take seconds, and for that whole
  window the vehicle would otherwise look like one with no listings at all.
- The sweep only considers vehicles **not seen during the current run**. Sources
  collect concurrently, so an unscoped sweep lets one source retire a car another
  source is still writing.

A run can only end adverts that its own search has seen before.
`listing_searches` records each such pair. After a complete run of one search on
one source:

1. Each advert the search recorded and did not see now is marked as missed. A
   later sighting clears the mark.
2. A missed advert ends when no saved search has an unmissed pair for it. So a
   car that two saved searches saw ends only after both missed it, and does not
   switch between ended and live from run to run.

Each country is ended on its own. AutoScout24 is asked about eight countries
and AutoUncle about ten; a country that fails or times out says nothing about
the adverts of a country that was read to the end. A country the portal has no
page for (a 404 on the first page) is not a failed read.

A search with more pages than one run may read (`COLLECT_MAX_PAGES`, 15) is read
over several runs. Each run starts on the last page the run before read, so the
request rate stays the same and nothing slips past between runs. Such a run
counts as finished, and its note says which pages it read. Adverts end when the
portal's last page is reached. For a sweep that took several runs, an advert
ends only when the sweep before it did not see it either, because an advert can
move between pages while a sweep is under way. A Golf GTI search on AutoScout24
Germany has about 150 pages, so one sweep takes about ten runs.

A one-off search (a manual "Suchen", id `adhoc-...`) never holds an advert live,
because it may never run again. It can end an advert it saw before, if no saved
search holds that advert.

A run ends nothing when it was incomplete, skipped, covered no market or saw no
advert. Changing the criteria of a saved search, or deleting it, removes its
pairs.

An advert with no pair of a saved search is tracked by no search: only one-off
searches saw it, it was stored before `listing_searches` existed, or a criteria
change or a deletion removed its pairs.
Such an advert ends during any complete, non-empty run of its source when it was
last seen more than 14 days ago (`UNTRACKED_ADVERT_ENDS_AFTER_MS`). The run need
not be able to find it, so a search that runs later may see it again, and the
sighting revives it. An advert with a saved search's pair never ends by age.

Limits:

- A search whose last car is sold gets an empty result, so that car stays live.
  Its pair stays unmissed and also holds the advert against other searches.
- A saved search that never completes a run (page limit, blocked source) keeps
  holding the adverts it saw once.
- An advert that only one-off searches saw can end although it is still online:
  a repeat of one of them no longer finds it, or no run saw it for 14 days. The
  next sighting revives it.
- Age is applied only by a run of the same source. A source that no search
  collects any more keeps its adverts live.

Retiring a car removes it from active results and keeps every price ever observed
for it, which is the part the market view is built on.

## Days on market

How long an advert has been up is a property of the advert, not of when we
started watching. `first_listed_at` holds the portal's own figure where it
publishes one (AutoUncle states `laytime` outright, Kleinanzeigen dates its
listings "Gestern, 15:40"), and a later run fills it in if a source that knows
it turns up after one that did not.

Where no source says, the figure is how long **we** have been watching, and the
UI says so: *seit 12 Tagen beobachtet* rather than *seit 12 Tagen online*, and
*neu erfasst* rather than *0 Tage online*, which is a claim about the advert that
a first sighting cannot support.

## Units

Engine power is stored in **watts**, not kilowatts. A 206 PS advert stored as
152 kW reads back as 207 PS, and a tool for judging cars should never round the
number on the windscreen. Watts round-trip both units exactly; the UI shows PS.

## What the statistics will and will not claim

- **History cannot be backfilled.** Nothing public exposes historical asking
  prices. The database starts empty and accumulates from the first run.
- **A car counts once per month.** The monthly history takes, for each car and
  each month it was for sale, the price in effect at the month end or the end of
  the sale: the lowest among the portals listing it then. It used to count every sighting, so a car
  listed for 60 days weighed as much as thirty cars listed for two, and the
  median followed the car that stayed longest. The sample size and the
  confidence rating count cars too.
- **A month shows the price at that time.** The list gives an ended car the
  lowest latest price of all its sources, including one whose advert had ended
  before the others. So the months of an ended car can differ from its list price.
- **Thin months are marked.** Below five vehicles a month is flagged unreliable
  and drawn faded. A rising line built on three cars is not a trend.
- **Price factors are gated twice.** A factor is hidden unless both groups have
  at least 15 vehicles *and* the median gap exceeds 35 % of the pooled
  interquartile range. A large sample makes a small difference reportable, not
  meaningful. These are unadjusted group differences, not a hedonic model.
- **Currency is fixed at observation time.** Snapshots store the original amount,
  the rate used, and the base-currency amount, so later FX moves never rewrite
  history.


## Cars left out for an unstated value

A search that sets a range for power, registration or mileage cannot place a car
that does not state that value, so the list leaves it out. The market report
counts them (`unknownCount`) and the workspace says so under the list. Most
become known when the detail page is read.