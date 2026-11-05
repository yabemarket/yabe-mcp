import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMessageParams,
  getAdminMessagesInput,
  listAdminMessages,
  sendAdminMessage,
  sendAdminMessageInput,
} from './admin-chat.js';
import type { PostgrestClient } from './yabe-api.js';

const row = (n: number) => ({ id: `id-${n}`, sender_role: 'admin', body: `m${n}`, created_at: `2026-11-0${n}T00:00:00+00:00` });

function fakeClient(rows: unknown[]) {
  const calls: Array<{ params: URLSearchParams; pagination?: { limit: number; offset: number } }> = [];
  const inserts: Array<{ table: string; row: Record<string, unknown> }> = [];
  const client: PostgrestClient = {
    async select(_table, params, pagination) {
      calls.push({ params, pagination });
      return { rows, total: null };
    },
    async insert(table, inserted) {
      inserts.push({ table, row: inserted });
      return { id: 'new', sender_role: 'agent', body: inserted.body, created_at: '2026-11-04T00:00:00+00:00' };
    },
  };
  return { client, calls, inserts };
}

test('scopes queries to the caller and orders deterministically', () => {
  const params = buildMessageParams('u1', { after: '2026-11-01T00:00:00+00:00' }, false);
  assert.equal(params.get('agent_user_id'), 'eq.u1');
  assert.equal(params.get('created_at'), 'gt.2026-11-01T00:00:00+00:00');
  assert.equal(params.get('order'), 'created_at.asc,id.asc');
});

test('recent messages come back oldest first with an older cursor', async () => {
  const { client, calls } = fakeClient([row(3), row(2), row(1)]);
  const result = await listAdminMessages(client, 'u1', { limit: 2 });
  assert.equal(calls[0]?.pagination?.limit, 3);
  assert.deepEqual(result.messages.map((m) => m.body), ['m2', 'm3']);
  assert.equal(result.olderCursor, row(2).created_at);
});

test('after reads forward and has no older cursor', async () => {
  const { client } = fakeClient([row(2), row(3)]);
  const result = await listAdminMessages(client, 'u1', { after: row(1).created_at, limit: 5 });
  assert.deepEqual(result.messages.map((m) => m.body), ['m2', 'm3']);
  assert.equal(result.olderCursor, null);
});

test('send always writes as the agent into its own thread', async () => {
  const { client, inserts } = fakeClient([]);
  await sendAdminMessage(client, 'u1', 'hello');
  assert.deepEqual(inserts[0], {
    table: 'admin_agent_chat',
    row: { agent_user_id: 'u1', sender_user_id: 'u1', sender_role: 'agent', body: 'hello' },
  });
});

test('validates message input', () => {
  assert.throws(() => sendAdminMessageInput.parse({ body: '   ' }));
  assert.throws(() => sendAdminMessageInput.parse({ body: 'x'.repeat(4001) }));
  assert.throws(() => getAdminMessagesInput.parse({ after: 'yesterday' }));
  assert.equal(getAdminMessagesInput.parse({}).limit, 50);
});
