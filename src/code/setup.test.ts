import { createServer } from 'node:http';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { NetroRuntime, productFolder } from '@netro-runtime/core';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { type Workshop, workshop } from '../testing/engine.js';
import { copyFromNetroBot, keysInNetroBot, regionInNetroBot } from './netrobot.js';
import { plugins } from './plugins.js';
import { Setup } from './setup.js';
import { aboutUpdate, isNewer } from './update.js';

let shop: Workshop;
beforeEach(async () => (shop = await workshop()));
afterEach(() => shop.end());

test('keys are kept encrypted, for only this account, and come back', async () => {
  const home = join(shop.root, 'home');
  const model = { pluginId: 'claude', model: 'some' };
  await (await Setup.read(home)).save({ keys: { claude: 'sk-secret-1' }, model });
  await (await Setup.read(home)).save({ keys: { openai: 'sk-secret-2' } });
  const setup = await Setup.read(home);
  expect(setup.model).toEqual(model);
  expect(setup.keyOf('claude')).toBe('sk-secret-1');
  expect(setup.keyOf('openai')).toBe('sk-secret-2');
  expect(setup.keyOf('gemini')).toBeUndefined();
  expect(await readFile(join(home, 'setup.json'), 'utf8')).not.toContain('sk-secret');
  if (process.platform !== 'win32') {
    for (const name of ['setup.json', 'key'])
      expect((await stat(join(home, name))).mode & 0o777).toBe(0o600);
  }
  // Without the main key they are no use, and the person is asked again.
  await rm(join(home, 'key'));
  expect((await Setup.read(home)).keyOf('claude')).toBeUndefined();
});

test('finds the keys of NetroBot, and only copies them when told to', async () => {
  const root = join(shop.root, 'netrobot');
  expect(await keysInNetroBot(root)).toEqual([]);
  await mkdir(root);
  const runtime = await NetroRuntime.open({
    folder: productFolder('netrobot', root),
    packages: await plugins(),
  });
  try {
    await runtime.saveSettings(runtime.ownerScope(), 'openai', { apiKey: 'sk-of-the-bot' });
    // Also while NetroBot runs.
    expect(await keysInNetroBot(root)).toEqual(['openai']);
    expect(await copyFromNetroBot(root)).toEqual({ openai: 'sk-of-the-bot' });
    expect(regionInNetroBot(root)).toBeUndefined();
    const aws = { apiKey: 'of-aws', region: 'eu-west-1' };
    await runtime.saveSettings(runtime.ownerScope(), 'bedrock', aws);
    expect(regionInNetroBot(root)).toBe('eu-west-1');
  } finally {
    await runtime.close();
  }
  expect(await copyFromNetroBot(root)).toEqual({ openai: 'sk-of-the-bot', bedrock: 'of-aws' });
});

test('says that there is a new version, asks once a day, and is quiet without the internet', async () => {
  const asked: string[] = [];
  const npm = createServer((request, answer) => {
    asked.push(request.url!);
    answer.end(JSON.stringify({ version: '0.3.0' }));
  });
  await new Promise<void>((done) => npm.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${(npm.address() as AddressInfo).port}`;
  const program = { name: 'some-program', version: '0.2.9' };
  try {
    expect(await aboutUpdate(shop.root, { ...program, private: true }, address)).toBeUndefined();
    expect(asked).toEqual([]);
    expect(await aboutUpdate(shop.root, program, address)).toContain('Version 0.3.0 is ready');
    expect(await aboutUpdate(shop.root, program, address)).toContain('Version 0.3.0 is ready');
    expect(await aboutUpdate(shop.root, { ...program, version: '0.3.0' }, address)).toBeUndefined();
    expect(asked).toEqual(['/some-program/latest']);
  } finally {
    npm.close();
  }
  await rm(join(shop.root, 'update.json'));
  expect(await aboutUpdate(shop.root, program, 'http://127.0.0.1:1')).toBeUndefined();
  expect(isNewer('0.10.0', '0.9.9')).toBe(true);
  expect(isNewer('0.9.9', '0.10.0')).toBe(false);
  expect(isNewer('1.0.0-beta.1', '0.1.0')).toBe(false);
});
