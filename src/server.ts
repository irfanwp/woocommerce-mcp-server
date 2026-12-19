import { McpServer } from '@modelcontextprotocol/server';
import type { Config } from './config.js';
import { registerCustomerTools } from './tools/customers.js';
import { registerOrderTools } from './tools/orders.js';
import { registerProductTools } from './tools/products.js';
import { registerReportTools } from './tools/reports.js';
import { registerStoreTools } from './tools/store.js';
import { createWooClient, type ClientDeps, type WooClient } from './woo/client.js';
import { SERVER_NAME, SERVER_VERSION } from './version.js';

const INSTRUCTIONS = `Read-only access to one WooCommerce store.
- Start with store_overview to learn the currency, timezone and how much data there is.
- Use count for "how many" questions instead of paging through results.
- Use sales_summary, top_sellers and low_stock_report for reporting questions.
- Dates are in the store's timezone. Money is in the store currency.
- Customer names, emails, phones and street addresses are masked by default; do not try to guess them.
- This server cannot change anything in the store.`;

export interface ServerDeps {
  /** Inject a client (tests) or HTTP options; otherwise one is created from the config. */
  client?: WooClient;
  clientDeps?: ClientDeps;
}

export function createServer(config: Config, deps: ServerDeps = {}): McpServer {
  const client = deps.client ?? createWooClient(config, deps.clientDeps);
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: INSTRUCTIONS },
  );
  const toolDeps = { client, config };
  registerStoreTools(server, toolDeps);
  registerProductTools(server, toolDeps);
  registerOrderTools(server, toolDeps);
  registerCustomerTools(server, toolDeps);
  registerReportTools(server, toolDeps);
  return server;
}
