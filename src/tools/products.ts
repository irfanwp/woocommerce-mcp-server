import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { WooCategory, WooProduct, WooVariation } from '../woo/types.js';
import { WooError } from '../woo/errors.js';
import {
  compact,
  decodeEntities,
  money,
  paging,
  pagingInput,
  pagingOutput,
  plainText,
  readOnly,
  run,
  type ToolDeps,
} from './shared.js';

const STOCK_STATUSES = ['instock', 'outofstock', 'onbackorder'] as const;

const productSummary = z.object({
  id: z.number(),
  name: z.string(),
  sku: z.string().optional(),
  type: z.string(),
  status: z.string(),
  price: z.number().nullable(),
  regular_price: z.number().nullable(),
  sale_price: z.number().nullable(),
  on_sale: z.boolean(),
  stock_status: z.string(),
  stock_quantity: z.number().nullable(),
  categories: z.array(z.string()),
  total_sales: z.number(),
});

export function summarizeProduct(p: WooProduct): z.infer<typeof productSummary> {
  return compact({
    id: p.id,
    name: decodeEntities(p.name),
    sku: p.sku || undefined,
    type: p.type,
    status: p.status,
    price: money(p.price),
    regular_price: money(p.regular_price),
    sale_price: money(p.sale_price),
    on_sale: p.on_sale,
    stock_status: p.stock_status,
    stock_quantity: p.manage_stock ? p.stock_quantity : null,
    categories: (p.categories ?? []).map((c) => decodeEntities(c.name)),
    total_sales: Number(p.total_sales) || 0,
  });
}

function summarizeVariation(v: WooVariation) {
  return {
    id: v.id,
    sku: v.sku || undefined,
    attributes: Object.fromEntries(v.attributes.map((a) => [a.name, a.option])),
    price: money(v.price),
    on_sale: v.on_sale,
    stock_status: v.stock_status,
    stock_quantity: v.manage_stock === true ? v.stock_quantity : null,
  };
}

export function registerProductTools(server: McpServer, { client, config }: ToolDeps): void {
  server.registerTool(
    'search_products',
    {
      title: 'Search products',
      description:
        'Find products by text, SKU, category, stock status, sale status or price range. Returns a compact ' +
        'page of results; use get_product for full details of one product.',
      inputSchema: z.object({
        search: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Text to match in product names and descriptions.'),
        sku: z.string().trim().min(1).optional().describe('Exact SKU.'),
        category_id: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Category ID from list_categories.'),
        stock_status: z.enum(STOCK_STATUSES).optional(),
        on_sale: z.boolean().optional().describe('true for products currently on sale.'),
        min_price: z.number().nonnegative().optional(),
        max_price: z.number().nonnegative().optional(),
        status: z
          .enum(['publish', 'draft', 'pending', 'private', 'any'])
          .default('publish')
          .describe('Publication status. Defaults to published products.'),
        orderby: z.enum(['date', 'title', 'price', 'popularity', 'rating', 'id']).default('date'),
        order: z.enum(['asc', 'desc']).default('desc'),
        ...pagingInput(config.maxPerPage),
      }),
      outputSchema: z.object({ products: z.array(productSummary), paging: pagingOutput }),
      annotations: { title: 'Search products', ...readOnly },
    },
    async (args) =>
      run(async () => {
        const { data, total, totalPages } = await client.get<WooProduct[]>('wc/v3/products', {
          search: args.search,
          sku: args.sku,
          category: args.category_id,
          stock_status: args.stock_status,
          on_sale: args.on_sale,
          min_price: args.min_price,
          max_price: args.max_price,
          status: args.status,
          orderby: args.orderby,
          order: args.order,
          page: args.page,
          per_page: args.per_page,
        });
        return {
          products: data.map(summarizeProduct),
          paging: paging(args.page, args.per_page, total, totalPages),
        };
      }),
  );

  server.registerTool(
    'get_product',
    {
      title: 'Get product',
      description:
        'Full details of one product by ID or SKU: prices, stock, categories, attributes, description and, ' +
        'for variable products, every variation with its own stock.',
      inputSchema: z
        .object({
          id: z.number().int().positive().optional().describe('Product ID.'),
          sku: z.string().trim().min(1).optional().describe('Product or variation SKU.'),
        })
        .refine((v) => v.id !== undefined || v.sku !== undefined, 'Give either id or sku.'),
      outputSchema: z.object({
        product: productSummary.extend({
          short_description: z.string().optional(),
          description: z.string().optional(),
          attributes: z.array(z.object({ name: z.string(), options: z.array(z.string()) })),
          variations: z.array(
            z.object({
              id: z.number(),
              sku: z.string().optional(),
              attributes: z.record(z.string(), z.string()),
              price: z.number().nullable(),
              on_sale: z.boolean(),
              stock_status: z.string(),
              stock_quantity: z.number().nullable(),
            }),
          ),
          date_created: z.string().optional(),
          date_modified: z.string().optional(),
          permalink: z.string().optional(),
        }),
      }),
      annotations: { title: 'Get product', ...readOnly },
    },
    async ({ id, sku }) =>
      run(async () => {
        let product: WooProduct;
        if (id !== undefined) {
          product = (await client.get<WooProduct>(`wc/v3/products/${id}`)).data;
        } else {
          const found = (await client.get<WooProduct[]>('wc/v3/products', { sku, status: 'any' }))
            .data;
          if (!found[0]) {
            throw new WooError(`No product has the SKU "${sku}".`, 404, 'not_found', false);
          }
          product = found[0];
        }

        const variations =
          product.type === 'variable'
            ? (
                await client.get<WooVariation[]>(`wc/v3/products/${product.id}/variations`, {
                  per_page: 100,
                })
              ).data.map(summarizeVariation)
            : [];

        return {
          product: compact({
            ...summarizeProduct(product),
            short_description: plainText(product.short_description, 300),
            description: plainText(product.description, 1000),
            attributes: (product.attributes ?? []).map((a) => ({
              name: a.name,
              options: a.options,
            })),
            variations,
            date_created: product.date_created,
            date_modified: product.date_modified,
            permalink: product.permalink,
          }),
        };
      }),
  );

  server.registerTool(
    'list_categories',
    {
      title: 'List categories',
      description: 'Product categories with their IDs, parent category and product counts.',
      inputSchema: z.object({
        hide_empty: z
          .boolean()
          .default(false)
          .describe('true to skip categories with no products.'),
        ...pagingInput(100, 100),
      }),
      outputSchema: z.object({
        categories: z.array(
          z.object({
            id: z.number(),
            name: z.string(),
            parent_id: z.number().nullable(),
            product_count: z.number(),
          }),
        ),
        paging: pagingOutput,
      }),
      annotations: { title: 'List categories', ...readOnly },
    },
    async ({ hide_empty, page, per_page }) =>
      run(async () => {
        const { data, total, totalPages } = await client.get<WooCategory[]>(
          'wc/v3/products/categories',
          {
            hide_empty,
            page,
            per_page,
            orderby: 'name',
          },
        );
        return {
          categories: data.map((c) => ({
            id: c.id,
            name: decodeEntities(c.name),
            parent_id: c.parent || null,
            product_count: c.count,
          })),
          paging: paging(page, per_page, total, totalPages),
        };
      }),
  );
}
