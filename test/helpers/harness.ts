import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { loadConfig } from '../../src/config.js';
import { createServer } from '../../src/server.js';
import * as fx from './fixtures.js';

export type Route = (
  url: URL,
) => { status?: number; body: unknown; headers?: Record<string, string> } | undefined;

const list = (items: unknown[], url: URL) => {
  const perPage = Number(url.searchParams.get('per_page') ?? 10);
  const page = Number(url.searchParams.get('page') ?? 1);
  return {
    body: items.slice((page - 1) * perPage, page * perPage),
    headers: {
      'X-WP-Total': String(items.length),
      'X-WP-TotalPages': String(Math.max(1, Math.ceil(items.length / perPage))),
    },
  };
};

/** Default routes: a tiny made-up store. Tests can add routes that take priority. */
const defaultRoutes: Route[] = [
  (u) => (u.pathname === '/wp-json/' ? { body: fx.siteIndex } : undefined),
  (u) =>
    u.pathname === '/wp-json/wc/v3/settings/general' ? { body: fx.generalSettings } : undefined,
  (u) =>
    u.pathname === '/wp-json/wc/v3/reports/products/totals'
      ? { body: fx.productTotals }
      : undefined,
  (u) =>
    u.pathname === '/wp-json/wc/v3/reports/customers/totals'
      ? { body: fx.customerTotals }
      : undefined,
  (u) =>
    u.pathname === '/wp-json/wc/v3/reports/orders/totals' ? { body: fx.orderTotals } : undefined,
  (u) =>
    u.pathname === '/wp-json/wc/v3/system_status'
      ? { body: { environment: { version: '10.4.0' } } }
      : undefined,
  (u) => {
    if (u.pathname !== '/wp-json/wc/v3/products') return undefined;
    const sku = u.searchParams.get('sku');
    return list(sku ? fx.products.filter((p) => p.sku === sku) : fx.products, u);
  },
  (u) => {
    const m = u.pathname.match(/^\/wp-json\/wc\/v3\/products\/(\d+)$/);
    if (!m) return undefined;
    const product = fx.products.find((p) => p.id === Number(m[1]));
    return product
      ? { body: product }
      : {
          status: 404,
          body: { code: 'woocommerce_rest_product_invalid_id', message: 'Invalid ID.' },
        };
  },
  (u) =>
    u.pathname === '/wp-json/wc/v3/products/12/variations' ? list(fx.variations, u) : undefined,
  (u) => (u.pathname === '/wp-json/wc/v3/products/categories' ? list(fx.categories, u) : undefined),
  (u) => (u.pathname === '/wp-json/wc/v3/orders' ? list(fx.orders, u) : undefined),
  (u) => (u.pathname === '/wp-json/wc/v3/orders/101' ? { body: fx.orders[0] } : undefined),
  (u) => (u.pathname === '/wp-json/wc/v3/orders/101/notes' ? { body: fx.orderNotes } : undefined),
  (u) => (u.pathname === '/wp-json/wc/v3/customers' ? list(fx.customers, u) : undefined),
];

export interface Harness {
  client: Client;
  requests: URL[];
  close: () => Promise<void>;
}

/** Connects an MCP client to a real server whose HTTP calls go to the fake store. */
export async function connect(
  options: { routes?: Route[]; env?: Record<string, string> } = {},
): Promise<Harness> {
  const routes = [...(options.routes ?? []), ...defaultRoutes];
  const requests: URL[] = [];
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    for (const route of routes) {
      const hit = route(url);
      if (hit) {
        return new Response(JSON.stringify(hit.body), {
          status: hit.status ?? 200,
          headers: { 'content-type': 'application/json', ...(hit.headers ?? {}) },
        });
      }
    }
    return new Response(JSON.stringify({ code: 'rest_no_route', message: 'No route was found.' }), {
      status: 404,
    });
  };

  const config = loadConfig({
    WOO_URL: 'https://store.test',
    WOO_CONSUMER_KEY: 'ck_test',
    WOO_CONSUMER_SECRET: 'cs_test',
    ...options.env,
  });
  const server = createServer(config, { clientDeps: { fetch, sleep: () => Promise.resolve() } });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-harness', version: '1.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);

  return {
    client,
    requests,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/** Calls a tool and returns its structured content, failing loudly on tool errors. */
export async function call<T = Record<string, unknown>>(
  harness: Harness,
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const result = await harness.client.callTool({ name, arguments: args });
  if (result.isError) {
    const text = (result.content as { text?: string }[])[0]?.text;
    throw new Error(`Tool ${name} failed: ${text}`);
  }
  return result.structuredContent as T;
}
