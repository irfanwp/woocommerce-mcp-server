import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { WooSetting, WooTotal } from '../woo/types.js';
import { ORDER_STATUSES } from './orders.js';
import { compact, dateInput, readOnly, run, toWooDate, type ToolDeps } from './shared.js';

interface SiteIndex {
  name?: string;
  description?: string;
  url?: string;
  timezone_string?: string;
  gmt_offset?: number | string;
}

function totalsByStatus(totals: WooTotal[]): Record<string, number> {
  return Object.fromEntries(totals.map((t) => [t.slug, Number(t.total) || 0]));
}

export function registerStoreTools(server: McpServer, { client }: ToolDeps): void {
  server.registerTool(
    'store_overview',
    {
      title: 'Store overview',
      description:
        'A good first call: store name, address, currency, timezone, WooCommerce version, and counts of ' +
        'products, customers and orders by status.',
      inputSchema: z.object({}),
      outputSchema: z.object({
        name: z.string().optional(),
        description: z.string().optional(),
        url: z.string().optional(),
        currency: z.string().optional(),
        country: z.string().optional(),
        timezone: z.string().optional(),
        woocommerce_version: z.string().optional(),
        products: z.record(z.string(), z.number()),
        customers: z.record(z.string(), z.number()),
        orders: z.record(z.string(), z.number()),
      }),
      annotations: { title: 'Store overview', ...readOnly },
    },
    async () =>
      run(async () => {
        const [site, settings, products, customers, orders, status] = await Promise.all([
          client.get<SiteIndex>('', { _fields: 'name,description,url,timezone_string,gmt_offset' }),
          client.get<WooSetting[]>('wc/v3/settings/general'),
          client.get<WooTotal[]>('wc/v3/reports/products/totals'),
          client.get<WooTotal[]>('wc/v3/reports/customers/totals'),
          client.get<WooTotal[]>('wc/v3/reports/orders/totals'),
          // The version is nice to have; don't fail the whole overview without it.
          client
            .get<{ environment?: { version?: string } }>('wc/v3/system_status', {
              _fields: 'environment',
            })
            .catch(() => undefined),
        ]);
        const setting = (id: string) => {
          const value = settings.data.find((s) => s.id === id)?.value;
          return typeof value === 'string' && value ? value : undefined;
        };
        const s = site.data;
        const offset = Number(s.gmt_offset);
        const timezone =
          s.timezone_string ||
          (Number.isFinite(offset) ? `UTC${offset >= 0 ? '+' : ''}${offset}` : undefined);

        return compact({
          name: s.name || undefined,
          description: s.description || undefined,
          url: s.url || undefined,
          currency: setting('woocommerce_currency'),
          country: setting('woocommerce_default_country'),
          timezone,
          woocommerce_version: status?.data.environment?.version,
          products: totalsByStatus(products.data),
          customers: totalsByStatus(customers.data),
          orders: totalsByStatus(orders.data),
        });
      }),
  );

  server.registerTool(
    'count',
    {
      title: 'Count records',
      description:
        'Quickly count products, orders or customers matching simple filters, without downloading them. ' +
        'Use this for questions like "how many orders are on hold?" or "how many products are out of stock?".',
      inputSchema: z.object({
        resource: z.enum(['products', 'orders', 'customers']),
        order_status: z.array(z.enum(ORDER_STATUSES)).min(1).optional().describe('Orders only.'),
        stock_status: z
          .enum(['instock', 'outofstock', 'onbackorder'])
          .optional()
          .describe('Products only.'),
        category_id: z.number().int().positive().optional().describe('Products only.'),
        on_sale: z.boolean().optional().describe('Products only.'),
        after: dateInput.optional().describe('Orders only: created on or after this date.'),
        before: dateInput.optional().describe('Orders only: created on or before this date.'),
      }),
      outputSchema: z.object({
        resource: z.string(),
        count: z.number(),
        filters: z
          .record(z.string(), z.string())
          .describe('The query parameters sent to the store, as text.'),
      }),
      annotations: { title: 'Count records', ...readOnly },
    },
    async (args) =>
      run(async () => {
        const filters =
          args.resource === 'orders'
            ? {
                status: args.order_status?.join(',') ?? 'any',
                after: toWooDate(args.after, false),
                before: toWooDate(args.before, true),
              }
            : args.resource === 'products'
              ? {
                  status: 'publish',
                  stock_status: args.stock_status,
                  category: args.category_id,
                  on_sale: args.on_sale,
                }
              : { role: 'customer' };
        const { data, total } = await client.get<unknown[]>(`wc/v3/${args.resource}`, {
          ...filters,
          per_page: 1,
          _fields: 'id',
        });
        return {
          resource: args.resource,
          count: total ?? data.length,
          filters: Object.fromEntries(
            Object.entries(filters)
              .filter(([, value]) => value !== undefined)
              .map(([key, value]) => [key, String(value)]),
          ),
        };
      }),
  );
}
