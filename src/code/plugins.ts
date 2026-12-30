import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type PluginPackage, readPackage } from '@netro-runtime/core';

export const used = [
  'framework-langgraph',
  'agents-standard',
  'models-claude',
  'models-openai',
  'models-gemini',
  'models-bedrock',
  'models-ollama',
  'memory-builtin',
  'gateways-builtin',
  'safety-builtin',
];

const { resolve } = createRequire(import.meta.url);

/** In the packed program they are beside it. */
async function folderOf(name: string): Promise<string> {
  const packed = fileURLToPath(new URL(`../../plugins/${name}`, import.meta.url));
  if (await stat(packed).catch(() => undefined)) return packed;
  return dirname(resolve(`@netro-runtime/plugin-${name}/netro.plugin.json`));
}

/** The plugins of the runtime that Netro Code runs on. */
export async function plugins(): Promise<PluginPackage[]> {
  const found = await Promise.all(
    used.map(async (name) => readPackage(await folderOf(name), { bundled: true })),
  );
  return found.map((item) => {
    if ('manifest' in item) return item;
    throw new Error(`${item.folder}: ${item.problems.join(' ')}`);
  });
}
