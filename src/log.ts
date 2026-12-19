import { SERVER_NAME } from './version.js';

/**
 * Minimal logger. Everything goes to stderr because stdout carries the MCP protocol: a single stray
 * console.log would corrupt the stream and the client would drop the connection.
 */
export const log = {
  info(message: string): void {
    console.error(`[${SERVER_NAME}] ${message}`);
  },
  warn(message: string): void {
    console.error(`[${SERVER_NAME}] warning: ${message}`);
  },
  error(message: string): void {
    console.error(`[${SERVER_NAME}] error: ${message}`);
  },
  debug(message: string): void {
    if (process.env.WOO_MCP_DEBUG === 'true') {
      console.error(`[${SERVER_NAME}] debug: ${message}`);
    }
  },
};
