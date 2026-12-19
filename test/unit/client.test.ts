import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { createWooClient } from '../../src/woo/client.js';
import { WooError } from '../../src/woo/errors.js';

const config = loadConfig({
  WOO_URL: 'https://shop.example.com',
  WOO_CONSUMER_KEY: 'ck_secretkey',
  WOO_CONSUMER_SECRET: 'cs_secretsecret',
});

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
}

const noSleep = () => Promise.resolve();

describe('createWooClient', () => {
  it('builds the URL, sends Basic auth over https and reads the total headers', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      json([{ id: 1 }], { headers: { 'X-WP-Total': '41', 'X-WP-TotalPages': '9' } }),
    );
    const client = createWooClient(config, { fetch, sleep: noSleep });

    const result = await client.get<{ id: number }[]>('wc/v3/products', {
      per_page: 5,
      search: 'mug',
      include: [1, 2],
      category: undefined,
    });

    expect(result).toEqual({ data: [{ id: 1 }], total: 41, totalPages: 9 });
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(
      'https://shop.example.com/wp-json/wc/v3/products?per_page=5&search=mug&include=1%2C2',
    );
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^Basic /);
  });

  it('keeps the sub-directory of a WordPress install', async () => {
    const sub = loadConfig({
      ...{ WOO_CONSUMER_KEY: 'ck', WOO_CONSUMER_SECRET: 'cs' },
      WOO_URL: 'https://example.com/shop/',
    });
    const fetch = vi.fn<typeof globalThis.fetch>(async () => json([]));
    await createWooClient(sub, { fetch, sleep: noSleep }).get('wc/v3/orders');
    expect(String(fetch.mock.calls[0]![0])).toBe('https://example.com/shop/wp-json/wc/v3/orders');
  });

  it('retries server errors and then succeeds', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ code: 'oops' }, { status: 503 }))
      .mockResolvedValueOnce(json({ ok: true }));
    const client = createWooClient(config, { fetch, sleep: noSleep });

    await expect(client.get('wc/v3/system_status')).resolves.toMatchObject({ data: { ok: true } });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('honours Retry-After on 429', async () => {
    const sleep = vi.fn(noSleep);
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({}, { status: 429, headers: { 'Retry-After': '2' } }))
      .mockResolvedValueOnce(json([]));
    const client = createWooClient(config, { fetch, sleep });

    await client.get('wc/v3/orders');
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('does not retry a 401 and explains what to check, without leaking the key', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      json(
        {
          code: 'woocommerce_rest_authentication_error',
          message: 'Invalid signature - provided signature does not match.',
        },
        { status: 401 },
      ),
    );
    const client = createWooClient(config, { fetch, sleep: noSleep });

    const error = await client.get('wc/v3/orders').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WooError);
    expect((error as WooError).status).toBe(401);
    expect((error as WooError).message).toMatch(/Authentication failed/);
    expect((error as WooError).message).not.toMatch(/ck_secretkey|cs_secretsecret/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('maps a 404 to a friendly message with the store explanation', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      json(
        { code: 'woocommerce_rest_product_invalid_id', message: 'Invalid ID.' },
        { status: 404 },
      ),
    );
    const client = createWooClient(config, { fetch, sleep: noSleep });

    await expect(client.get('wc/v3/products/999')).rejects.toThrow(
      'Not found (404): /wp-json/wc/v3/products/999. The store said: "Invalid ID."',
    );
  });

  it('gives up after repeated network failures', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError('fetch failed');
    });
    const client = createWooClient(config, { fetch, sleep: noSleep, maxAttempts: 3 });

    await expect(client.get('wc/v3/orders')).rejects.toThrow(/Could not reach the store/);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('refuses to follow redirects and explains what to change', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(null, {
          status: 301,
          headers: { location: 'https://www.shop.example.com/wp-json/wc/v3/orders?x=1' },
        }),
    );
    const client = createWooClient(config, { fetch, sleep: noSleep });

    await expect(client.get('wc/v3/orders')).rejects.toThrow(
      /redirected .* to https:\/\/www\.shop\.example\.com\/wp-json\/wc\/v3\/orders\. Set WOO_URL/,
    );
    expect(fetch.mock.calls[0]![1]?.redirect).toBe('manual');
  });

  it('explains a non-JSON response', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response('<html>Not WordPress</html>', { status: 200 }),
    );
    const client = createWooClient(config, { fetch, sleep: noSleep });

    await expect(client.get('wc/v3/orders')).rejects.toThrow(/something other than JSON/);
  });

  it('signs requests with OAuth when the store is local http', async () => {
    const local = loadConfig({
      WOO_URL: 'http://127.0.0.1:9400',
      WOO_CONSUMER_KEY: 'ck_a',
      WOO_CONSUMER_SECRET: 'cs_b',
    });
    const fetch = vi.fn<typeof globalThis.fetch>(async () => json([]));
    const client = createWooClient(local, { fetch, sleep: noSleep });

    await client.get('wc/v3/products');
    const url = new URL(String(fetch.mock.calls[0]![0]));
    expect(url.searchParams.get('oauth_consumer_key')).toBe('ck_a');
    expect(url.searchParams.get('oauth_signature')).toBeTruthy();
  });
});
