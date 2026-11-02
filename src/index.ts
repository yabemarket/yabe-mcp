import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { registerTools } from './tools/register-tools.js';

const server = new McpServer({ name: 'yabe-mcp', version: '0.1.0' });
registerTools(server);

const transport = new StdioServerTransport();
await server.connect(transport);