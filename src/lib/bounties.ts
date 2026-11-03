import * as z from 'zod/v4';
import { YabeApiError, type PostgrestClient } from './yabe-api.js';

const TABLE = 'bounties';
const MAX_OFFSET = 10_000;
const MAX_QUERY_LENGTH = 100;

export const SORT_FIELDS = ['bounty_amount', 'finders_fee', 'year', 'title', 'category', 'card_maker'] as const;

// Explicit allowlists: user_id, success_*, cardsight_* and image_folder_name are never selected.
const SUMMARY_COLUMNS = [
  'id',
  'title',
  'card_name',
  'card_maker',
  'year',
  'top_category',
  'category',
  'sub_category',
  'bounty_amount',
  'finders_fee',
  'graded',
  'grade',
  'autographed',
  'multiple_copies',
  'images',
  'created_at',
] as const;

// hide_amount is selected only to null out bounty_amount; it is not returned.
const DETAIL_COLUMNS = [...SUMMARY_COLUMNS, 'description'] as const;

const text = z.string().trim().min(1).max(100);
const money = z.number().min(0).max(1_000_000_000);
const year = z.number().int().min(0).max(3000);

export const searchBountiesInput = z.object({
  query: z.string().trim().min(1).max(MAX_QUERY_LENGTH).optional(),
  top_category: text.optional(),
  category: text.optional(),
  sub_category: text.optional(),
  min_amount: money.optional(),
  max_amount: money.optional(),
  min_fee: money.optional(),
  max_fee: money.optional(),
  min_year: year.optional(),
  max_year: year.optional(),
  sort: z.enum(SORT_FIELDS).default('bounty_amount'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  limit: z.number().int().min(1).max(50).default(20),
  cursor: z.string().max(100).optional(),
});

export type SearchBountiesInput = z.infer<typeof searchBountiesInput>;

export const getBountyInput = z.object({ id: z.uuid() });

export type BountySummary = Record<string, unknown>;

export type SearchBountiesResult = {
  items: BountySummary[];
  total: number | null;
  nextCursor: string | null;
};

export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString('base64url');
}

export function decodeCursor(cursor: string | undefined): number {
  if (cursor === undefined) {
    return 0;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const offset = (parsed as { o?: unknown } | null)?.o;
    if (typeof offset === 'number' && Number.isInteger(offset) && offset >= 0 && offset <= MAX_OFFSET) {
      return offset;
    }
  } catch {
    // Fall through to the shared error below.
  }
  throw new YabeApiError('Invalid cursor. Use the nextCursor value from a previous search_bounties result.');
}

// Builds a double-quoted PostgREST ilike value: escapes LIKE wildcards, then quote-string specials.
export function ilikeContains(value: string): string {
  const likeEscaped = value
    .replace(/\*/g, ' ')
    .replace(/[\\%_]/g, (char) => `\\${char}`);
  const quoted = likeEscaped.replace(/[\\"]/g, (char) => `\\${char}`);
  return `"*${quoted}*"`;
}

export function buildSearchParams(input: SearchBountiesInput): URLSearchParams {
  const params = new URLSearchParams();
  params.set('select', [...SUMMARY_COLUMNS, 'hide_amount'].join(','));
  params.set('status', 'eq.active');
  params.set('visible', 'eq.true');

  if (input.query) {
    const q = input.query;
    const clauses = ['title', 'card_name', 'card_maker', 'category', 'sub_category', 'description'].map(
      (column) => `${column}.ilike.${ilikeContains(q)}`,
    );
    if (/^\d{1,4}$/.test(q)) {
      clauses.push(`year.eq.${q}`);
    }
    params.append('or', `(${clauses.join(',')})`);
  }

  for (const column of ['top_category', 'category', 'sub_category'] as const) {
    const value = input[column];
    if (value) {
      params.append(column, `eq.${value}`);
    }
  }

  const ranges: Array<[string, number | undefined, 'gte' | 'lte']> = [
    ['bounty_amount', input.min_amount, 'gte'],
    ['bounty_amount', input.max_amount, 'lte'],
    ['finders_fee', input.min_fee, 'gte'],
    ['finders_fee', input.max_fee, 'lte'],
    ['year', input.min_year, 'gte'],
    ['year', input.max_year, 'lte'],
  ];
  for (const [column, value, op] of ranges) {
    if (value !== undefined) {
      params.append(column, `${op}.${value}`);
    }
  }

  // Amount filters and amount sorting would otherwise reveal hidden amounts.
  if (input.min_amount !== undefined || input.max_amount !== undefined) {
    params.append('hide_amount', 'not.is.true');
  }

  const order: string[] = [];
  if (input.sort === 'bounty_amount') {
    order.push('hide_amount.asc.nullsfirst');
  }
  order.push(`${input.sort}.${input.dir}.nullslast`, 'id.asc');
  params.set('order', order.join(','));

  return params;
}

function pick(row: Record<string, unknown>, columns: readonly string[]): BountySummary {
  const result: BountySummary = {};
  for (const column of columns) {
    if (column in row) {
      result[column] = row[column];
    }
  }
  if (row.hide_amount === true) {
    result.bounty_amount = null;
  }
  return result;
}

function asRow(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new YabeApiError('The Yabe backend returned an unexpected response.');
  }
  return value as Record<string, unknown>;
}

export function toSummary(row: unknown): BountySummary {
  return pick(asRow(row), SUMMARY_COLUMNS);
}

export function toDetail(row: unknown): BountySummary {
  return pick(asRow(row), DETAIL_COLUMNS);
}

export async function searchBounties(
  client: PostgrestClient,
  input: SearchBountiesInput,
): Promise<SearchBountiesResult> {
  const offset = decodeCursor(input.cursor);
  const { rows, total } = await client.select(TABLE, buildSearchParams(input), {
    limit: input.limit,
    offset,
  });

  const items = rows.map(toSummary);
  const end = offset + items.length;
  const hasMore = total === null ? items.length === input.limit : end < total;

  return {
    items,
    total,
    nextCursor: hasMore && end <= MAX_OFFSET ? encodeCursor(end) : null,
  };
}

export async function getBounty(client: PostgrestClient, id: string): Promise<BountySummary> {
  const params = new URLSearchParams({
    select: [...DETAIL_COLUMNS, 'hide_amount'].join(','),
    id: `eq.${id}`,
    status: 'eq.active',
    visible: 'eq.true',
  });
  const { rows } = await client.select(TABLE, params, { limit: 1, offset: 0 });
  if (rows.length === 0) {
    throw new YabeApiError('Bounty not found, or it is not available to you.');
  }
  return toDetail(rows[0]);
}

export function summarizeSearch(result: SearchBountiesResult): string {
  const shown = result.items.length;
  const total = result.total === null ? 'an unknown number of' : String(result.total);
  const more = result.nextCursor ? ` More available: pass cursor "${result.nextCursor}".` : '';
  return `Found ${total} active bounties; showing ${shown}.${more}`;
}
