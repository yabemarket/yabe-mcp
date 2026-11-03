import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { PostgrestClient } from '../lib/yabe-api.js';
import { registerBountyTools } from './bounties.js';

export type ToolContext = {
  // Present only for authenticated HTTP requests; scoped to the caller's token.
  postgrest?: PostgrestClient;
};

export function registerTools(server: McpServer, context: ToolContext = {}): void {
  if (context.postgrest) {
    registerBountyTools(server, context.postgrest);
  }
}