import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { WooClient } from '../woo/client.js';
import { WooError } from '../woo/errors.js';
import type { WooProduct } from '../woo/types.js';
import { compact, dateInput, money, readOnly, run, type ToolDeps } from './shared.js';

const DAY_MS = 86_400_000;
const MAX_RANGE_DAYS = 366;

/** Analytics can be switched off or blocked; then the older /wc/v3/reports endpoints are used. */
function analyticsUnavailable(error: unknown): boolean {
  return (
    error instanceof WooError &&
    (error.status === 404 || error.status === 403 || error.status === 501)
  );
}

interface Period {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD
  days: number;
}

const ymd = (date: Date) => date.toISOString().slice(0, 10);

/** Resolves the requested range (default: the last 30 days, today included) and checks it. */
export function resolvePeriod(
  after: string | undefined,
  before: string | undefined,
  now = new Date(),
): Period {
  const to = before ? new Date(before.slice(0, 10)) : new Date(ymd(now));
  const from = after ? new Date(after.slice(0, 10)) : new Date(to.getTime() - 29 * DAY_MS);
  if (from > to) {
    throw new WooError('The start date is after the end date.', 400, 'invalid_range', false);
  }
  const days = Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1;
  if (days > MAX_RANGE_DAYS) {
    throw new WooError(
      `Ranges are limited to ${MAX_RANGE_DAYS} days; this one is ${days}.`,
      400,
      'range_too_long',
      false,
    );
  }
  return { from: ymd(from), to: ymd(to), days };
}

export function previousPeriod(period: Period): Period {
  const to = new Date(new Date(period.from).getTime() - DAY_MS);
  const from = new Date(to.getTime() - (period.days - 1) * DAY_MS);
  return { from: ymd(from), to: ymd(to), days: period.days };
}

interface SalesFigures {
  orders: number;
  items_sold: number;
  gross_sales: number;
  net_revenue: number;
  refunds: number;
  discounts: number;
  shipping: number;
  taxes: number;
  average_order_value: number;
}

interface RevenueStats {
  totals: {
    orders_count: number;
    num_items_sold: number;
    gross_sales: number;
    net_revenue: number;
    refunds: number;
    coupons: number;
    shipping: number;
    taxes: number;
    avg_order_value: number;
  };
}

interface LegacySales {
  total_sales: string;
  net_sales: string;
  total_orders: number;
  total_items: number;
  total_refunds: number | string;
  total_discount: string;
  total_shipping: string;
  total_tax: string;
}

async function salesFor(
  client: WooClient,
  period: Period,
): Promise<{ figures: SalesFigures; source: string }> {
  try {
    const { data } = await client.get<RevenueStats>('wc-analytics/reports/revenue/stats', {
      after: `${period.from}T00:00:00`,
      before: `${period.to}T23:59:59`,
      interval: 'year',
      per_page: 1,
    });
    const t = data.totals;
    return {
      source: 'analytics',
      figures: {
        orders: t.orders_count,
        items_sold: t.num_items_sold,
        gross_sales: money(t.gross_sales) ?? 0,
        net_revenue: money(t.net_revenue) ?? 0,
        refunds: money(t.refunds) ?? 0,
        discounts: money(t.coupons) ?? 0,
        shipping: money(t.shipping) ?? 0,
        taxes: money(t.taxes) ?? 0,
        average_order_value: money(t.avg_order_value) ?? 0,
      },
    };
  } catch (error) {
    if (!analyticsUnavailable(error)) throw error;
  }

  const { data } = await client.get<LegacySales[]>('wc/v3/reports/sales', {
    date_min: period.from,
    date_max: period.to,
  });
  const s = data[0];
  const orders = s?.total_orders ?? 0;
  const net = money(s?.net_sales) ?? 0;
  return {
    source: 'legacy-reports',
    figures: {
      orders,
      items_sold: s?.total_items ?? 0,
      gross_sales: money(s?.total_sales) ?? 0,
      net_revenue: net,
      refunds: money(s?.total_refunds) ?? 0,
      discounts: money(s?.total_discount) ?? 0,
      shipping: money(s?.total_shipping) ?? 0,
      taxes: money(s?.total_tax) ?? 0,
      average_order_value: orders > 0 ? Math.round((net / orders) * 100) / 100 : 0,
    },
  };
}

function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

