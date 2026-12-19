import { afterEach, describe, expect, it } from 'vitest';
import { previousPeriod, resolvePeriod } from '../../src/tools/reports.js';
import { call, connect, type Harness, type Route } from '../helpers/harness.js';

let harness: Harness | undefined;
afterEach(async () => {
  await harness?.close();
  harness = undefined;
});

async function open(options: Parameters<typeof connect>[0] = {}) {
  harness = await connect(options);
  return harness;
}

const analyticsOff: Route = (u) =>
  u.pathname.startsWith('/wp-json/wc-analytics/')
    ? {
        status: 404,
        body: {
          code: 'rest_no_route',
          message: 'No route was found matching the URL and request method.',
        },
      }
    : undefined;

describe('tool list', () => {
  it('registers the read-only tools with schemas and annotations', async () => {
    const h = await open();
    const { tools } = await h.client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      'count',
      'get_order',
      'get_product',
      'list_categories',
      'low_stock_report',
      'sales_summary',
      'search_customers',
      'search_orders',
      'search_products',
      'store_overview',
      'top_sellers',
    ]);
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      expect(tool.annotations?.destructiveHint, tool.name).toBe(false);
      expect(tool.outputSchema, tool.name).toBeDefined();
      expect(tool.description, tool.name).toBeTruthy();
    }
  });
});

