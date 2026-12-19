import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { formatAddress, maskName, scrubText } from '../privacy/mask.js';
import type { WooOrder, WooOrderNote } from '../woo/types.js';
import {
  compact,
  dateInput,
  money,
  paging,
  pagingInput,
  pagingOutput,
  plainText,
  readOnly,
  run,
  toWooDate,
  type ToolDeps,
} from './shared.js';

export const ORDER_STATUSES = [
  'pending',
  'processing',
  'on-hold',
  'completed',
  'cancelled',
  'refunded',
  'failed',
  'checkout-draft',
] as const;

const addressOutput = z
  .object({
    name: z.string().optional(),
    company: z.string().optional(),
    address: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    postcode: z.string().optional(),
    country: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
  })
  .optional();

const orderSummary = z.object({
  id: z.number(),
  number: z.string(),
  status: z.string(),
  date_created: z.string(),
  total: z.number().nullable(),
  currency: z.string(),
  items: z.number(),
  customer: z.string().optional(),
  customer_id: z.number().nullable(),
  location: z.string().optional(),
  payment_method: z.string().optional(),
});

function summarizeOrder(o: WooOrder, showPii: boolean): z.infer<typeof orderSummary> {
  const name = showPii
    ? `${o.billing?.first_name ?? ''} ${o.billing?.last_name ?? ''}`.trim()
    : maskName(o.billing?.first_name, o.billing?.last_name);
  const location = [o.billing?.city, o.billing?.country].filter(Boolean).join(', ');
  return compact({
    id: o.id,
    number: o.number,
    status: o.status,
    date_created: o.date_created,
    total: money(o.total),
    currency: o.currency,
    items: o.line_items.reduce((sum, item) => sum + item.quantity, 0),
    customer: name || undefined,
    customer_id: o.customer_id || null,
    location: location || undefined,
    payment_method: o.payment_method_title || undefined,
  });
}

export function registerOrderTools(server: McpServer, { client, config }: ToolDeps): void {
  server.registerTool(
    'search_orders',
    {
      title: 'Search orders',
      description:
        'Find orders by status, date range, customer or text (order number, name or email). Customer ' +
        'details are masked unless the server runs with WOO_MCP_SHOW_PII=true. Use get_order for line ' +
        'items and notes.',
      inputSchema: z.object({
        status: z
          .array(z.enum(ORDER_STATUSES))
          .min(1)
          .optional()
          .describe('One or more statuses. Leave out for all statuses.'),
        after: dateInput
          .optional()
          .describe('Only orders created on or after this date (store time).'),
        before: dateInput
          .optional()
          .describe('Only orders created on or before this date (store time).'),
        customer_id: z.number().int().positive().optional().describe('Registered customer ID.'),
        product_id: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Only orders containing this product.'),
        search: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Order number, customer name or email.'),
        orderby: z.enum(['date', 'id', 'modified']).default('date'),
        order: z.enum(['asc', 'desc']).default('desc'),
        ...pagingInput(config.maxPerPage),
      }),
      outputSchema: z.object({ orders: z.array(orderSummary), paging: pagingOutput }),
      annotations: { title: 'Search orders', ...readOnly },
    },
    async (args) =>
      run(async () => {
        const { data, total, totalPages } = await client.get<WooOrder[]>('wc/v3/orders', {
          status: args.status ?? 'any',
          after: toWooDate(args.after, false),
          before: toWooDate(args.before, true),
          customer: args.customer_id,
          product: args.product_id,
          search: args.search,
          orderby: args.orderby,
          order: args.order,
          page: args.page,
          per_page: args.per_page,
        });
        return {
          orders: data.map((o) => summarizeOrder(o, config.showPii)),
          paging: paging(args.page, args.per_page, total, totalPages),
        };
      }),
  );

  server.registerTool(
    'get_order',
    {
      title: 'Get order',
      description:
        'Full details of one order: status, dates, totals, line items, billing and shipping location, ' +
        'payment method, the customer note and the order notes. Contact details are masked by default.',
      inputSchema: z.object({ id: z.number().int().positive().describe('Order ID.') }),
      outputSchema: z.object({
        order: z.object({
          id: z.number(),
          number: z.string(),
          status: z.string(),
          currency: z.string(),
          date_created: z.string(),
          date_paid: z.string().nullable(),
          date_completed: z.string().nullable(),
          totals: z.object({
            subtotal: z.number(),
            discount: z.number().nullable(),
            shipping: z.number().nullable(),
            tax: z.number().nullable(),
            total: z.number().nullable(),
          }),
          payment_method: z.string().optional(),
          customer_id: z.number().nullable(),
          customer_note: z.string().optional(),
          billing: addressOutput,
          shipping: addressOutput,
          line_items: z.array(
            z.object({
              product_id: z.number(),
              variation_id: z.number().nullable(),
              name: z.string(),
              sku: z.string().optional(),
              quantity: z.number(),
              total: z.number().nullable(),
            }),
          ),
          notes: z.array(
            z.object({
              date: z.string(),
              note: z.string(),
              visible_to_customer: z.boolean(),
              author: z.string(),
            }),
          ),
        }),
      }),
      annotations: { title: 'Get order', ...readOnly },
    },
    async ({ id }) =>
      run(async () => {
        const [{ data: order }, { data: notes }] = await Promise.all([
          client.get<WooOrder>(`wc/v3/orders/${id}`),
          client.get<WooOrderNote[]>(`wc/v3/orders/${id}/notes`, { type: 'any' }),
        ]);
        const pii = config.showPii;
        const scrub = (text: string) => (pii ? text : scrubText(text));
        const shipping = formatAddress(order.shipping, pii);
        if (shipping && !pii) {
          delete shipping.email;
          delete shipping.phone;
        }

        return {
          order: compact({
            id: order.id,
            number: order.number,
            status: order.status,
            currency: order.currency,
            date_created: order.date_created,
            date_paid: order.date_paid,
            date_completed: order.date_completed,
            totals: {
              subtotal: order.line_items.reduce(
                (sum, item) => sum + (money(item.subtotal) ?? 0),
                0,
              ),
              discount: money(order.discount_total),
              shipping: money(order.shipping_total),
              tax: money(order.total_tax),
              total: money(order.total),
            },
            payment_method: order.payment_method_title || undefined,
            customer_id: order.customer_id || null,
            customer_note: order.customer_note
              ? scrub(plainText(order.customer_note, 500) ?? '')
              : undefined,
            billing: formatAddress(order.billing, pii),
            shipping,
            line_items: order.line_items.map((item) =>
              compact({
                product_id: item.product_id,
                variation_id: item.variation_id || null,
                name: item.name,
                sku: item.sku || undefined,
                quantity: item.quantity,
                total: money(item.total),
              }),
            ),
            notes: notes.map((n) => ({
              date: n.date_created,
              note: scrub(plainText(n.note, 500) ?? ''),
              visible_to_customer: n.customer_note,
              author: n.author,
            })),
          }),
        };
      }),
  );
}
