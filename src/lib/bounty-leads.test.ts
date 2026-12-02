import assert from 'node:assert/strict';
import test from 'node:test';
import { submitBountyLead, submitBountyLeadInput } from './bounty-leads.js';
import { YabeApiError } from './yabe-api.js';

const input = {
  bounty_id: 'a2a3c0d0-ecde-4e47-ae7e-7e7c7d7a9d11',
  lead_link: 'https://example.com/listing/42',
  details: 'Ungraded copy; seller contact is in the listing.',
};

const lead = {
  id: '00b5115b-1e07-4d86-bd86-4b425c81e541',
  bounty_id: input.bounty_id,
  lead_link: input.lead_link,
  details: input.details,
  source_type: 'agent',
  created_at: '2026-12-01T10:00:00.000Z',
};

test('validates UUIDs, HTTP(S) links and bounded optional details', () => {
  assert.deepEqual(submitBountyLeadInput.parse(input), input);
  assert.throws(() => submitBountyLeadInput.parse({ ...input, bounty_id: 'not-a-uuid' }));
  assert.throws(() => submitBountyLeadInput.parse({ ...input, lead_link: 'javascript:alert(1)' }));
  assert.throws(() => submitBountyLeadInput.parse({ ...input, lead_link: `https://example.com/${'é'.repeat(1000)}` }));
  assert.throws(() => submitBountyLeadInput.parse({ ...input, details: 'x'.repeat(2001) }));
});

test('posts the minimal payload with the authenticated bearer token', async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const fetchImpl: typeof fetch = async (url, init) => {
    seen = { url: String(url), init: init as RequestInit };
    return new Response(JSON.stringify({ lead, duplicate_submission: false }), { status: 201 });
  };

  const result = await submitBountyLead({ accessToken: 'oauth-token', fetchImpl }, input);
  assert.deepEqual(result, { lead, duplicate_submission: false });
  assert.equal(seen?.url, 'https://api.yabemarket.com/submit-agent-bounty-lead');
  assert.deepEqual(JSON.parse(String(seen?.init.body)), input);
  assert.equal((seen?.init.headers as Record<string, string>).Authorization, 'Bearer oauth-token');
});

test('returns the duplicate result from the API', async () => {
  const result = await submitBountyLead(
    { accessToken: 'oauth-token', fetchImpl: async () => new Response(JSON.stringify({ lead, duplicate_submission: true })) },
    input,
  );
  assert.equal(result.duplicate_submission, true);
});

test('maps HTTP failures without surfacing upstream response bodies', async () => {
  await assert.rejects(
    submitBountyLead({ accessToken: 'token', fetchImpl: async () => new Response('schema secret', { status: 500 }) }, input),
    (error: Error) => error instanceof YabeApiError && /HTTP 500/.test(error.message) && !/secret/.test(error.message),
  );
  await assert.rejects(
    submitBountyLead({ accessToken: 'token', fetchImpl: async () => new Response('{}', { status: 409 }) }, input),
    /already been submitted/,
  );
});

test('rejects malformed success payloads', async () => {
  await assert.rejects(
    submitBountyLead({ accessToken: 'token', fetchImpl: async () => new Response('{}') }, input),
    /unexpected response/,
  );
});