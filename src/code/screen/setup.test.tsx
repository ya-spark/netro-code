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
  await sees(/Which AI[^]*4\. A model on this computer/);
  await screen.press('4');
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
