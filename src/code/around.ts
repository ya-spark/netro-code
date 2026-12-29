import { resolve } from 'node:path';
import { type Gateways, PluginFailure } from '@netro-runtime/contracts';
import type { Project } from './project.js';
import type { FolderRules } from './rules.js';

/**
 * The first two are for files that a person downloads from a chat, which there is no screen for
 * here. The search of the runtime knows nothing about git.
 */
const unused = ['write_file', 'read_file', 'folder_search'];

export interface AroundOptions {
  project: Project;
  rules: FolderRules;
}

/** What Netro Code does around each tool call. The permission gate is behind it. */
export function around(gateways: Gateways, { project, rules }: AroundOptions): Gateways {
  return {
    ...gateways,
    toolsFor: async (scope) =>
      (await gateways.toolsFor(scope)).filter(({ name }) => !unused.includes(name)),
    call: async (scope, call) => {
      if (unused.includes(call.tool)) {
        throw new PluginFailure('not_found', `There is no tool called "${call.tool}".`);
      }
      const result = await gateways.call(scope, call);
      const { path } = (call.input ?? {}) as { path?: unknown };
      if (scope.jobId === undefined || typeof path !== 'string') return result;
      return rules.add(scope.jobId, resolve(project.root, path), result);
    },
  };
}
