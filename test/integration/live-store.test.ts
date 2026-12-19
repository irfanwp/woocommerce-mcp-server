/**
 * End-to-end tests: the built server runs as a real process over stdio and talks to the local demo
 * store started with `npm run store`. Run with `npm run test:integration`.
 *
 * Settings come from the environment, or from the .env file that `npm run store` writes.
 */
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');

function settings(): Record<string, string> {
  const env: Record<string, string> = {};
  const file = join(root, '.env');
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match) env[match[1]!] = match[2]!;
    }
  }
  for (const key of ['WOO_URL', 'WOO_CONSUMER_KEY', 'WOO_CONSUMER_SECRET']) {
    if (process.env[key]) env[key] = process.env[key]!;
  }
  return env;
}

const env = settings();
const configured = Boolean(env.WOO_URL && env.WOO_CONSUMER_KEY);

async function start(extraEnv: Record<string, string> = {}): Promise<Client> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(root, 'dist', 'index.js')],
    env: { ...env, ...extraEnv, PATH: process.env.PATH ?? '' },
    stderr: 'ignore',
  });
  const client = new Client({ name: 'integration-test', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { text?: string }[])[0]?.text ?? '';
  if (result.isError) throw new Error(`${name} failed: ${text}`);
  return result.structuredContent as Record<string, any>;
}

describe.skipIf(!configured)('against the live demo store', () => {
  let client: Client;

  beforeAll(async () => {
    client = await start();
  });
  afterAll(async () => {
    await client?.close();
  });

  it('lists 11 read-only tools', async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(11);
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it('store_overview describes the seeded store', async () => {
    const overview = await call(client, 'store_overview');
    expect(overview.name).toBe('Sample Supply Co. (demo store)');
    expect(overview.currency).toBe('USD');
    expect(overview.woocommerce_version).toMatch(/^\d+\.\d+/);
    const orderTotal = Object.values(overview.orders as Record<string, number>).reduce(
      (a, b) => a + b,
      0,
    );
    expect(orderTotal).toBe(42);
  });

  it('search_products pages through the catalogue', async () => {
    const result = await call(client, 'search_products', { per_page: 5 });
    expect(result.products).toHaveLength(5);
    expect(result.paging.total).toBe(19);
    expect(result.paging.next_page).toBe(2);
  });

  it('get_product returns a variable product with its variations', async () => {
    const { product } = await call(client, 'get_product', { sku: 'APP-TEE-01' });
    expect(product.type).toBe('variable');
    expect(product.variations).toHaveLength(3);
  });

  it('list_categories returns the four demo categories', async () => {
    const { categories } = await call(client, 'list_categories', { hide_empty: true });
    expect(categories.map((c: { name: string }) => c.name).sort()).toEqual([
      'Accessories',
      'Apparel',
      'Home & Kitchen',
      'Stationery',
    ]);
  });

  it('search_orders and get_order never expose full emails, phones or streets', async () => {
    const { orders } = await call(client, 'search_orders', { per_page: 10 });
    expect(orders.length).toBeGreaterThan(0);
    const { order } = await call(client, 'get_order', { id: orders[0].id });
    const text = JSON.stringify({ orders, order });
    expect(text).not.toMatch(/[a-z]+\.[a-z]+@example\.com/);
    expect(text).not.toMatch(/Example Street/);
    expect(text).not.toMatch(/555-01\d\d/);
    expect(order.billing.email).toMatch(/^[a-z]\*\*\*@example\.com$/);
  });

  it('search_customers masks names', async () => {
    const { customers, paging } = await call(client, 'search_customers', { per_page: 20 });
    expect(paging.total).toBe(16);
    for (const customer of customers) {
      expect(customer.name).toMatch(/^\S+ [A-Z]\.$/);
    }
  });

  it('count answers without listing', async () => {
    const result = await call(client, 'count', { resource: 'customers' });
    expect(result.count).toBe(16);
  });

  it('sales_summary, top_sellers and low_stock_report use Analytics', async () => {
    const sales = await call(client, 'sales_summary', {});
    expect(sales.source).toBe('analytics');
    expect(sales.current.orders).toBeGreaterThan(0);
    const top = await call(client, 'top_sellers', { limit: 3 });
    expect(top.products.length).toBeGreaterThan(0);
    const stock = await call(client, 'low_stock_report', {});
    expect(stock.source).toBe('analytics');
    expect(stock.totals.out_of_stock).toBeGreaterThan(0);
  });

  it('explains a wrong key instead of crashing', async () => {
    const wrong = await start({ WOO_CONSUMER_KEY: 'ck_wrong', WOO_CONSUMER_SECRET: 'cs_wrong' });
    try {
      const result = await wrong.callTool({ name: 'count', arguments: { resource: 'orders' } });
      expect(result.isError).toBe(true);
      expect((result.content as { text: string }[])[0]!.text).toMatch(
        /Authentication failed \(401\)/,
      );
    } finally {
      await wrong.close();
    }
  });
});
