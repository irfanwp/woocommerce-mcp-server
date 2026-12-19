import { createHmac, randomBytes } from 'node:crypto';

export type StoreAuth =
  | { type: 'wc-key'; consumerKey: string; consumerSecret: string }
  | { type: 'app-password'; username: string; password: string };

/** Percent-encodes a string the way RFC 3986 (and PHP's rawurlencode) does. */
export function rfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export interface OAuth1SignatureInput {
  method: string;
  /** Request URL without the query string. */
  baseUrl: string;
  /** Every query/body/oauth parameter except oauth_signature. */
  params: Record<string, string>;
  consumerSecret: string;
  tokenSecret?: string;
  algorithm: 'HMAC-SHA1' | 'HMAC-SHA256';
}

/** Builds an OAuth 1.0a signature (RFC 5849 section 3.4). */
export function oauth1Signature(input: OAuth1SignatureInput): string {
  const pairs = Object.keys(input.params)
    .sort()
    .map((key) => `${rfc3986(key)}=${rfc3986(input.params[key] ?? '')}`);
  const baseString = [
    input.method.toUpperCase(),
    rfc3986(input.baseUrl),
    rfc3986(pairs.join('&')),
  ].join('&');
  const signingKey = `${rfc3986(input.consumerSecret)}&${rfc3986(input.tokenSecret ?? '')}`;
  const hash = input.algorithm === 'HMAC-SHA1' ? 'sha1' : 'sha256';
  return createHmac(hash, signingKey).update(baseString).digest('base64');
}

/**
 * Signs a WooCommerce REST request with one-legged OAuth 1.0a, which WooCommerce requires when the
 * store is served over plain http (local development). Returns a new URL with the oauth_* query
 * parameters added.
 */
export function signWooRequest(
  method: string,
  url: URL,
  consumerKey: string,
  consumerSecret: string,
  options: { timestamp?: number; nonce?: string } = {},
): URL {
  const signed = new URL(url);
  const params: Record<string, string> = {};
  signed.searchParams.forEach((value, key) => {
    params[key] = value;
  });
  params.oauth_consumer_key = consumerKey;
  params.oauth_nonce = options.nonce ?? randomBytes(16).toString('hex');
  params.oauth_signature_method = 'HMAC-SHA256';
  params.oauth_timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));

  const signature = oauth1Signature({
    method,
    baseUrl: `${signed.origin}${signed.pathname}`,
    params,
    consumerSecret,
    algorithm: 'HMAC-SHA256',
  });

  for (const key of [
    'oauth_consumer_key',
    'oauth_nonce',
    'oauth_signature_method',
    'oauth_timestamp',
  ] as const) {
    signed.searchParams.set(key, params[key] ?? '');
  }
  signed.searchParams.set('oauth_signature', signature);
  return signed;
}

export function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
}

/**
 * Applies the right authentication for the store:
 * - WooCommerce key over https: HTTP Basic auth.
 * - WooCommerce key over http (localhost only): OAuth 1.0a signed query string.
 * - WordPress application password: HTTP Basic auth.
 */
export function authorize(
  method: string,
  url: URL,
  auth: StoreAuth,
): { url: URL; headers: Record<string, string> } {
  if (auth.type === 'app-password') {
    return { url, headers: { Authorization: basicAuthHeader(auth.username, auth.password) } };
  }
  if (url.protocol === 'https:') {
    return {
      url,
      headers: { Authorization: basicAuthHeader(auth.consumerKey, auth.consumerSecret) },
    };
  }
  return { url: signWooRequest(method, url, auth.consumerKey, auth.consumerSecret), headers: {} };
}
