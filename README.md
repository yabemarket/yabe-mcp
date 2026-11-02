# yabe-mcp

A TypeScript MCP server with local stdio mode and a hosted Streamable HTTP mode protected by Supabase OAuth.

## Requirements

- Node.js 20 or newer
- npm
- A Supabase project with OAuth 2.1 Server enabled for hosted authentication

## Local development

```sh
npm install
npm run dev
```

This starts the stdio server for local MCP clients. `npm test` builds the project and runs the unit tests.

## Hosted HTTP server

The remote endpoint is `/mcp`. Configure the environment variables in `.env.example`, then run:

```sh
npm run dev:http
```

The process listens on `PORT` (default `3000`) and `0.0.0.0`. In production, deploy behind a hosting platform or reverse proxy that terminates TLS and exposes the service as HTTPS. Set `MCP_SERVER_URL` to the public canonical MCP URL, including `/mcp`, for example `https://mcp.example.com/mcp`.

The server validates Supabase access tokens and requires their issuer, expiry, and `aud` claim to match the configured Supabase project and MCP URL. It never uses a Supabase service-role key.

## Supabase OAuth setup

1. In Supabase, enable **Authentication > OAuth Server**. Configure its authorization path to your existing app's consent page. That page must authenticate the user, show the requesting agent and requested permissions, then call Supabase's `getAuthorizationDetails`, `approveAuthorization`, or `denyAuthorization` OAuth methods. Existing signup/login can be reused for the login part.
2. Register each agent as an OAuth app, or enable dynamic client registration if the agent requires it. Dynamic registration allows clients to register themselves, so require user consent and review registered clients.
3. Configure a Supabase Custom Access Token Hook for OAuth authorization-code tokens to set their `aud` claim to exactly the `MCP_SERVER_URL`. Leave non-OAuth user tokens unchanged. Supabase's default `aud` is `authenticated`, which this server intentionally rejects.
4. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `MCP_SERVER_URL` in the hosting provider's secret/configuration settings. Do not commit `.env` or any Supabase secret/service-role key.
5. Add the public `MCP_SERVER_URL` to the agent platform as a remote MCP server. The platform must support Streamable HTTP and Supabase's OAuth discovery/PKCE flow.

The MCP server fetches Supabase's OAuth discovery document at startup and publishes the MCP protected-resource metadata clients use to discover Supabase. It fails to start if OAuth discovery is unavailable or inconsistent.

Supabase OAuth scopes (`openid`, `email`, `profile`, and `phone`) control identity data, not bounty permissions. Add authorization checks to each future bounty tool. When querying user-specific Supabase data, use the caller's verified access token so database Row Level Security applies; do not query private user data with an elevated service-role client.

## VS Code

`.vscode/mcp.json` keeps the local stdio configuration. To test the hosted mode locally, configure the environment above and run `npm run dev:http`; local MCP clients can connect to `http://localhost:3000/mcp`.