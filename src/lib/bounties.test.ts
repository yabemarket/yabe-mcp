import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSearchParams,
  decodeCursor,
  encodeCursor,
  getBounty,
  getBountyInput,
  ilikeContains,
  searchBounties,
  searchBountiesInput,
  toDetail,
} from './bounties.js';
import { createPostgrestClient, YabeApiError, type PostgrestClient } from './yabe-api.js';

const parse = (input: object) => searchBountiesInput.parse(input);

function fakeClient(rows: unknown[], total: number | null) {
  const calls: Array<{ params: URLSearchParams; pagination?: { limit: number; offset: number } }> = [];
  const client: PostgrestClient = {
    async select(_table, params, pagination) {
      calls.push({ params, pagination });
      return { rows, total };
    },
    async insert() {
      throw new Error('unexpected insert');
    },
  };
  return { client, calls };
}

test('always filters to active and visible and applies defaults', () => {
  const params = buildSearchParams(parse({}));
  assert.equal(params.get('status'), 'eq.active');
  assert.equal(params.get('visible'), 'eq.true');
  assert.equal(params.get('order'), 'hide_amount.asc.nullsfirst,bounty_amount.desc.nullslast,id.asc');
  assert.ok(!params.get('select')?.includes('user_id'));
  assert.ok(!params.get('select')?.includes('image_folder_name'));
});

test('non-amount sort does not reorder by hide_amount', () => {
  const params = buildSearchParams(parse({ sort: 'year', dir: 'asc' }));
  assert.equal(params.get('order'), 'year.asc.nullslast,id.asc');
});

test('amount filters exclude hidden amounts', () => {
  const params = buildSearchParams(parse({ min_amount: 10, max_fee: 5, min_year: 1990 }));
  assert.equal(params.getAll('bounty_amount').join(), 'gte.10');
  assert.equal(params.get('finders_fee'), 'lte.5');
  assert.equal(params.get('year'), 'gte.1990');
  assert.equal(params.get('hide_amount'), 'not.is.true');
  assert.equal(buildSearchParams(parse({ min_fee: 1 })).get('hide_amount'), null);
});

