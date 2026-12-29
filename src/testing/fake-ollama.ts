import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeMessage {
  role: string;
  content: string;
  tool_calls?: { function: { name: string; arguments: unknown } }[];
}

export interface FakeRequest {
  model: string;
  messages: FakeMessage[];
  tools?: { function: { name: string } }[];
}

export interface FakeReply {
  text?: string;
  use?: { name: string; input: object }[];
}

/** Stands in for the AI, so that tests cost nothing. Gives the reply of a function. */
export async function fakeOllama(reply: (request: FakeRequest) => FakeReply | Promise<FakeReply>) {
  const requests: FakeRequest[] = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const part of request) body += part;
    if (request.url === '/api/tags') return response.end('{"models":[{"name":"fake"}]}');
    if (request.url === '/api/show') {
      const model_info = { 'fake.context_length': 131_072 };
      return response.end(JSON.stringify({ capabilities: ['completion', 'tools'], model_info }));
    }
    const asked = JSON.parse(body) as FakeRequest;
    // The runtime asks whether the agent stopped too early. That is no part of what is tested.
    const isCheck = asked.messages[0]?.content.startsWith('You check whether an AI assistant');
    if (!isCheck) requests.push(asked);
    const { text = '', use = [] } = isCheck ? { text: 'DONE' } : await reply(asked);
    const line = (message: object, done = false) =>
      response.write(
        `${JSON.stringify({
          model: 'fake',
          created_at: '2026-01-01T00:00:00Z',
          message: { role: 'assistant', content: '', ...message },
          done,
          ...(done && { done_reason: 'stop', prompt_eval_count: 5, eval_count: 2 }),
        })}\n`,
      );
    response.setHeader('content-type', 'application/x-ndjson');
    for (const word of text.split(/(?<= )/)) if (word !== '') line({ content: word });
    if (use.length > 0) {
      line({
        tool_calls: use.map(({ name, input }) => ({ function: { name, arguments: input } })),
      });
    }
    line({}, true);
    response.end();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** What it was asked, without the runtime's own checks. */
    requests,
    async close() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  };
}
