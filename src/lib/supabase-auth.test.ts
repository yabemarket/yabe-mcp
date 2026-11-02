import assert from 'node:assert/strict';
import test from 'node:test';
import { OAuthError } from '@modelcontextprotocol/server';
import { authInfoFromSupabaseClaims } from './supabase-auth.js';

const issuer = 'https://project-ref.supabase.co/auth/v1';
const resource = new URL('https://mcp.example.com/mcp');
const nowSeconds = 1_800_000_000;

test('accepts a verified token for this MCP resource', () => {
  const authInfo = authInfoFromSupabaseClaims(
    'verified-token',
    {
      aud: resource.href,
      client_id: 'agent-client',
      exp: nowSeconds + 60,
      iss: issuer,
      sub: 'user-id',
    },
    issuer,
    resource,
    nowSeconds,
  );

  assert.equal(authInfo.clientId, 'agent-client');
  assert.equal(authInfo.expiresAt, nowSeconds + 60);
  assert.equal(authInfo.resource?.href, resource.href);
});

test('rejects a token with a different audience', () => {
  assert.throws(
    () =>
      authInfoFromSupabaseClaims(
        'verified-token',
        {
          aud: 'authenticated',
          exp: nowSeconds + 60,
          iss: issuer,
          sub: 'user-id',
        },
        issuer,
        resource,
        nowSeconds,
      ),
    OAuthError,
  );
});