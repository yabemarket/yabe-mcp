import { createClient } from '@supabase/supabase-js';
import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
} from '@modelcontextprotocol/server';

type SupabaseClaims = {
  aud?: unknown;
  client_id?: unknown;
  exp?: unknown;
  iss?: unknown;
  sub?: unknown;
};

export function authInfoFromSupabaseClaims(
  token: string,
  claims: SupabaseClaims,
  issuer: string,
  resource: URL,
  nowSeconds = Math.floor(Date.now() / 1000),
): AuthInfo {
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  // Supabase OAuth tokens carry aud "authenticated" (no resource indicators) plus client_id; web sessions lack client_id.
  const audienceOk =
    audiences.includes(resource.href) ||
    (audiences.includes('authenticated') && typeof claims.client_id === 'string');

  if (
    typeof claims.sub !== 'string' ||
    claims.iss !== issuer ||
    !audienceOk ||
    typeof claims.exp !== 'number' ||
    claims.exp <= nowSeconds
  ) {
    throw new OAuthError(
      OAuthErrorCode.InvalidToken,
      'The access token is not valid for this MCP server.',
    );
  }

  return {
    token,
    clientId: typeof claims.client_id === 'string' ? claims.client_id : claims.sub,
    scopes: [],
    expiresAt: claims.exp,
    resource,
    extra: { userId: claims.sub },
  };
}

export function createSupabaseTokenVerifier(options: {
  supabaseUrl: string;
  supabasePublishableKey: string;
  issuer: string;
  resource: URL;
}) {
  const supabase = createClient(options.supabaseUrl, options.supabasePublishableKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });

  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      const { data, error } = await supabase.auth.getClaims(token);
      if (error || !data?.claims) {
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          'The access token is invalid or expired.',
        );
      }

      return authInfoFromSupabaseClaims(
        token,
        data.claims,
        options.issuer,
        options.resource,
      );
    },
  };
}