# Changelog

All notable changes to this project are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-19

### Added

- MCP server over stdio with 11 read-only tools: `store_overview`, `search_products`, `get_product`,
  `list_categories`, `search_orders`, `get_order`, `search_customers`, `count`, `sales_summary`,
  `top_sellers` and `low_stock_report`.
- Typed input and output schemas for every tool, published in a form that works across MCP clients.
- WooCommerce REST client with Basic auth over https, OAuth 1.0a signing for local http, application
  passwords, timeouts, retries with backoff, a rate limit and plain-language errors.
- Masking of customer names, emails, phones and addresses, on by default.
- Reports from WooCommerce Analytics, with fallbacks for stores where it is switched off.
- Local demo store on WordPress Playground (`npm run store`) with made-up data and a read-only key.
- Unit tests, end-to-end tests over stdio against the demo store, and CI for both.
