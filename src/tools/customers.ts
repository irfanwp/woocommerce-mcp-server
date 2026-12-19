import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { maskEmail, maskName } from '../privacy/mask.js';
import type { WooCustomer } from '../woo/types.js';
import {
  compact,
  paging,
  pagingInput,
  pagingOutput,
  readOnly,
  run,
  type ToolDeps,
} from './shared.js';

const customerSummary = z.object({
  id: z.number(),
  name: z.string().optional(),
  email: z.string().optional(),
  city: z.string().optional(),
  country: z.string().optional(),
  is_paying_customer: z.boolean(),
  registered: z.string(),
});

export function registerCustomerTools(server: McpServer, { client, config }: ToolDeps): void {
  server.registerTool(
    'search_customers',
    {
      title: 'Search customers',
      description:
        'Find registered customers by name or email. Guest checkouts are not customers; find those with ' +
        'search_orders. Names and emails are masked unless the server runs with WOO_MCP_SHOW_PII=true.',
      inputSchema: z.object({
        search: z.string().trim().min(1).optional().describe('Part of a name or email.'),
        email: z.string().trim().min(3).optional().describe('Exact email address.'),
        orderby: z.enum(['registered_date', 'name', 'id']).default('registered_date'),
        order: z.enum(['asc', 'desc']).default('desc'),
        ...pagingInput(config.maxPerPage),
      }),
      outputSchema: z.object({ customers: z.array(customerSummary), paging: pagingOutput }),
      annotations: { title: 'Search customers', ...readOnly },
    },
    async (args) =>
      run(async () => {
        const { data, total, totalPages } = await client.get<WooCustomer[]>('wc/v3/customers', {
          search: args.search,
          email: args.email,
          role: 'customer',
          orderby: args.orderby,
          order: args.order,
          page: args.page,
          per_page: args.per_page,
        });
        const pii = config.showPii;
        return {
          customers: data.map((c) =>
            compact({
              id: c.id,
              name: pii
                ? `${c.first_name} ${c.last_name}`.trim() || undefined
                : maskName(c.first_name, c.last_name),
              email: pii ? c.email || undefined : maskEmail(c.email),
              city: c.billing?.city || undefined,
              country: c.billing?.country || undefined,
              is_paying_customer: c.is_paying_customer,
              registered: c.date_created,
            }),
          ),
          paging: paging(args.page, args.per_page, total, totalPages),
        };
      }),
  );
}
