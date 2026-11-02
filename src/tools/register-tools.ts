import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { greet } from '../lib/greeting.js';

export function registerTools(server: McpServer): void {
  server.registerTool(
    'greet',
    {
      description: 'Greet someone by name.',
      inputSchema: z.object({ name: z.string().min(1) }),
    },
    async ({ name }) => ({
      content: [{ type: 'text', text: greet(name) }],
    }),
  );
}