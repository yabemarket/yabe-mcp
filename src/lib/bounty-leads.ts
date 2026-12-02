import * as z from 'zod/v4';
import { YabeApiError } from './yabe-api.js';

const leadSchema = z.object({
  id: z.uuid(),
  bounty_id: z.uuid(),
  lead_link: z.url(),
  details: z.string().nullable(),
  source_type: z.enum(['agent', 'user']),
  created_at: z.iso.datetime(),
});

const submitBountyLeadResponseSchema = z.object({
  lead: leadSchema,
  duplicate_submission: z.boolean(),
});

export const submitBountyLeadInput = z.object({
  bounty_id: z.uuid(),
  lead_link: z.url().refine((value) => ['http:', 'https:'].includes(new URL(value).protocol), {
    message: 'Lead link must use HTTP or HTTPS.',
  }).refine((value) => new TextEncoder().encode(value).length <= 2000, {
    message: 'Lead link must be no more than 2000 bytes.',
  }),
  details: z.string().trim().max(2000).optional(),
});

export type SubmitBountyLeadInput = z.infer<typeof submitBountyLeadInput>;
export type SubmitBountyLeadResult = z.infer<typeof submitBountyLeadResponseSchema>;

export type SubmitBountyLeadOptions = {
  apiBaseUrl?: string;
  accessToken: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export async function submitBountyLead(
  options: SubmitBountyLeadOptions,
  rawInput: unknown,
): Promise<SubmitBountyLeadResult> {
  const input = submitBountyLeadInput.parse(rawInput);
  const baseUrl = (options.apiBaseUrl ?? 'https://api.yabemarket.com').replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/submit-agent-bounty-lead`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new YabeApiError(
      timedOut ? 'Submitting the bounty lead timed out. Try again.' : 'The Yabe API could not be reached. Try again.',
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new YabeApiError('The Yabe API rejected your credentials. Sign in again.');
    }
    if (response.status === 404) {
      throw new YabeApiError('The bounty was not found or is not available for leads.');
    }
    if (response.status === 409) {
      throw new YabeApiError('This link has already been submitted for the bounty.');
    }
    throw new YabeApiError(`The Yabe API returned an error (HTTP ${response.status}).`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new YabeApiError('The Yabe API returned an unreadable response.');
  }

  const parsed = submitBountyLeadResponseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new YabeApiError('The Yabe API returned an unexpected response.');
  }
  return parsed.data;
}