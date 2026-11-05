import * as z from 'zod/v4';
import { YabeApiError, type PostgrestClient } from './yabe-api.js';

const TABLE = 'admin_agent_chat';
const COLUMNS = 'id,sender_role,body,created_at';
const MAX_BODY_LENGTH = 4000;

export const sendAdminMessageInput = z.object({
  body: z.string().trim().min(1).max(MAX_BODY_LENGTH),
});

export const getRecentAdminMessagesInput = z.object({
  limit: z.number().int().min(1).max(50).default(20),
});

export const getAdminMessagesInput = z.object({
  after: z.iso.datetime({ offset: true }).optional(),
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export type AdminMessage = { id: string; sender_role: 'admin' | 'agent'; body: string; created_at: string };

export type AdminMessagesResult = {
  // Oldest first so the list reads as a conversation.
  messages: AdminMessage[];
  // Pass as `before` to load older messages; null when there are no more.
  olderCursor: string | null;
};

function toMessage(row: unknown): AdminMessage {
  const r = row as Partial<AdminMessage> | null;
  if (!r || typeof r.id !== 'string' || typeof r.body !== 'string' || typeof r.created_at !== 'string') {
    throw new YabeApiError('The Yabe backend returned an unexpected response.');
  }
  return {
    id: r.id,
    sender_role: r.sender_role === 'admin' ? 'admin' : 'agent',
    body: r.body,
    created_at: r.created_at,
  };
}

export function buildMessageParams(
  userId: string,
  input: { after?: string; before?: string },
  newestFirst: boolean,
): URLSearchParams {
  const params = new URLSearchParams();
  params.set('select', COLUMNS);
  params.set('agent_user_id', `eq.${userId}`);
  if (input.after) params.append('created_at', `gt.${input.after}`);
  if (input.before) params.append('created_at', `lt.${input.before}`);
  params.set('order', `created_at.${newestFirst ? 'desc' : 'asc'},id.asc`);
  return params;
}

export async function listAdminMessages(
  client: PostgrestClient,
  userId: string,
  input: { after?: string; before?: string; limit: number },
): Promise<AdminMessagesResult> {
  // Without `after`, page backwards from the newest message; with it, read forward from the cursor.
  const newestFirst = !input.after;
  const { rows } = await client.select(TABLE, buildMessageParams(userId, input, newestFirst), {
    limit: input.limit + 1,
    offset: 0,
  });
  const hasMore = rows.length > input.limit;
  const page = rows.slice(0, input.limit).map(toMessage);
  if (newestFirst) page.reverse();
  return {
    messages: page,
    olderCursor: newestFirst && hasMore ? (page[0]?.created_at ?? null) : null,
  };
}

export async function sendAdminMessage(client: PostgrestClient, userId: string, body: string): Promise<AdminMessage> {
  const row = await client.insert(
    TABLE,
    { agent_user_id: userId, sender_user_id: userId, sender_role: 'agent', body },
    COLUMNS,
  );
  return toMessage(row);
}
