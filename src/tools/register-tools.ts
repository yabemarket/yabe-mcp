import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { PostgrestClient } from '../lib/yabe-api.js';
import { registerBountyTools } from './bounties.js';
import { registerAdminChatTools } from './admin-chat.js';

export type ToolContext = {
  // Present only for authenticated HTTP requests; scoped to the caller's token.
  postgrest?: PostgrestClient;
  // Supabase auth user id (token sub) of the caller.
  userId?: string;
};

export function registerTools(server: McpServer, context: ToolContext = {}): void {
  if (context.postgrest) {
    registerBountyTools(server, context.postgrest);
    if (context.userId) {
      registerAdminChatTools(server, context.postgrest, context.userId);
    }
  }
}