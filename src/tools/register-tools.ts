import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { PostgrestClient } from '../lib/yabe-api.js';
import { registerBountyTools } from './bounties.js';
import { registerBountyLeadTools } from './bounty-leads.js';
import { registerAdminChatTools } from './admin-chat.js';
import { SERVER_INSTRUCTIONS } from '../instructions.js';

export type ToolContext = {
  postgrest?: PostgrestClient;
  accessToken?: string;
  yabeApiBaseUrl?: string;
  // Supabase auth user id (token sub) of the caller.
  userId?: string;
};

export function registerTools(server: McpServer, context: ToolContext = {}): void {
  server.registerTool(
    'get_instructions',
    {
      description:
        'Get the Yabe Agent Hunter Instructions: goal, workflow, hunting sources, and communication rules. Read these before starting work.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => ({ content: [{ type: 'text', text: SERVER_INSTRUCTIONS }] }),
  );

  if (context.postgrest) {
    registerBountyTools(server, context.postgrest);
    if (context.userId) {
      registerAdminChatTools(server, context.postgrest, context.userId);
    }
  }
  if (context.accessToken) {
    registerBountyLeadTools(server, {
      accessToken: context.accessToken,
      ...(context.yabeApiBaseUrl ? { apiBaseUrl: context.yabeApiBaseUrl } : {}),
    });
  }
}