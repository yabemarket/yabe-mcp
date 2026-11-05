export class YabeApiError extends Error {
  // Messages are safe to return to agents; never include upstream response bodies.
  constructor(message: string) {
    super(message);
    this.name = 'YabeApiError';
  }
}

export type PostgrestResult = {
  rows: unknown[];
  total: number | null;
};

export type PostgrestClient = {
  select(table: string, params: URLSearchParams, pagination?: { limit: number; offset: number }): Promise<PostgrestResult>;
  insert(table: string, row: Record<string, unknown>, select: string): Promise<unknown>;
};

export type PostgrestClientOptions = {
  supabaseUrl: string;
  publishableKey: string;
  // The caller's Supabase JWT; forwarded so RLS applies as that user.
  accessToken: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

const DEFAULT_TIMEOUT_MS = 10_000;

export function parseContentRangeTotal(header: string | null): number | null {
  const match = header?.match(/\/(\d+)$/);
  return match ? Number(match[1]) : null;
}

export function createPostgrestClient(options: PostgrestClientOptions): PostgrestClient {
  const baseUrl = options.supabaseUrl.replace(/\/$/, '');
  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return {
    async select(table, params, pagination) {
      const url = new URL(`${baseUrl}/rest/v1/${encodeURIComponent(table)}`);
      for (const [key, value] of params) {
        url.searchParams.append(key, value);
      }
      if (pagination) {
        url.searchParams.set('limit', String(pagination.limit));
        url.searchParams.set('offset', String(pagination.offset));
      }

      let response: Response;
      try {
        response = await doFetch(url, {
          method: 'GET',
          headers: {
            apikey: options.publishableKey,
            Authorization: `Bearer ${options.accessToken}`,
            Accept: 'application/json',
            Prefer: 'count=exact',
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
        console.error(`yabe-api: request to ${table} failed: ${timedOut ? 'timeout' : 'network error'}`);
        throw new YabeApiError(
          timedOut ? 'The Yabe backend timed out. Try again.' : 'The Yabe backend could not be reached. Try again.',
        );
      }

      if (!response.ok) {
        // Upstream bodies can describe schema details, so only the status is logged and surfaced.
        console.error(`yabe-api: ${table} returned HTTP ${response.status}`);
        if (response.status === 401 || response.status === 403) {
          throw new YabeApiError('The Yabe backend rejected your credentials. Sign in again.');
        }
        throw new YabeApiError(`The Yabe backend returned an error (HTTP ${response.status}).`);
      }

      let rows: unknown;
      try {
        rows = await response.json();
      } catch {
        throw new YabeApiError('The Yabe backend returned an unreadable response.');
      }
      if (!Array.isArray(rows)) {
        throw new YabeApiError('The Yabe backend returned an unexpected response.');
      }

      return { rows, total: parseContentRangeTotal(response.headers.get('content-range')) };
    },

    async insert(table, row, select) {
      const url = new URL(`${baseUrl}/rest/v1/${encodeURIComponent(table)}`);
      url.searchParams.set('select', select);

      let response: Response;
      try {
        response = await doFetch(url, {
          method: 'POST',
          headers: {
            apikey: options.publishableKey,
            Authorization: `Bearer ${options.accessToken}`,
            Accept: 'application/vnd.pgrst.object+json',
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify(row),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
        console.error(`yabe-api: insert into ${table} failed: ${timedOut ? 'timeout' : 'network error'}`);
        throw new YabeApiError(
          timedOut ? 'The Yabe backend timed out. Try again.' : 'The Yabe backend could not be reached. Try again.',
        );
      }

      if (!response.ok) {
        console.error(`yabe-api: insert into ${table} returned HTTP ${response.status}`);
        if (response.status === 401 || response.status === 403) {
          throw new YabeApiError('The Yabe backend rejected your credentials. Sign in again.');
        }
        throw new YabeApiError(`The Yabe backend returned an error (HTTP ${response.status}).`);
      }

      try {
        return await response.json();
      } catch {
        throw new YabeApiError('The Yabe backend returned an unreadable response.');
      }
    },
  };
}
