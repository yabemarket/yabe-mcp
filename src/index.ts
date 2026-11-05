import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { SERVER_INSTRUCTIONS } from './instructions.js';
import { registerTools } from './tools/register-tools.js';

const server = new McpServer({ name: 'yabe-mcp', version: '0.1.0' }, { instructions: SERVER_INSTRUCTIONS });
registerTools(server);

const transport = new StdioServerTransport();
await server.connect(transport);