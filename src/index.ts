#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { ConfigError, loadConfig, type Config } from './config.js';
import { log } from './log.js';
import { createServer } from './server.js';
import { SERVER_VERSION } from './version.js';

let config: Config;
try {
  config = loadConfig();
} catch (error) {
  if (error instanceof ConfigError) {
    log.error(error.message);
    process.exit(1);
  }
  throw error;
}

log.info(
  `v${SERVER_VERSION} connecting to ${config.storeUrl.origin} (read-only` +
    `${config.showPii ? ', customer details NOT masked' : ', customer details masked'})`,
);

serveStdio(() => createServer(config));