test('query builds an or clause and adds year only for digits', () => {
  const text = buildSearchParams(parse({ query: 'jordan' })).get('or') ?? '';
  assert.match(text, /^\(title\.ilike\."\*jordan\*",card_name\./);
  assert.ok(!text.includes('year.eq'));
  assert.ok((buildSearchParams(parse({ query: '1986' })).get('or') ?? '').endsWith(',year.eq.1986)'));
  assert.ok(!(buildSearchParams(parse({ query: '12345' })).get('or') ?? '').includes('year.eq'));
});

test('query escaping neutralises PostgREST and LIKE specials', () => {
  assert.equal(ilikeContains('a,b)c'), '"*a,b)c*"');
  assert.equal(ilikeContains('50%_off'), '"*50\\\\%\\\\_off*"');
  assert.equal(ilikeContains('say "hi"'), '"*say \\"hi\\"*"');
  assert.equal(ilikeContains('x*y'), '"*x y*"');
  assert.equal(ilikeContains('a\\b'), '"*a\\\\\\\\b*"');
});

test('rejects out-of-range input', () => {
  assert.throws(() => parse({ limit: 51 }));
  assert.throws(() => parse({ sort: 'user_id' }));
  assert.throws(() => parse({ dir: 'sideways' }));
  assert.throws(() => getBountyInput.parse({ id: 'not-a-uuid' }));
});

test('cursor round-trips and rejects bad values', () => {
  assert.equal(decodeCursor(undefined), 0);
  assert.equal(decodeCursor(encodeCursor(40)), 40);
  assert.throws(() => decodeCursor('garbage'), YabeApiError);
  assert.throws(() => decodeCursor(encodeCursor(-1)), YabeApiError);
  assert.throws(() => decodeCursor(encodeCursor(10_001)), YabeApiError);
});

test('search trims rows, nulls hidden amounts and computes the next cursor', async () => {
  const { client, calls } = fakeClient(
    [
      { id: '1', title: 'A', bounty_amount: 100, hide_amount: true, user_id: 'secret', success_x: 1 },
      { id: '2', title: 'B', bounty_amount: 50, hide_amount: false, cardsight_id: 'c' },
    ],
    5,
  );
  const result = await searchBounties(client, parse({ limit: 2 }));
  assert.deepEqual(result.items, [
    { id: '1', title: 'A', bounty_amount: null },
    { id: '2', title: 'B', bounty_amount: 50 },
  ]);
  assert.equal(result.total, 5);
  assert.equal(decodeCursor(result.nextCursor ?? undefined), 2);
  assert.deepEqual(calls[0].pagination, { limit: 2, offset: 0 });
});

test('last page has no nextCursor', async () => {
  const { client } = fakeClient([{ id: '1' }], 3);
  const result = await searchBounties(client, parse({ cursor: encodeCursor(2) }));
  assert.equal(result.nextCursor, null);
});

test('get_bounty filters to active/visible, strips internal columns, and reports not found', async () => {
  const found = fakeClient([{ id: 'x', description: 'd', user_id: 'u', image_folder_name: 'f' }], 1);
  const bounty = await getBounty(found.client, 'x');
  assert.deepEqual(bounty, { id: 'x', description: 'd' });
  assert.equal(found.calls[0].params.get('status'), 'eq.active');
  assert.equal(found.calls[0].params.get('visible'), 'eq.true');
  assert.equal(found.calls[0].params.get('id'), 'eq.x');

  await assert.rejects(getBounty(fakeClient([], 0).client, 'x'), /not found/i);
  assert.throws(() => toDetail('nope'), YabeApiError);
});

test('postgrest client sends auth headers and parses the total', async () => {
  let seen: { url: URL; init: RequestInit } | undefined;
  const client = createPostgrestClient({
    supabaseUrl: 'https://example.supabase.co/',
    publishableKey: 'pk',
    accessToken: 'jwt',
    fetchImpl: async (url, init) => {
      seen = { url: url as URL, init: init as RequestInit };
      return new Response('[{"id":"1"}]', { status: 200, headers: { 'content-range': '0-0/42' } });
    },
  });
  const result = await client.select('bounties', new URLSearchParams({ status: 'eq.active' }), { limit: 5, offset: 10 });
  assert.equal(result.total, 42);
  assert.equal(seen?.url.pathname, '/rest/v1/bounties');
  assert.equal(seen?.url.searchParams.get('limit'), '5');
  assert.equal(seen?.url.searchParams.get('offset'), '10');
  const headers = seen?.init.headers as Record<string, string>;
  assert.equal(headers.apikey, 'pk');
  assert.equal(headers.Authorization, 'Bearer jwt');
  assert.equal(headers.Prefer, 'count=exact');
});

test('postgrest client maps failures to bounded messages', async () => {
  const make = (fetchImpl: typeof fetch) =>
    createPostgrestClient({ supabaseUrl: 'https://x.co', publishableKey: 'k', accessToken: 't', fetchImpl });
  const params = new URLSearchParams();

  await assert.rejects(
    make(async () => new Response('{"message":"secret schema detail"}', { status: 401 })).select('t', params),
    (error: Error) => error instanceof YabeApiError && /Sign in again/.test(error.message) && !/secret/.test(error.message),
  );
  await assert.rejects(
    make(async () => new Response('boom', { status: 500 })).select('t', params),
    /HTTP 500/,
  );
  await assert.rejects(
    make(async () => {
      throw new DOMException('timed out', 'TimeoutError');
    }).select('t', params),
    /timed out/,
  );
  await assert.rejects(
    make(async () => new Response('{"not":"array"}', { status: 200 })).select('t', params),
    /unexpected response/,
  );
});
