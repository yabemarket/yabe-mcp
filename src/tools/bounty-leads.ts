import { McpServer } from '@modelcontextprotocol/server';
import { submitBountyLead, submitBountyLeadInput, type SubmitBountyLeadOptions } from '../lib/bounty-leads.js';
import { YabeApiError } from '../lib/yabe-api.js';

export function registerBountyLeadTools(server: McpServer, options: SubmitBountyLeadOptions): void {
  server.registerTool(
    'submit_bounty_lead',
    {
      description:
        'Submit a direct source link and optional sourcing details for an active bounty. The lead is stored for Yabe review; do not contact the owner directly.',
      inputSchema: submitBountyLeadInput,
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
    async (input) => {
      try {
        const result = await submitBountyLead(options, input);
        const message = result.duplicate_submission
          ? 'This source link was already submitted for the bounty.'
          : 'Bounty lead submitted for Yabe review.';
        return {
          content: [{ type: 'text', text: `${message}\n${JSON.stringify(result)}` }],
          structuredContent: result,
        };
      } catch (error) {
        const message = error instanceof YabeApiError ? error.message : 'Unexpected error while submitting the bounty lead.';
        if (!(error instanceof YabeApiError)) {
          console.error('submit_bounty_lead tool error:', error instanceof Error ? error.name : 'unknown');
        }
        return { isError: true, content: [{ type: 'text', text: message }] };
      }
    },
  );
}