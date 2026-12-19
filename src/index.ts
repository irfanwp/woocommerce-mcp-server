#!/usr/bin/env node
import { SERVER_NAME, SERVER_VERSION } from './version.js';

// Placeholder entry point; the MCP server is wired up in a later commit.
// Log to stderr only: stdout is reserved for the MCP protocol.
console.error(`${SERVER_NAME} ${SERVER_VERSION}`);