const salesFiguresSchema = z.object({
  orders: z.number(),
  items_sold: z.number(),
  gross_sales: z.number(),
  net_revenue: z.number(),
  refunds: z.number(),
  discounts: z.number(),
  shipping: z.number(),
  taxes: z.number(),
  average_order_value: z.number(),
});

interface ProductsReportRow {
  product_id: number;
  items_sold: number;
  net_revenue: number;
  orders_count: number;
  extended_info?: {
    name?: string;
    sku?: string;
    stock_status?: string;
    stock_quantity?: number | null;
  };
}

interface StockReportRow {
  id: number;
  parent_id: number;
  name: string;
  sku: string;
  stock_status: string;
  stock_quantity: number | null;
  low_stock_amount?: number | null;
}

export function registerReportTools(server: McpServer, { client }: ToolDeps): void {
  const periodInput = {
    after: dateInput
      .optional()
      .describe('First day of the period (store time). Default: 30 days ago.'),
    before: dateInput
      .optional()
      .describe('Last day of the period, included (store time). Default: today.'),
  };

  server.registerTool(
    'sales_summary',
    {
      title: 'Sales summary',
      description:
        'Revenue, orders, items sold and average order value for a period (default: the last 30 days), ' +
        'compared with the period of the same length just before it. Uses WooCommerce Analytics, or the ' +
        'older reports if Analytics is off.',
      inputSchema: z.object({
        ...periodInput,
        compare: z
          .boolean()
          .default(true)
          .describe('Also fetch the previous period and show the change in %.'),
      }),
      outputSchema: z.object({
        period: z.object({ from: z.string(), to: z.string(), days: z.number() }),
        current: salesFiguresSchema,
        previous: salesFiguresSchema.optional(),
        change_percent: z
          .object({
            net_revenue: z.number().nullable(),
            orders: z.number().nullable(),
            average_order_value: z.number().nullable(),
          })
          .optional(),
        source: z.string(),
      }),
      annotations: { title: 'Sales summary', ...readOnly },
    },
    async ({ after, before, compare }) =>
      run(async () => {
        const period = resolvePeriod(after, before);
        const current = await salesFor(client, period);
        if (!compare) {
          return { period, current: current.figures, source: current.source };
        }
        const previous = await salesFor(client, previousPeriod(period));
        return {
          period,
          current: current.figures,
          previous: previous.figures,
          change_percent: {
            net_revenue: percentChange(current.figures.net_revenue, previous.figures.net_revenue),
            orders: percentChange(current.figures.orders, previous.figures.orders),
            average_order_value: percentChange(
              current.figures.average_order_value,
              previous.figures.average_order_value,
            ),
          },
          source: current.source,
        };
      }),
  );

  server.registerTool(
    'top_sellers',
    {
      title: 'Top sellers',
      description: 'Best-selling products for a period (default: the last 30 days), by items sold.',
      inputSchema: z.object({
        ...periodInput,
        limit: z.number().int().min(1).max(25).default(10),
      }),
      outputSchema: z.object({
        period: z.object({ from: z.string(), to: z.string(), days: z.number() }),
        products: z.array(
          z.object({
            product_id: z.number(),
            name: z.string(),
            sku: z.string().optional(),
            items_sold: z.number(),
            net_revenue: z.number().nullable(),
            orders: z.number().nullable(),
          }),
        ),
        source: z.string(),
      }),
      annotations: { title: 'Top sellers', ...readOnly },
    },
    async ({ after, before, limit }) =>
      run(async () => {
        const period = resolvePeriod(after, before);
        try {
          const { data } = await client.get<ProductsReportRow[]>('wc-analytics/reports/products', {
            after: `${period.from}T00:00:00`,
            before: `${period.to}T23:59:59`,
            orderby: 'items_sold',
            order: 'desc',
            per_page: limit,
            extended_info: true,
          });
          return {
            period,
            products: data.map((row) =>
              compact({
                product_id: row.product_id,
                name: row.extended_info?.name ?? `Product ${row.product_id}`,
                sku: row.extended_info?.sku || undefined,
                items_sold: row.items_sold,
                net_revenue: money(row.net_revenue),
                orders: row.orders_count,
              }),
            ),
            source: 'analytics',
          };
        } catch (error) {
          if (!analyticsUnavailable(error)) throw error;
        }
        const { data } = await client.get<{ name: string; product_id: number; quantity: number }[]>(
          'wc/v3/reports/top_sellers',
          { date_min: period.from, date_max: period.to },
        );
        return {
          period,
          products: data.slice(0, limit).map((row) => ({
            product_id: row.product_id,
            name: row.name,
            items_sold: row.quantity,
            net_revenue: null,
            orders: null,
          })),
          source: 'legacy-reports',
        };
      }),
  );

  server.registerTool(
    'low_stock_report',
    {
      title: 'Low stock report',
      description:
        "Products and variations that are low on stock by the store's own low-stock threshold, and " +
        'optionally those already out of stock. Only items with stock management switched on are included.',
      inputSchema: z.object({
        include_out_of_stock: z.boolean().default(true),
        limit: z.number().int().min(1).max(100).default(50),
      }),
      outputSchema: z.object({
        low_stock: z.array(
          z.object({
            id: z.number(),
            parent_id: z.number().nullable(),
            name: z.string(),
            sku: z.string().optional(),
            stock_quantity: z.number().nullable(),
            low_stock_threshold: z.number().nullable(),
          }),
        ),
        out_of_stock: z
          .array(
            z.object({
              id: z.number(),
              parent_id: z.number().nullable(),
              name: z.string(),
              sku: z.string().optional(),
            }),
          )
          .optional(),
        totals: z.object({ low_stock: z.number(), out_of_stock: z.number().nullable() }),
        source: z.string(),
      }),
      annotations: { title: 'Low stock report', ...readOnly },
    },
    async ({ include_out_of_stock, limit }) =>
      run(async () => {
        try {
          const low = await client.get<StockReportRow[]>('wc-analytics/reports/stock', {
            type: 'lowstock',
            per_page: limit,
            orderby: 'stock_quantity',
            order: 'asc',
          });
          const out = include_out_of_stock
            ? await client.get<StockReportRow[]>('wc-analytics/reports/stock', {
                type: 'outofstock',
                per_page: limit,
              })
            : undefined;
          return compact({
            low_stock: low.data.map((row) =>
              compact({
                id: row.id,
                parent_id: row.parent_id || null,
                name: row.name,
                sku: row.sku || undefined,
                stock_quantity: row.stock_quantity,
                low_stock_threshold: row.low_stock_amount ?? null,
              }),
            ),
            out_of_stock: out?.data.map((row) =>
              compact({
                id: row.id,
                parent_id: row.parent_id || null,
                name: row.name,
                sku: row.sku || undefined,
              }),
            ),
            totals: {
              low_stock: low.total ?? low.data.length,
              out_of_stock: out ? (out.total ?? out.data.length) : null,
            },
            source: 'analytics',
          });
        } catch (error) {
          if (!analyticsUnavailable(error)) throw error;
        }

        // Fallback: scan products that manage stock (simple products only; variations need Analytics).
        const threshold = await client
          .get<{ value?: string }>('wc/v3/settings/products/woocommerce_notify_low_stock_amount')
          .then((r) => Number(r.data.value ?? 2))
          .catch(() => 2);
        const scanned: WooProduct[] = [];
        for (let page = 1; page <= 5; page++) {
          const { data, totalPages } = await client.get<WooProduct[]>('wc/v3/products', {
            per_page: 100,
            page,
            status: 'publish',
            _fields: 'id,name,sku,manage_stock,stock_quantity,stock_status',
          });
          scanned.push(...data);
          if (!totalPages || page >= totalPages) break;
        }
        const managed = scanned.filter((p) => p.manage_stock && p.stock_quantity !== null);
        const low = managed.filter(
          (p) => (p.stock_quantity ?? 0) > 0 && (p.stock_quantity ?? 0) <= threshold,
        );
        const out = managed.filter((p) => (p.stock_quantity ?? 0) <= 0);
        return compact({
          low_stock: low.slice(0, limit).map((p) =>
            compact({
              id: p.id,
              parent_id: null,
              name: p.name,
              sku: p.sku || undefined,
              stock_quantity: p.stock_quantity,
              low_stock_threshold: threshold,
            }),
          ),
          out_of_stock: include_out_of_stock
            ? out
                .slice(0, limit)
                .map((p) =>
                  compact({ id: p.id, parent_id: null, name: p.name, sku: p.sku || undefined }),
                )
            : undefined,
          totals: { low_stock: low.length, out_of_stock: include_out_of_stock ? out.length : null },
          source: 'product-scan',
        });
      }),
  );
}
