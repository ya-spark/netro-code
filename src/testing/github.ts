import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { github, type Service } from '@netro-gateway/core';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

type Given = Record<string, unknown>;

/** Stands in for GitHub's server, with the tools that are used. It takes the token "good". */
export async function fakeGitHub(answer: (tool: string, input: Given) => unknown) {
  const calls: { tool: string; input: Given }[] = [];
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: 'github', version: '1.0.0' });
    for (const tool of Object.keys(github.tools!)) {
      server.registerTool(tool, { inputSchema: z.looseObject({}) }, async (input) => {
        calls.push({ tool, input });
        const result = answer(tool, input);
        const isError = result instanceof Error;
        const text = isError
          ? result.message
          : typeof result === 'string'
            ? result
            : JSON.stringify(result);
        return { content: [{ type: 'text', text }], isError };
      });
    }
    return server;
  });
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    if (request.headers.authorization !== 'Bearer good') {
      response.writeHead(401).end();
      return;
    }
    const body = Buffer.concat(chunks);
    const result = await handler.fetch(
      new Request(`http://${request.headers.host}${request.url}`, {
        method: request.method!,
        headers: Object.entries(request.headers).map(([name, value]) => [name, String(value)]),
        ...(body.length > 0 && { body }),
      }),
    );
    response.writeHead(result.status, Object.fromEntries(result.headers));
    if (result.body) for await (const chunk of result.body) response.write(chunk);
    response.end();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const service: Service = {
    ...github,
    server: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp` },
  };
  return {
    service,
    calls,
    async close() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };
}
