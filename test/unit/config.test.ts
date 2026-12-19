import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../src/config.js';

const base = {
  WOO_URL: 'https://shop.example.com/',
  WOO_CONSUMER_KEY: 'ck_x',
  WOO_CONSUMER_SECRET: 'cs_y',
};

describe('loadConfig', () => {
  it('reads a WooCommerce key and applies safe defaults', () => {
    const config = loadConfig(base);
    expect(config.storeUrl.href).toBe('https://shop.example.com/');
    expect(config.storeUrl.pathname).toBe('/');
    expect(config.auth).toEqual({ type: 'wc-key', consumerKey: 'ck_x', consumerSecret: 'cs_y' });
    expect(config.showPii).toBe(false);
    expect(config.timeoutMs).toBe(15_000);
    expect(config.maxPerPage).toBe(50);
  });

  it('keeps a sub-directory install path without the trailing slash', () => {
    const config = loadConfig({ ...base, WOO_URL: 'https://example.com/shop/' });
    expect(config.storeUrl.pathname).toBe('/shop');
  });

  it('accepts an application password instead of a key', () => {
    const config = loadConfig({
      WOO_URL: 'https://shop.example.com',
      WOO_USERNAME: 'manager',
      WOO_APP_PASSWORD: 'abcd efgh ijkl',
    });
    expect(config.auth).toEqual({
      type: 'app-password',
      username: 'manager',
      password: 'abcd efgh ijkl',
    });
  });

  it('refuses plain http for a remote store', () => {
    expect(() => loadConfig({ ...base, WOO_URL: 'http://shop.example.com' })).toThrow(/https/);
  });

  it('allows plain http for localhost', () => {
    expect(loadConfig({ ...base, WOO_URL: 'http://127.0.0.1:9400' }).storeUrl.port).toBe('9400');
    expect(loadConfig({ ...base, WOO_URL: 'http://localhost:8080' }).storeUrl.hostname).toBe(
      'localhost',
    );
  });

  it('explains missing or half-set credentials', () => {
    expect(() => loadConfig({ WOO_URL: 'https://a.example.com' })).toThrow(/No credentials/);
    expect(() => loadConfig({ WOO_URL: 'https://a.example.com', WOO_CONSUMER_KEY: 'ck' })).toThrow(
      /both WOO_CONSUMER_KEY and WOO_CONSUMER_SECRET/,
    );
  });

  it('rejects a missing or invalid URL', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(/WOO_URL is required \(your store address/);
    expect(() => loadConfig({ WOO_URL: '  ' })).toThrow(/WOO_URL is required/);
    expect(() => loadConfig({ ...base, WOO_URL: 'not a url' })).toThrow(/not a valid URL/);
    expect(() => loadConfig({ ...base, WOO_URL: 'ftp://example.com' })).toThrow(/https/);
  });

  it('reads the optional settings', () => {
    const config = loadConfig({
      ...base,
      WOO_MCP_SHOW_PII: 'true',
      WOO_MCP_TIMEOUT_MS: '5000',
      WOO_MCP_MAX_PER_PAGE: '20',
    });
    expect(config.showPii).toBe(true);
    expect(config.timeoutMs).toBe(5000);
    expect(config.maxPerPage).toBe(20);
  });

  it('rejects out-of-range numbers', () => {
    expect(() => loadConfig({ ...base, WOO_MCP_MAX_PER_PAGE: '500' })).toThrow(
      /WOO_MCP_MAX_PER_PAGE/,
    );
  });
});
