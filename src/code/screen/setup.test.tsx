import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { type Workshop, workshop } from '../../testing/engine.js';
import { keys, terminal } from '../../testing/terminal.js';
import { Engine } from '../engine.js';
import { Setup } from '../setup.js';
import { App } from './app.js';

let shop: Workshop;
let engine: Engine;
let screen: ReturnType<typeof terminal>;
beforeEach(async () => {
  shop = await workshop();
  process.env['NETROBOT_DATA'] = join(shop.root, 'no-netrobot');
  engine = await Engine.open(await shop.project('app'));
});
afterEach(async () => {
  screen.close();
  await engine.close();
  await shop.end();
  delete process.env['NETROBOT_DATA'];
});
const sees = (text: string | RegExp) =>
  expect.poll(() => screen.text(), { timeout: 10_000 }).toMatch(text);

test('a local model is chosen, and then the first message is sent', async () => {
  // Nothing answers at this address.
  await engine.set('ollama', { address: 'http://127.0.0.1:1' });
  screen = terminal(<App engine={engine} needsSetup first="Hello" />);
  await sees(/Which AI[^]*5\. A model on this computer/);
  await screen.press('5');
  await sees(/Could not reach Ollama[^]*1\. Try again/);
  await engine.set('ollama', { address: shop.ai.address });
  await screen.press('1');
  await sees(/Which model\?[^]*1\. fake/);
  await screen.press('1');
  await sees(/It uses ollama\/fake[^]*> Hello[^]*Done\./);
  const setup = await Setup.read(join(shop.root, 'home'));
  expect(setup.model).toEqual({ pluginId: 'ollama', model: 'fake' });
});

test('a wrong key is said, can be tried again, and is never shown', async () => {
  screen = terminal(<App engine={engine} needsSetup />);
  await sees(/Which AI[^]*1\. Claude/);
  // Its address cannot be changed, so what it answers is made up here.
  const real = globalThis.fetch;
  const given: string[] = [];
  globalThis.fetch = async (_, options) => {
    const key = new Headers(options?.headers).get('x-api-key')!;
    given.push(key);
    if (key !== 'sk-right') return new Response('{"error":{}}', { status: 401 });
    const model = { id: 'claude-sonnet-5-6', display_name: 'Sonnet', max_input_tokens: 200_000 };
    return Response.json({ data: [model] });
  };
  try {
    await screen.press('1');
    await sees('Paste your key for Claude');
    await screen.press('sk-wrong', keys.enter);
    await sees(/Problem: .*key/);
    await sees('Paste your key for Claude');
    await screen.press(`sk-right${keys.enter}`);
    await sees('It uses claude/claude-sonnet-5-6');
  } finally {
    globalThis.fetch = real;
  }
  expect(given).toContain('sk-wrong');
  expect(screen.all()).not.toMatch(/sk-(wrong|right)/);
  const setup = await Setup.read(join(shop.root, 'home'));
  expect(setup.keyOf('claude')).toBe('sk-right');
});

test('AWS Bedrock asks for the region too, and is used there', async () => {
  screen = terminal(<App engine={engine} needsSetup />);
  await sees(/Which AI[^]*4\. AWS Bedrock/);
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = async (address, options) => {
    const { host, pathname } = new URL(address as string);
    asked.push(`${host} ${new Headers(options?.headers).get('authorization')}`);
    const id = 'anthropic.claude-sonnet-5-6';
    if (pathname === '/foundation-models')
      return Response.json({ modelSummaries: [{ modelId: id, modelName: 'Sonnet' }] });
    const models = [{ modelArn: `arn:aws:bedrock:::foundation-model/${id}` }];
    const route = { inferenceProfileId: `au.${id}`, status: 'ACTIVE', models };
    return Response.json({ inferenceProfileSummaries: [route] });
  };
  try {
    await screen.press('4');
    await sees('Paste your key for AWS Bedrock');
    await screen.press(`aws-key${keys.enter}`);
    await sees(/Which AWS region[^]*us-east-1/);
    // Ctrl and U takes away what is there.
    await screen.press('\u0015');
    await screen.press(`ap-southeast-2${keys.enter}`);
    await sees('It uses bedrock/au.anthropic.claude-sonnet-5-6');
  } finally {
    globalThis.fetch = real;
  }
  expect(new Set(asked)).toEqual(new Set(['bedrock.ap-southeast-2.amazonaws.com Bearer aws-key']));
  expect(screen.all()).not.toContain('aws-key');
  const setup = await Setup.read(join(shop.root, 'home'));
  expect([setup.keyOf('bedrock'), setup.region]).toEqual(['aws-key', 'ap-southeast-2']);
});
