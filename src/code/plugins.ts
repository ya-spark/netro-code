import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { type PluginPackage, readPackage } from '@netro-runtime/core';

const used = [
  'framework-langgraph',
  'agents-standard',
  'models-claude',
  'models-openai',
  'models-gemini',
  'models-ollama',
  'memory-builtin',
  'gateways-builtin',
  'safety-builtin',
];

const { resolve } = createRequire(import.meta.url);

/** The plugins of the runtime that Netro Code runs on. */
export async function plugins(): Promise<PluginPackage[]> {
  const found = await Promise.all(
    used.map((name) =>
      readPackage(dirname(resolve(`@netro-runtime/plugin-${name}/netro.plugin.json`)), {
        bundled: true,
      }),
    ),
  );
  return found.map((item) => {
    if ('manifest' in item) return item;
    throw new Error(`${item.folder}: ${item.problems.join(' ')}`);
  });
}
