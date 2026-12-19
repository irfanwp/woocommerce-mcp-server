import * as z from 'zod/v4';
import type { Config } from '../config.js';
import { log } from '../log.js';
import type { WooClient } from '../woo/client.js';
import { WooError } from '../woo/errors.js';

export interface ToolDeps {
  client: WooClient;
  config: Config;
}

export interface ToolResult {
  [key: string]: unknown;
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

/** Wraps data as both structured content and compact JSON text (for clients without structured output). */
export function ok(data: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
}

/** A failed tool call the model can read and act on, instead of a protocol error. */
export function fail(error: unknown): ToolResult {
  let message: string;
  if (error instanceof WooError) {
    message = error.message;
  } else {
    message = `Unexpected error: ${error instanceof Error ? error.message : String(error)}`;
    log.error(message);
  }
  return { content: [{ type: 'text', text: message }], isError: true };
}

/** Runs a tool body and converts thrown errors into readable tool errors. */
export async function run(body: () => Promise<Record<string, unknown>>): Promise<ToolResult> {
  try {
    return ok(await body());
  } catch (error) {
    return fail(error);
  }
}

export const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/* ----------------------------------------------------------------------------- input helpers */

/** Accepts 2026-12-01 or a full ISO 8601 date-time. */
export const dateInput = z
  .string()
  .trim()
  .refine(
    (value) => !Number.isNaN(Date.parse(value)),
    'Use a date like 2026-12-01 or 2026-12-01T09:30:00',
  );

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** WooCommerce wants ISO 8601 without a timezone for after/before (store local time). */
export function toWooDate(value: string | undefined, endOfDay: boolean): string | undefined {
  if (!value) return undefined;
  if (DATE_ONLY.test(value)) return `${value}T${endOfDay ? '23:59:59' : '00:00:00'}`;
  return value.replace(/Z$|[+-]\d{2}:\d{2}$/, '').slice(0, 19);
}

export function pagingInput(maxPerPage: number, defaultPerPage = 10) {
  return {
    page: z.number().int().min(1).default(1).describe('Page number, starting at 1.'),
    per_page: z
      .number()
      .int()
      .min(1)
      .max(maxPerPage)
      .default(Math.min(defaultPerPage, maxPerPage))
      .describe(`Results per page (1 to ${maxPerPage}).`),
  };
}

export function paging(
  page: number,
  perPage: number,
  total: number | undefined,
  totalPages: number | undefined,
) {
  return {
    page,
    per_page: perPage,
    total: total ?? null,
    total_pages: totalPages ?? null,
    next_page: totalPages !== undefined && page < totalPages ? page + 1 : null,
  };
}

export const pagingOutput = z.object({
  page: z.number(),
  per_page: z.number(),
  total: z.number().nullable(),
  total_pages: z.number().nullable(),
  next_page: z.number().nullable(),
});

/* ----------------------------------------------------------------------------- output helpers */

/** Decodes the HTML entities WordPress commonly puts in names, e.g. "Home &amp; Kitchen". */
export function decodeEntities(text: string): string {
  return text
    .replace(/&amp;|&#0?38;/g, '&')
    .replace(/&quot;|&#0?34;/g, '"')
    .replace(/&#0?39;|&#8217;|&rsquo;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&nbsp;/g, ' ');
}

/** Strips HTML and squeezes whitespace; long text is cut to keep answers small. */
export function plainText(html: string | undefined | null, maxLength = 600): string | undefined {
  if (!html) return undefined;
  const text = decodeEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return undefined;
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/** Turns "12.50" / "" into 12.5 / null. WooCommerce sends money as strings. */
export function money(value: string | number | undefined | null): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** Drops undefined values so structured output stays compact. */
export function compact<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}
