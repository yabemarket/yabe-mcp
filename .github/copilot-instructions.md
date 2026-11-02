# Project Guidance

- This repository uses the official [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) v2 and the [MCP TypeScript SDK documentation](https://ts.sdk.modelcontextprotocol.io/v2/).
- Keep tool implementations in `src/tools` and domain logic in `src/lib` so the latter can be tested independently of MCP transport.
- The server uses stdio. Never write logs or diagnostics to stdout; stdout is reserved for MCP protocol messages.
- Validate tool inputs with Zod schemas and return clear, bounded error messages.