describe('schema portability', () => {
  it('publishes no type arrays and no open-ended values', async () => {
    const h = await open();
    const { tools } = await h.client.listTools();
    const text = JSON.stringify(tools);
    expect(text).not.toMatch(/"type":\[/);
    expect(text).not.toMatch(/"additionalProperties":\{\}/);
    const getProduct = tools.find((t) => t.name === 'get_product')!;
    const product = (getProduct.outputSchema as any).properties.product.properties;
    expect(product.sale_price.anyOf).toEqual([{ type: 'number' }, { type: 'null' }]);
  });
});

describe('store_overview', () => {
  it('combines site, settings, version and totals', async () => {
    const h = await open();
    const result = await call(h, 'store_overview');
    expect(result).toEqual({
      name: 'Sample Supply Co. (demo store)',
      description: 'Demo store',
      url: 'https://store.test',
      currency: 'USD',
      country: 'US:CA',
      timezone: 'UTC+5.5',
      woocommerce_version: '10.4.0',
      products: { simple: 18, variable: 1 },
      customers: { paying: 14, non_paying: 2 },
      orders: { completed: 20, 'on-hold': 3 },
    });
  });

  it('still answers when the system status is not readable', async () => {
    const h = await open({
      routes: [
        (u) =>
          u.pathname === '/wp-json/wc/v3/system_status' ? { status: 403, body: {} } : undefined,
      ],
    });
    const result = await call(h, 'store_overview');
    expect(result.woocommerce_version).toBeUndefined();
    expect(result.currency).toBe('USD');
  });
});

describe('products', () => {
  it('returns compact results with paging and sends the filters', async () => {
    const h = await open();
    const result = await call<{
      products: Record<string, unknown>[];
      paging: Record<string, unknown>;
    }>(h, 'search_products', { search: 'mug', stock_status: 'instock', per_page: 1 });
    expect(result.products).toEqual([
      {
        id: 11,
        name: 'Ceramic Mug',
        sku: 'HOM-MUG-01',
        type: 'simple',
        status: 'publish',
        price: 16,
        regular_price: 16,
        sale_price: null,
        on_sale: false,
        stock_status: 'instock',
        stock_quantity: 120,
        categories: ['Home & Kitchen'],
        total_sales: 42,
      },
    ]);
    expect(result.paging).toEqual({ page: 1, per_page: 1, total: 2, total_pages: 2, next_page: 2 });
    const url = h.requests.at(-1)!;
    expect(url.searchParams.get('search')).toBe('mug');
    expect(url.searchParams.get('stock_status')).toBe('instock');
    expect(url.searchParams.get('status')).toBe('publish');
  });

  it('rejects a page size above the limit', async () => {
    const h = await open({ env: { WOO_MCP_MAX_PER_PAGE: '20' } });
    const result = await h.client.callTool({
      name: 'search_products',
      arguments: { per_page: 21 },
    });
    expect(result.isError).toBe(true);
    expect(h.requests).toHaveLength(0);
  });

  it('gets a variable product by SKU with its variations', async () => {
    const h = await open();
    const { product } = await call<{ product: Record<string, unknown> }>(h, 'get_product', {
      sku: 'APP-TEE-01',
    });
    expect(product.name).toBe('Organic Cotton Tee');
    expect(product.stock_quantity).toBeNull();
    expect(product.attributes).toEqual([{ name: 'Size', options: ['S', 'M', 'L'] }]);
    expect(product.variations).toEqual([
      {
        id: 21,
        sku: 'APP-TEE-01-S',
        attributes: { Size: 'S' },
        price: 28,
        on_sale: false,
        stock_status: 'instock',
        stock_quantity: 12,
      },
      {
        id: 22,
        sku: 'APP-TEE-01-L',
        attributes: { Size: 'L' },
        price: 28,
        on_sale: false,
        stock_status: 'outofstock',
        stock_quantity: 0,
      },
    ]);
  });

  it('strips HTML from descriptions', async () => {
    const h = await open();
    const { product } = await call<{ product: Record<string, unknown> }>(h, 'get_product', {
      id: 11,
    });
    expect(product.description).toBe('A made-up mug.');
    expect(product.short_description).toBe('Holds coffee.');
  });

  it('reports a missing product as a readable tool error', async () => {
    const h = await open();
    const result = await h.client.callTool({ name: 'get_product', arguments: { id: 999 } });
    expect(result.isError).toBe(true);
    expect((result.content as { text: string }[])[0]!.text).toBe(
      'Not found (404): /wp-json/wc/v3/products/999. The store said: "Invalid ID."',
    );
  });

  it('lists categories with decoded names', async () => {
    const h = await open();
    const { categories } = await call<{ categories: unknown[] }>(h, 'list_categories');
    expect(categories).toEqual([
      { id: 1, name: 'Apparel', parent_id: null, product_count: 6 },
      { id: 3, name: 'Home & Kitchen', parent_id: null, product_count: 5 },
    ]);
  });
});

describe('orders and customers (masked by default)', () => {
  it('masks customers in order search results', async () => {
    const h = await open();
    const { orders } = await call<{ orders: Record<string, unknown>[] }>(h, 'search_orders', {
      status: ['on-hold'],
      after: '2026-12-01',
    });
    expect(orders[0]).toEqual({
      id: 101,
      number: '101',
      status: 'on-hold',
      date_created: '2026-12-10T09:15:00',
      total: 49,
      currency: 'USD',
      items: 3,
      customer: 'Ava T.',
      customer_id: 7,
      location: 'Portland, US',
      payment_method: 'Direct bank transfer',
    });
    const url = h.requests.at(-1)!;
    expect(url.searchParams.get('status')).toBe('on-hold');
    expect(url.searchParams.get('after')).toBe('2026-12-01T00:00:00');
  });

  it('masks contact details in addresses, the customer note and order notes', async () => {
    const h = await open();
    const { order } = await call<{ order: Record<string, any> }>(h, 'get_order', { id: 101 });
    expect(order.billing).toEqual({
      name: 'Ava T.',
      city: 'Portland',
      country: 'US',
      email: 'a***@example.com',
      phone: '***-0110',
    });
    expect(order.shipping).toEqual({ name: 'Ava T.', city: 'Portland', country: 'US' });
    expect(order.customer_note).toBe('Please call me on ***-0199 before delivery.');
    expect(order.notes[0].note).toBe('Awaiting bank transfer. Customer email a***@example.com.');
    expect(order.totals).toEqual({ subtotal: 44, discount: 0, shipping: 5, tax: 0, total: 49 });
    expect(order.line_items[1]).toEqual({
      product_id: 12,
      variation_id: 21,
      name: 'Organic Cotton Tee - S',
      sku: 'APP-TEE-01-S',
      quantity: 1,
      total: 12,
    });
    expect(JSON.stringify(order)).not.toMatch(/ava\.turner|Turner|Example Street|00000|555-01/);
  });

  it('shows full details only when WOO_MCP_SHOW_PII=true', async () => {
    const h = await open({ env: { WOO_MCP_SHOW_PII: 'true' } });
    const { order } = await call<{ order: Record<string, any> }>(h, 'get_order', { id: 101 });
    expect(order.billing.email).toBe('ava.turner@example.com');
    expect(order.billing.address).toBe('100 Example Street');
    expect(order.customer_note).toBe('Please call me on +1-555-0199 before delivery.');
  });

  it('masks customer search results', async () => {
    const h = await open();
    const { customers } = await call<{ customers: unknown[] }>(h, 'search_customers', {
      search: 'ava',
    });
    expect(customers).toEqual([
      {
        id: 7,
        name: 'Ava T.',
        email: 'a***@example.com',
        city: 'Portland',
        country: 'US',
        is_paying_customer: true,
        registered: '2026-10-01T08:00:00',
      },
    ]);
  });
});

describe('count', () => {
  it('reads the total from one small request', async () => {
    const h = await open();
    const result = await call(h, 'count', { resource: 'orders', order_status: ['on-hold'] });
    expect(result).toEqual({ resource: 'orders', count: 1, filters: { status: 'on-hold' } });
    const url = h.requests.at(-1)!;
    expect(url.searchParams.get('per_page')).toBe('1');
    expect(url.searchParams.get('_fields')).toBe('id');
  });
});

describe('reports', () => {
  const revenue =
    (orders: number, net: number): Route =>
    (u) =>
      u.pathname === '/wp-json/wc-analytics/reports/revenue/stats' &&
      u.searchParams.get('after')?.startsWith('2026-12-01')
        ? {
            body: {
              totals: {
                orders_count: orders,
                num_items_sold: orders * 2,
                gross_sales: net,
                net_revenue: net,
                refunds: 0,
                coupons: 0,
                shipping: 0,
                taxes: 0,
                avg_order_value: net / orders,
              },
            },
          }
        : undefined;
  const previousRevenue: Route = (u) =>
    u.pathname === '/wp-json/wc-analytics/reports/revenue/stats'
      ? {
          body: {
            totals: {
              orders_count: 8,
              num_items_sold: 16,
              gross_sales: 800,
              net_revenue: 800,
              refunds: 0,
              coupons: 0,
              shipping: 0,
              taxes: 0,
              avg_order_value: 100,
            },
          },
        }
      : undefined;

  it('summarises sales and compares with the previous period', async () => {
    const h = await open({ routes: [revenue(10, 1200), previousRevenue] });
    const result = await call<Record<string, any>>(h, 'sales_summary', {
      after: '2026-12-01',
      before: '2026-12-10',
    });
    expect(result.period).toEqual({ from: '2026-12-01', to: '2026-12-10', days: 10 });
    expect(result.current.net_revenue).toBe(1200);
    expect(result.previous.net_revenue).toBe(800);
    expect(result.change_percent).toEqual({ net_revenue: 50, orders: 25, average_order_value: 20 });
    expect(result.source).toBe('analytics');
    const previousCall = h.requests.find(
      (u) => u.searchParams.get('after') === '2026-11-21T00:00:00',
    );
    expect(previousCall?.searchParams.get('before')).toBe('2026-11-30T23:59:59');
  });

  it('falls back to the older reports when Analytics is off', async () => {
    const legacy: Route = (u) =>
      u.pathname === '/wp-json/wc/v3/reports/sales'
        ? {
            body: [
              {
                total_sales: '500.00',
                net_sales: '450.00',
                total_orders: 5,
                total_items: 9,
                total_refunds: 0,
                total_discount: '0.00',
                total_shipping: '10.00',
                total_tax: '0.00',
              },
            ],
          }
        : undefined;
    const h = await open({ routes: [analyticsOff, legacy] });
    const result = await call<Record<string, any>>(h, 'sales_summary', {
      after: '2026-12-01',
      before: '2026-12-10',
      compare: false,
    });
    expect(result.source).toBe('legacy-reports');
    expect(result.current).toMatchObject({ orders: 5, net_revenue: 450, average_order_value: 90 });
  });

  it('refuses ranges that are too long or backwards', async () => {
    const h = await open();
    const long = await h.client.callTool({
      name: 'sales_summary',
      arguments: { after: '2024-01-01', before: '2026-01-01' },
    });
    expect(long.isError).toBe(true);
    const backwards = await h.client.callTool({
      name: 'top_sellers',
      arguments: { after: '2026-12-10', before: '2026-12-01' },
    });
    expect((backwards.content as { text: string }[])[0]!.text).toMatch(
      /start date is after the end date/,
    );
  });

  it('lists top sellers from Analytics', async () => {
    const h = await open({
      routes: [
        (u) =>
          u.pathname === '/wp-json/wc-analytics/reports/products'
            ? {
                body: [
                  {
                    product_id: 28,
                    items_sold: 13,
                    net_revenue: 364,
                    orders_count: 5,
                    extended_info: { name: 'Organic Cotton Tee', sku: 'APP-TEE-01' },
                  },
                ],
              }
            : undefined,
      ],
    });
    const result = await call<Record<string, any>>(h, 'top_sellers', { limit: 5 });
    expect(result.products).toEqual([
      {
        product_id: 28,
        name: 'Organic Cotton Tee',
        sku: 'APP-TEE-01',
        items_sold: 13,
        net_revenue: 364,
        orders: 5,
      },
    ]);
    expect(h.requests.at(-1)!.searchParams.get('per_page')).toBe('5');
  });

  it('reports low and out-of-stock items from Analytics', async () => {
    const h = await open({
      routes: [
        (u) => {
          if (u.pathname !== '/wp-json/wc-analytics/reports/stock') return undefined;
          return u.searchParams.get('type') === 'lowstock'
            ? {
                body: [
                  {
                    id: 30,
                    parent_id: 28,
                    name: 'Organic Cotton Tee - M',
                    sku: 'APP-TEE-01-M',
                    stock_status: 'instock',
                    stock_quantity: 1,
                    low_stock_amount: 5,
                  },
                ],
                headers: { 'X-WP-Total': '1' },
              }
            : {
                body: [
                  {
                    id: 9,
                    parent_id: 0,
                    name: 'Wool Beanie',
                    sku: 'APP-BEA-01',
                    stock_status: 'outofstock',
                    stock_quantity: 0,
                  },
                ],
                headers: { 'X-WP-Total': '4' },
              };
        },
      ],
    });
    const result = await call<Record<string, any>>(h, 'low_stock_report');
    expect(result.low_stock).toEqual([
      {
        id: 30,
        parent_id: 28,
        name: 'Organic Cotton Tee - M',
        sku: 'APP-TEE-01-M',
        stock_quantity: 1,
        low_stock_threshold: 5,
      },
    ]);
    expect(result.out_of_stock).toEqual([
      { id: 9, parent_id: null, name: 'Wool Beanie', sku: 'APP-BEA-01' },
    ]);
    expect(result.totals).toEqual({ low_stock: 1, out_of_stock: 4 });
  });

  it('scans products for low stock when Analytics is off', async () => {
    const scan: Route = (u) =>
      u.pathname === '/wp-json/wc/v3/products' && u.searchParams.get('per_page') === '100'
        ? {
            body: [
              {
                id: 1,
                name: 'A',
                sku: 'A',
                manage_stock: true,
                stock_quantity: 2,
                stock_status: 'instock',
              },
              {
                id: 2,
                name: 'B',
                sku: 'B',
                manage_stock: true,
                stock_quantity: 0,
                stock_status: 'outofstock',
              },
              {
                id: 3,
                name: 'C',
                sku: 'C',
                manage_stock: true,
                stock_quantity: 50,
                stock_status: 'instock',
              },
              {
                id: 4,
                name: 'D',
                sku: '',
                manage_stock: false,
                stock_quantity: null,
                stock_status: 'instock',
              },
            ],
            headers: { 'X-WP-TotalPages': '1' },
          }
        : undefined;
    const threshold: Route = (u) =>
      u.pathname === '/wp-json/wc/v3/settings/products/woocommerce_notify_low_stock_amount'
        ? { body: { value: '3' } }
        : undefined;
    const h = await open({ routes: [analyticsOff, scan, threshold] });
    const result = await call<Record<string, any>>(h, 'low_stock_report');
    expect(result.source).toBe('product-scan');
    expect(result.low_stock).toEqual([
      { id: 1, parent_id: null, name: 'A', sku: 'A', stock_quantity: 2, low_stock_threshold: 3 },
    ]);
    expect(result.out_of_stock).toEqual([{ id: 2, parent_id: null, name: 'B', sku: 'B' }]);
  });
});

describe('periods', () => {
  it('defaults to the last 30 days including today', () => {
    expect(resolvePeriod(undefined, undefined, new Date('2026-12-19T15:00:00Z'))).toEqual({
      from: '2026-11-20',
      to: '2026-12-19',
      days: 30,
    });
  });

  it('computes the previous period of the same length', () => {
    expect(previousPeriod({ from: '2026-12-01', to: '2026-12-10', days: 10 })).toEqual({
      from: '2026-11-21',
      to: '2026-11-30',
      days: 10,
    });
  });
});
