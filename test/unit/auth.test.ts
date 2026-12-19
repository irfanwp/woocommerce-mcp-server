import { describe, expect, it } from 'vitest';
import {
  authorize,
  basicAuthHeader,
  oauth1Signature,
  rfc3986,
  signWooRequest,
} from '../../src/woo/auth.js';

describe('rfc3986', () => {
  it('encodes reserved characters the way PHP rawurlencode does', () => {
    expect(rfc3986('Hello Ladies + Gentlemen, a signed OAuth request!')).toBe(
      'Hello%20Ladies%20%2B%20Gentlemen%2C%20a%20signed%20OAuth%20request%21',
    );
    expect(rfc3986("(it's)*~")).toBe('%28it%27s%29%2A~');
  });
});

describe('oauth1Signature', () => {
  // The well-known worked example from Twitter's "Creating a signature" guide (HMAC-SHA1).
  it('matches the published OAuth 1.0a worked example', () => {
    const signature = oauth1Signature({
      method: 'POST',
      baseUrl: 'https://api.twitter.com/1.1/statuses/update.json',
      params: {
        status: 'Hello Ladies + Gentlemen, a signed OAuth request!',
        include_entities: 'true',
        oauth_consumer_key: 'xvz1evFS4wEEPTGEFPHBog',
        oauth_nonce: 'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg',
        oauth_signature_method: 'HMAC-SHA1',
        oauth_timestamp: '1318622958',
        oauth_token: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb',
        oauth_version: '1.0',
      },
      consumerSecret: 'kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw',
      tokenSecret: 'LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE',
      algorithm: 'HMAC-SHA1',
    });
    expect(signature).toBe('hCtSmYh+iHYCEqBWrE7C7hYmtUk=');
  });
});

describe('signWooRequest', () => {
  it('adds the oauth parameters and keeps the original query', () => {
    const url = new URL('http://127.0.0.1:9400/wp-json/wc/v3/products?per_page=5&search=mug');
    const signed = signWooRequest('GET', url, 'ck_test', 'cs_test', {
      timestamp: 1_700_000_000,
      nonce: 'abc123',
    });
    expect(signed.searchParams.get('per_page')).toBe('5');
    expect(signed.searchParams.get('search')).toBe('mug');
    expect(signed.searchParams.get('oauth_consumer_key')).toBe('ck_test');
    expect(signed.searchParams.get('oauth_signature_method')).toBe('HMAC-SHA256');
    expect(signed.searchParams.get('oauth_timestamp')).toBe('1700000000');
    expect(signed.searchParams.get('oauth_nonce')).toBe('abc123');

    const expected = oauth1Signature({
      method: 'GET',
      baseUrl: 'http://127.0.0.1:9400/wp-json/wc/v3/products',
      params: {
        per_page: '5',
        search: 'mug',
        oauth_consumer_key: 'ck_test',
        oauth_nonce: 'abc123',
        oauth_signature_method: 'HMAC-SHA256',
        oauth_timestamp: '1700000000',
      },
      consumerSecret: 'cs_test',
      algorithm: 'HMAC-SHA256',
    });
    expect(signed.searchParams.get('oauth_signature')).toBe(expected);
  });
});

describe('authorize', () => {
  const key = { type: 'wc-key', consumerKey: 'ck_a', consumerSecret: 'cs_b' } as const;

  it('uses Basic auth for a WooCommerce key over https', () => {
    const url = new URL('https://shop.example.com/wp-json/wc/v3/orders');
    const result = authorize('GET', url, key);
    expect(result.headers.Authorization).toBe(basicAuthHeader('ck_a', 'cs_b'));
    expect(result.url.search).toBe('');
  });

  it('signs the query string for a WooCommerce key over http', () => {
    const url = new URL('http://localhost:9400/wp-json/wc/v3/orders');
    const result = authorize('GET', url, key);
    expect(result.headers.Authorization).toBeUndefined();
    expect(result.url.searchParams.get('oauth_signature')).toBeTruthy();
  });

  it('uses Basic auth for an application password', () => {
    const url = new URL('http://localhost:9400/wp-json/wc/v3/orders');
    const result = authorize('GET', url, {
      type: 'app-password',
      username: 'shop-manager',
      password: 'abcd efgh',
    });
    expect(result.headers.Authorization).toBe(basicAuthHeader('shop-manager', 'abcd efgh'));
  });
});
