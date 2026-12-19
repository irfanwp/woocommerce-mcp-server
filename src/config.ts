import * as z from 'zod/v4';
import type { StoreAuth } from './woo/auth.js';

export interface Config {
  /** Store address without a trailing slash, e.g. https://shop.example.com */
  storeUrl: URL;
  auth: StoreAuth;
  /** When false (the default), customer emails, phones, surnames and street addresses are masked. */
  showPii: boolean;
  timeoutMs: number;
  maxPerPage: number;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

const flag = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .transform((value) => value === 'true' || value === '1' || value === 'yes');

const WOO_URL_REQUIRED = 'WOO_URL is required (your store address, e.g. https://shop.example.com)';

const EnvSchema = z.object({
  WOO_URL: z.string({ error: WOO_URL_REQUIRED }).trim().min(1, WOO_URL_REQUIRED),
  WOO_CONSUMER_KEY: z.string().trim().optional(),
  WOO_CONSUMER_SECRET: z.string().trim().optional(),
  WOO_USERNAME: z.string().trim().optional(),
  WOO_APP_PASSWORD: z.string().trim().optional(),
  WOO_MCP_SHOW_PII: flag,
  WOO_MCP_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(15_000),
  WOO_MCP_MAX_PER_PAGE: z.coerce.number().int().min(1).max(100).default(50),
});

function parseStoreUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`WOO_URL is not a valid URL: "${raw}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ConfigError('WOO_URL must start with https://');
  }
  if (url.protocol === 'http:' && !LOCAL_HOSTS.has(url.hostname)) {
    throw new ConfigError(
      'WOO_URL must use https:// so the API key is never sent in clear text. ' +
        'Plain http:// is only allowed for localhost / 127.0.0.1.',
    );
  }
  if (url.username || url.password) {
    throw new ConfigError('WOO_URL must not contain a username or password.');
  }
  url.search = '';
  url.hash = '';
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url;
}

function parseAuth(env: z.infer<typeof EnvSchema>): StoreAuth {
  const { WOO_CONSUMER_KEY: key, WOO_CONSUMER_SECRET: secret } = env;
  const { WOO_USERNAME: username, WOO_APP_PASSWORD: password } = env;

  if (key || secret) {
    if (!key || !secret) {
      throw new ConfigError('Set both WOO_CONSUMER_KEY and WOO_CONSUMER_SECRET.');
    }
    return { type: 'wc-key', consumerKey: key, consumerSecret: secret };
  }
  if (username || password) {
    if (!username || !password) {
      throw new ConfigError('Set both WOO_USERNAME and WOO_APP_PASSWORD.');
    }
    return { type: 'app-password', username, password };
  }
  throw new ConfigError(
    'No credentials found. Set WOO_CONSUMER_KEY and WOO_CONSUMER_SECRET (a WooCommerce REST API key ' +
      'with Read permission), or WOO_USERNAME and WOO_APP_PASSWORD.',
  );
}

/** Reads and checks the settings. Throws ConfigError with a message meant for humans. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join('.') ?? 'settings';
    throw new ConfigError(`Invalid ${field}: ${issue?.message ?? 'unknown problem'}`);
  }
  return {
    storeUrl: parseStoreUrl(parsed.data.WOO_URL),
    auth: parseAuth(parsed.data),
    showPii: parsed.data.WOO_MCP_SHOW_PII,
    timeoutMs: parsed.data.WOO_MCP_TIMEOUT_MS,
    maxPerPage: parsed.data.WOO_MCP_MAX_PER_PAGE,
  };
}
