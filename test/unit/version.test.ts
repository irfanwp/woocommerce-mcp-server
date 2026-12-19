import { describe, expect, it } from 'vitest';
import { SERVER_NAME, SERVER_VERSION } from '../../src/version.js';

describe('version', () => {
  it('matches package.json', async () => {
    const pkg = (await import('../../package.json', { with: { type: 'json' } })).default;
    expect(SERVER_VERSION).toBe(pkg.version);
    expect(SERVER_NAME).toBe('woocommerce-mcp-server');
  });
});
