# woocommerce-mcp-server

[![CI](https://github.com/irfanwp/woocommerce-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/irfanwp/woocommerce-mcp-server/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 22+](https://img.shields.io/badge/node-22%2B-brightgreen)

An [MCP](https://modelcontextprotocol.io) server that lets Claude and other AI assistants read a
WooCommerce store's products, orders and customers **safely**: read-only, customer data masked by
default, and nothing to install on the store.

Ask your assistant things like:

- "What sold best in the last 30 days, and how does revenue compare with the month before?"
- "Which products are low on stock or sold out?"
- "Why is order 1042 on hold?"
- "How many orders are waiting for payment?"

![MCP Inspector calling sales_summary against the demo store](docs/screenshots/sales-summary.jpg)

## Why this exists

WooCommerce now ships its own MCP support, which runs **inside** the store through the WordPress
Abilities API and the MCP Adapter plugin. This project is a different tool for a different situation:

|                    | Official WooCommerce MCP           | This server                                                                                 |
| ------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------- |
| Runs               | Inside the store, as a plugin      | Outside the store, next to your AI client                                                   |
| Needs on the store | MCP Adapter plugin, recent version | Only a standard REST API key (Read is enough)                                               |
| Good for           | Owners who control their site      | Agencies, analysts, stores where you can't add plugins, older WooCommerce versions          |
| Safety             | WordPress user permissions         | Read-only by design, customer data masked by default, https enforced, no redirects followed |
| Tool style         | Generic abilities                  | Task-shaped tools ("sales summary", "low stock") with compact answers that use fewer tokens |

## Tools

All tools are read-only and carry MCP's `readOnlyHint` annotation. Every tool has an input schema and a
typed output schema.

| Tool               | What it answers                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------- |
| `store_overview`   | Store name, currency, timezone, WooCommerce version, product/customer/order counts by status |
| `search_products`  | Products by text, SKU, category, stock status, sale status, price range; paginated           |
| `get_product`      | One product by ID or SKU, with attributes, description and every variation's stock           |
| `list_categories`  | Categories with IDs and product counts                                                       |
| `search_orders`    | Orders by status, date range, customer, product or text; paginated                           |
| `get_order`        | One order: totals, line items, location, payment method, customer note and order notes       |
| `search_customers` | Registered customers by name or email                                                        |
| `count`            | "How manyâ€¦?" for products, orders or customers, with one small request                     |
| `sales_summary`    | Revenue, orders, items, average order value for a period, compared with the previous period  |
| `top_sellers`      | Best-selling products for a period                                                           |
| `low_stock_report` | Items under the store's low-stock threshold, and items out of stock (variations included)    |

Reports use WooCommerce Analytics and fall back to the older `/wc/v3/reports` endpoints when Analytics
is switched off.

## Quick start

You need Node.js 22 or later and a WooCommerce store.

1. In WordPress, go to **WooCommerce â†’ Settings â†’ Advanced â†’ REST API â†’ Add key**, choose a user and
   set **Permissions: Read**. Copy the consumer key and secret.
2. Add the server to your MCP client.

**Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "woocommerce": {
      "command": "npx",
      "args": ["-y", "github:irfanwp/woocommerce-mcp-server"],
      "env": {
        "WOO_URL": "https://your-store.example.com",
        "WOO_CONSUMER_KEY": "ck_...",
        "WOO_CONSUMER_SECRET": "cs_..."
      }
    }
  }
}
```

**Claude Code:**

```sh
claude mcp add woocommerce \
  -e WOO_URL=https://your-store.example.com \
  -e WOO_CONSUMER_KEY=ck_... \
  -e WOO_CONSUMER_SECRET=cs_... \
  -- npx -y github:irfanwp/woocommerce-mcp-server
```

**MCP Inspector** (to try the tools in a browser):

```sh
npx @modelcontextprotocol/inspector \
  -e WOO_URL=https://your-store.example.com -e WOO_CONSUMER_KEY=ck_... -e WOO_CONSUMER_SECRET=cs_... \
  npx -y github:irfanwp/woocommerce-mcp-server
```

### Settings

| Variable                                  | Default  | Meaning                                                                   |
| ----------------------------------------- | -------- | ------------------------------------------------------------------------- |
| `WOO_URL`                                 | required | Store address. Must be `https://` unless it is `localhost` / `127.0.0.1`  |
| `WOO_CONSUMER_KEY`, `WOO_CONSUMER_SECRET` |          | WooCommerce REST API key (Read permission recommended)                    |
| `WOO_USERNAME`, `WOO_APP_PASSWORD`        |          | Alternative: a WordPress application password                             |
| `WOO_MCP_SHOW_PII`                        | `false`  | `true` shows customer names, emails, phones and street addresses unmasked |
| `WOO_MCP_TIMEOUT_MS`                      | `15000`  | Per-request timeout                                                       |
| `WOO_MCP_MAX_PER_PAGE`                    | `50`     | Largest page size a tool may request (1â€“100)                            |

## Safety model

![get_order with the customer's name, email and phone masked](docs/screenshots/get-order-masked.jpg)

- **Read-only by design.** There are no write tools in this version. Use a key with Read permission, so
  the store refuses writes as well.
- **Customer data masked by default.** Names become "Ava T.", emails `a***@example.com`, phones
  `***-0110`; addresses show only city, state and country. Emails and phone numbers inside order notes
  are masked too. Set `WOO_MCP_SHOW_PII=true` only for your own store.
- **Credentials stay secret.** Keys come from environment variables and never appear in tool output,
  error messages or logs.
- **Safe connections.** `https://` is required for remote stores; plain `http://` only for localhost,
  where requests are signed with OAuth 1.0a as WooCommerce requires. Redirects are never followed, so
  a key can't be forwarded to another address.
- **Limits.** Page sizes and report date ranges are capped; requests time out; 429 and 5xx responses are
  retried with backoff; a rate limit stops a looping assistant from hammering the store.
- **Clear errors.** Failures come back as readable tool results ("Authentication failed (401). Check
  WOO_CONSUMER_KEYâ€¦") instead of stack traces.
- **stdout is reserved for MCP.** Logs go to stderr only.

See [docs/architecture.md](docs/architecture.md) for how a request flows through the server.

## Development

```sh
npm install
npm test               # unit tests: tools, masking, auth signing, HTTP client (no store needed)
npm run store          # local demo store (WordPress Playground) at http://127.0.0.1:9400
npm run test:integration   # end-to-end tests: real server process over stdio against the demo store
npm run lint && npm run typecheck
```

`npm run store` starts a throwaway WooCommerce store with **made-up** products, customers and orders,
and writes a fresh read-only API key to `.env`. It needs no admin rights and no Docker (the Playground
CLI prefers Node 24). In a browser, the local admin login is `admin` / `password`.

CI runs lint, type-checks and unit tests on Node 22 and 24, then starts the demo store on the runner
and runs the end-to-end tests against it.

## Limitations

- Read-only: nothing in the store can be changed (write tools are on the roadmap).
- One store per server process.
- Masking is best-effort for free text: names or street addresses typed into order notes are not
  detected.
- Needs pretty permalinks (`/wp-json/`), which almost every store has.
- Dates are interpreted in the store's timezone.

## Roadmap

- v0.2: optional write tools (update stock, add a private order note, change order status along allowed
  paths), switched off by default, with a confirmation step and an audit log.
- Streamable HTTP transport with a bearer token, so it can run on a server.
- Several stores in one configuration.

## License

[MIT](LICENSE) Â© 2026 Muhammed Irfan N
