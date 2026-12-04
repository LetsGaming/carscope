# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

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
