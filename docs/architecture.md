# Architecture

The server is a small, layered TypeScript program. Each layer has one job, so it can be tested on its own.

```mermaid
flowchart LR
  subgraph Client["AI client (Claude Desktop, Claude Code, Inspector)"]
    LLM[Model]
  end

  subgraph Server["woocommerce-mcp-server (stdio)"]
    direction TB
    IDX["index.ts<br/>load config, start stdio"]
    SRV["server.ts<br/>McpServer + instructions<br/>portable schemas"]
    TOOLS["tools/*<br/>zod input/output schemas<br/>compact answers"]
    MASK["privacy/mask.ts<br/>mask names, emails,<br/>phones, addresses"]
    WOO["woo/client.ts<br/>auth, timeout, retry,<br/>rate limit, errors"]
    IDX --> SRV --> TOOLS
    TOOLS --> MASK
    TOOLS --> WOO
  end

  STORE[("WooCommerce store<br/>/wp-json/wc/v3<br/>/wp-json/wc-analytics")]

  LLM <-- "MCP over stdio<br/>(JSON-RPC)" --> IDX
  WOO -- "HTTPS GET<br/>read-only key" --> STORE
```

## A request, step by step

Take "Which products are low on stock?":

1. The model calls `low_stock_report` with `{ "include_out_of_stock": true }`.
2. The MCP SDK validates the arguments against the tool's zod input schema. Bad input is rejected
   before any request reaches the store.
3. The tool asks the WooCommerce client for `wc-analytics/reports/stock?type=lowstock`.
4. The client:
   - waits for a token from the rate limiter
   - signs the request: Basic auth over https, or OAuth 1.0a query signing over plain http on
     localhost
   - sends it with a timeout and does not follow redirects
   - retries 429 and 5xx responses with backoff, honouring `Retry-After`
   - reads `X-WP-Total` and `X-WP-TotalPages` for paging
5. If Analytics is not available (404/403), the tool falls back to scanning products that manage
   stock.
6. The tool shapes a compact answer (IDs, names, SKUs, quantities), masks customer data where any
   appears, and returns it both as `structuredContent`, checked against the output schema, and as JSON
   text for clients that only read text.
7. Any failure becomes a tool result with `isError: true` and a plain-language message, so the model
   can explain it or try something else.

## Folder layout

```
src/
  index.ts          entry point: config → stdio server; logs go to stderr
  config.ts         zod-checked environment settings
  server.ts         builds the McpServer and registers every tool
  schema.ts         publishes portable JSON Schemas (no `type` arrays)
  log.ts            stderr logger (stdout belongs to MCP)
  woo/
    auth.ts         OAuth 1.0a signing and Basic auth
    client.ts       HTTP client: rate limit, timeout, retries, paging headers
    errors.ts       WooError and friendly messages per status code
    types.ts        the WooCommerce fields this server reads
  privacy/
    mask.ts         masking for names, emails, phones, addresses and free text
  tools/
    shared.ts       helpers: results, paging, dates, money, read-only annotations
    store.ts        store_overview, count
    products.ts     search_products, get_product, list_categories
    orders.ts       search_orders, get_order
    customers.ts    search_customers
    reports.ts      sales_summary, top_sellers, low_stock_report
dev/
  blueprint.json    WordPress Playground blueprint for the demo store
  seed.php          made-up catalogue, customers and orders; creates a read-only key
scripts/
  store.mjs         starts the demo store and writes .env
test/
  unit/             fast tests; HTTP is faked with an injected fetch
  integration/      the built server as a real process against the demo store
```

## Design choices

- **Read-only first.** v0.1 has no write tools at all, so a mistake by the model can't change a store.
  Write tools are planned for v0.2, behind a setting, with a confirmation step and an audit log.
- **Task-shaped tools, compact answers.** WooCommerce objects are large. Tools return only the fields a
  model needs to answer, which keeps context small and answers cheaper.
- **Masking at the tool layer.** Data is masked before it leaves the server, so nothing downstream
  (the client, logs, a transcript) sees the raw values unless `WOO_MCP_SHOW_PII=true`.
- **Injected `fetch`.** The client takes `fetch` and `sleep` as dependencies, so unit tests run without
  a network or a mock server, and retries run without real waiting.
- **Two kinds of tests.** Unit tests cover every tool through an in-memory MCP client. Integration
  tests start the built server over stdio, exactly as an AI client would, against a real WooCommerce
  store in WordPress Playground, both locally and in CI.
