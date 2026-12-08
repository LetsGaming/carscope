# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Changed

- **Breaking:** `TRUST_PROXY` no longer accepts a hop count. A bare number such as `1` now stops the server at startup. Set it to the address or CIDR range of your reverse proxy (for example `127.0.0.1` or `172.18.0.0/16`), or to `false`.
- **Breaking:** every change and every collection needs the owner (a session or an API key). `API_KEYS_REQUIRED` is removed. Visitors can still view, but see no source error texts, postal code or radius, and are limited to 120 requests per minute.
- Changing routes are now limited by `RATE_LIMIT_WRITE_MAX`.
- A search holds at most 8 words across make, model and text. A longer one is refused with status 400.
- The Docker image installs from the committed `package-lock.json` with `npm ci`.

### Security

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
