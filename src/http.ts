import { createMcpExpressApp, getOAuthProtectedResourceMetadataUrl, mcpAuthMetadataRouter, requireBearerAuth } from '@modelcontextprotocol/express';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import type { OAuthMetadata } from '@modelcontextprotocol/server';
import { SERVER_INSTRUCTIONS } from './instructions.js';
import { registerTools } from './tools/register-tools.js';
import { createSupabaseTokenVerifier } from './lib/supabase-auth.js';
import { createPostgrestClient } from './lib/yabe-api.js';

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const supabaseUrl = requiredEnv('SUPABASE_URL').replace(/\/$/, '');
const supabasePublishableKey = requiredEnv('SUPABASE_PUBLISHABLE_KEY');
const mcpServerUrl = new URL(requiredEnv('MCP_SERVER_URL'));
const isLocal = ['localhost', '127.0.0.1', '::1'].includes(mcpServerUrl.hostname);

if (mcpServerUrl.protocol !== 'https:' && !(isLocal && mcpServerUrl.protocol === 'http:')) {
  throw new Error('MCP_SERVER_URL must use HTTPS except for localhost development.');
}

if (mcpServerUrl.pathname !== '/mcp') {
  throw new Error('MCP_SERVER_URL must end with the /mcp path.');
}

const authIssuer = `${supabaseUrl}/auth/v1`;
const authDiscoveryUrl = new URL('/.well-known/oauth-authorization-server/auth/v1', supabaseUrl);

const response = await fetch(authDiscoveryUrl);
if (!response.ok) {
  throw new Error(`Supabase OAuth discovery failed with HTTP ${response.status}.`);
}

const oauthMetadata = (await response.json()) as OAuthMetadata;
if (
  oauthMetadata.issuer !== authIssuer ||
  !oauthMetadata.authorization_endpoint ||
  !oauthMetadata.token_endpoint
) {
  throw new Error('Supabase returned incomplete or unexpected OAuth metadata.');
}

const verifier = createSupabaseTokenVerifier({
  supabaseUrl,
  supabasePublishableKey,
  issuer: authIssuer,
  resource: mcpServerUrl,
});
const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(mcpServerUrl);
const auth = requireBearerAuth({
  verifier,
  expectedResource: mcpServerUrl,
  resourceMetadataUrl,
});
const app = createMcpExpressApp({
  host: '0.0.0.0',
  allowedHosts: [mcpServerUrl.hostname],
});
const nodeHandler = toNodeHandler(
  createMcpHandler(({ authInfo }) => {
    const server = new McpServer({ name: 'yabe-mcp', version: '0.1.0' }, { instructions: SERVER_INSTRUCTIONS });
    registerTools(server, {
      userId: typeof authInfo?.extra?.userId === 'string' ? authInfo.extra.userId : undefined,
      accessToken: authInfo?.token,
      yabeApiBaseUrl: process.env.YABE_API_BASE_URL,
      postgrest: authInfo
        ? createPostgrestClient({
            supabaseUrl,
            publishableKey: supabasePublishableKey,
            accessToken: authInfo.token,
          })
        : undefined,
    });
    return server;
  }),
);

app.use(mcpAuthMetadataRouter({ oauthMetadata, resourceServerUrl: mcpServerUrl }));
app.all('/mcp', auth, (request, response) => {
  void nodeHandler(request, response, request.body);
});

const port = Number(process.env.PORT ?? 3000);
const httpServer = app.listen(port, '0.0.0.0', () => {
  console.error(`yabe-mcp listening on port ${port} at ${mcpServerUrl.href}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    httpServer.close();
  });
}