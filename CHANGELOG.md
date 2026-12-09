# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

**Back up the database before you upgrade.** The upgrade changes the schema, and
the first collection runs can end adverts that older versions kept live.

### Added

- Owner login with `OWNER_PASSWORD` (12 to 200 characters; put it in single quotes in `.env` if it contains `#`). The session lasts 30 days.
- Review queue: visitors can propose a search; the owner accepts or rejects it.
- A file named `carscope.offline` next to the database stops the server from contacting any portal.
- A saved search marks cars as "Neu" or "Preis geändert" since your last visit, counts them above the list and can sort them first.
- The address keeps sort, filters, page and saved search, so a reload and the way back from a car page show the same list at the same place.
- The car page compares with a saved search that holds the car, also when it was not opened from one.
- The market line warns when a portal has no new data. Visitors read one sentence on what the site does.

### Changed

- **Breaking:** the price of a car is now the lowest latest price among the portals that still list it, not the price read last. This changes `priceEur` and price filtering in the public vehicle list, the feed, the market figures and webhooks. Price changes are counted per portal.
- **Breaking:** without `OWNER_PASSWORD` the web app is view-only. Set it to change or collect anything in the browser.
- A run ends only adverts that its own search saw before, not every advert of the source. An advert that no saved search tracks (also one seen only by "Suchen") ends when a complete run of its source does not see it and it was last seen more than 14 days ago. A later sighting revives it.
- A car listed on several portals keeps its photos: the longer gallery stays, also through merges.
- The web app is redesigned: each car sits on one price scale, the source state is shown as it is, and the car page leads with price, market position and adverts. Error messages are in German.
- The keyboard focus stays in place after every action. Back from a car page it is on that car.
- A removed car can be brought back from a line where it was.
- Charts appear only where the data supports them; otherwise the page says what is missing.
- On a phone, a row of the list is shorter and the controls take less height.
- **Breaking:** `TRUST_PROXY` no longer accepts a hop count. A bare number such as `1` now stops the server at startup. Set it to the address or CIDR range of your reverse proxy (for example `127.0.0.1` or `172.18.0.0/16`), or to `false`.
- **Breaking:** every change and every collection needs the owner (a session or an API key). `API_KEYS_REQUIRED` is removed. Visitors can still view, but see no source error texts, postal code, radius, removed cars or held cars, and are limited to 120 requests per minute.
- Changing routes are now limited by `RATE_LIMIT_WRITE_MAX`.
- Rate limits count IPv6 addresses per /64.
- The web app has a login in place of the API key field.
- A search holds at most 8 words across make, model and text. A longer one is refused with status 400.
- The Docker image installs from the committed `package-lock.json` with `npm ci`.

### Security

- `/media` served the whole data directory, including the database and the browser cookies. It now serves only the photo folder. If others could reach your instance, revoke its API keys, change its webhook secrets and treat the portal sessions as known.
- The login allows 5 tries per 15 minutes per address, and search proposals 3 per hour. Behind a reverse proxy, set `TRUST_PROXY` to its address or CIDR range (never `true`). Without it all visitors share one count and can lock the owner out of the login.
- Update fastify to 5.12.8. This fixes the `X-Forwarded-*` spoofing under hop-count trust (GHSA-3m5p-2c4r-xxw2) and further validation bypass and denial of service advisories.

## [0.1.0] - 2026-12-04

First release. carscope is a self-hosted aggregator for used-car listings from German and neighbouring EU marketplaces.

### Added

- Saved searches that source adapters translate into each portal's own query (AutoScout24, AutoUncle, mobile.de, Kleinanzeigen and custom sources).
- Deduplication of the same car across portals, with an append-only price history.
- Market view with the price distribution behind a search.
- Web app with offers, market and vehicle detail views, and local photo storage.
- HTTP API with a public namespace, API keys, a change feed, webhooks and rate limiting.
- Holding of wanted ads and placeholder prices, manual hiding of cars, and a cleanup tool with a dry run.
- Docker setup.

### Known limits

- The `/api/*` routes have no authentication by default. Do not expose the app without an authenticating proxy.
- The Blocket (Sweden) adapter is not written yet.
