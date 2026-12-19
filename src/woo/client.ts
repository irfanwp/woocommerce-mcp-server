import type { Config } from '../config.js';
import { log } from '../log.js';
import { SERVER_NAME, SERVER_VERSION } from '../version.js';
import { authorize } from './auth.js';
import { WooError, errorFromResponse } from './errors.js';

export type QueryValue = string | number | boolean | undefined | null | (string | number)[];
export type Query = Record<string, QueryValue>;

export interface WooResponse<T> {
  data: T;
  /** From the X-WP-Total header, when the endpoint is a list. */
  total?: number;
  /** From the X-WP-TotalPages header, when the endpoint is a list. */
  totalPages?: number;
}

export interface WooClient {
  /** GET a REST route such as "wc/v3/products". */
  get<T>(route: string, query?: Query): Promise<WooResponse<T>>;
}

export interface ClientDeps {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Requests allowed in a burst before the rate limit starts spacing them out. */
  burst?: number;
  /** Requests per second allowed once the burst is used. */
  ratePerSecond?: number;
  maxAttempts?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Simple token bucket so a looping AI can't hammer the store. */
class RateLimiter {
  private tokens: number;
  private last = Date.now();

  constructor(
    private readonly capacity: number,
    private readonly perSecond: number,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {
    this.tokens = capacity;
  }

  async take(): Promise<void> {
    for (;;) {
      const now = Date.now();
      this.tokens = Math.min(
        this.capacity,
        this.tokens + ((now - this.last) / 1000) * this.perSecond,
      );
      this.last = now;
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      await this.sleep(Math.ceil(((1 - this.tokens) / this.perSecond) * 1000));
    }
  }
}

function buildUrl(storeUrl: URL, route: string, query: Query): URL {
  const basePath = storeUrl.pathname.replace(/\/+$/, '');
  const url = new URL(`${basePath}/wp-json/${route.replace(/^\/+/, '')}`, storeUrl.origin);
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  return url;
}

function headerNumber(headers: Headers, name: string): number | undefined {
  const raw = headers.get(name);
  if (raw === null) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function retryDelayMs(attempt: number, retryAfter: string | null): number {
  const seconds = retryAfter === null ? NaN : Number(retryAfter);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 10_000);
  return Math.min(500 * 2 ** (attempt - 1), 4_000) + Math.floor(Math.random() * 250);
}

export function createWooClient(config: Config, deps: ClientDeps = {}): WooClient {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  const limiter = new RateLimiter(deps.burst ?? 10, deps.ratePerSecond ?? 5, sleep);
  const maxAttempts = deps.maxAttempts ?? 3;

  return {
    async get<T>(route: string, query: Query = {}): Promise<WooResponse<T>> {
      const path = `/wp-json/${route.replace(/^\/+/, '')}`;

      for (let attempt = 1; ; attempt++) {
        await limiter.take();
        // Sign on every attempt: OAuth nonces must not be reused.
        const { url, headers } = authorize(
          'GET',
          buildUrl(config.storeUrl, route, query),
          config.auth,
        );

        let response: Response;
        try {
          response = await doFetch(url, {
            method: 'GET',
            headers: {
              ...headers,
              Accept: 'application/json',
              'User-Agent': `${SERVER_NAME}/${SERVER_VERSION}`,
            },
            signal: AbortSignal.timeout(config.timeoutMs),
            // Never follow redirects: they could carry credentials to another address.
            redirect: 'manual',
          });
        } catch (error) {
          const timedOut = error instanceof Error && error.name === 'TimeoutError';
          const message = timedOut
            ? `The store did not answer within ${config.timeoutMs} ms (${path}).`
            : `Could not reach the store at ${config.storeUrl.origin}. Check WOO_URL and your network.`;
          if (attempt < maxAttempts) {
            log.debug(`${message} Retrying (attempt ${attempt + 1}/${maxAttempts}).`);
            await sleep(retryDelayMs(attempt, null));
            continue;
          }
          throw new WooError(message, undefined, timedOut ? 'timeout' : 'network_error', true);
        }

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location') ?? 'another address';
          throw new WooError(
            `The store redirected ${path} (${response.status}) to ${location.split('?')[0]}. Set WOO_URL ` +
              'to the address the store really uses (for example with https:// or www.).',
            response.status,
            'redirect',
            false,
          );
        }

        const text = await response.text();
        let body: unknown;
        try {
          body = text.length > 0 ? JSON.parse(text) : null;
        } catch {
          body = undefined;
        }

        if (!response.ok) {
          const error = errorFromResponse(response.status, path, body);
          if (error.retryable && attempt < maxAttempts) {
            const delay = retryDelayMs(attempt, response.headers.get('retry-after'));
            log.debug(`${error.message} Retrying in ${delay} ms.`);
            await sleep(delay);
            continue;
          }
          throw error;
        }

        if (body === undefined) {
          throw new WooError(
            `The store returned something other than JSON for ${path}. Check that WOO_URL points at ` +
              'a WordPress site with pretty permalinks and the REST API enabled.',
            response.status,
            'invalid_json',
            false,
          );
        }

        return {
          data: body as T,
          total: headerNumber(response.headers, 'x-wp-total'),
          totalPages: headerNumber(response.headers, 'x-wp-totalpages'),
        };
      }
    },
  };
}
