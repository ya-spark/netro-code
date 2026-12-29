import { resolve } from 'node:path';
import { type Gateways, type Json, PluginFailure } from '@netro-runtime/contracts';
import type { NetroRuntime } from '@netro-runtime/core';
import { textOf } from './diff.js';
import { changing, checkFits, leftOut, pathIn } from './edits.js';
import { isCommit } from './git-tools.js';
import type { Project } from './project.js';
import type { FolderRules } from './rules.js';
import type { Steps } from './steps.js';

/**
 * The first two are for files that a person downloads from a chat, which there is no screen for
 * here. The search of the runtime knows nothing about git.
 */
const unused = ['write_file', 'read_file', 'folder_search'];

export interface AroundOptions {
  project: Project;
  rules: FolderRules;
  runtime: () => NetroRuntime;
  steps: () => Steps;
}

/** Small models often get a sign wrong, and hear it here before they go on. */
async function newMistake(
  path: string,
  before: Buffer | undefined,
  now: Buffer | undefined,
): Promise<string | undefined> {
  const [was, is] = [before && textOf(before), now && textOf(now)];
  if (is === undefined) return undefined;
  const { mistakeIn } = await import('./definitions.js');
  const line = await mistakeIn(path, is);
  // One that was there already, or that this does not know, is no news.
  if (line === undefined || (was !== undefined && (await mistakeIn(path, was)) !== undefined))
    return undefined;
  return `The change was made, but the file cannot be read as code any more, near line ${line}: ${is.split('\n')[line - 1]!.trim().slice(0, 200)}. Look at it, and put it right.`;
}

/**
 * What Netro Code does around each tool call: it keeps a copy before anything changes, and adds
 * what the agent should know to the result. The permission gate is behind it.
 */
export function around(gateways: Gateways, options: AroundOptions): Gateways {
  const { project, rules, runtime, steps } = options;

  const perform: Gateways['call'] = async (scope, call) => {
    const { tool } = call;
    const { jobId } = scope;
    const given = (call.input ?? {}) as Record<string, unknown>;
    const names = changing[tool];
    if (jobId === undefined || (!names && tool !== 'run_command'))
      return gateways.call(scope, call);

    const { chatId = '' } = await runtime().projects.around(scope);
    if (!names) {
      if (project.git && isCommit(String(given['command'] ?? ''))) {
        throw new PluginFailure(
          'not_allowed',
          'Commit with the tool git_commit. It shows the user what goes in, and leaves their own changes alone.',
        );
      }
      const title = `Run ${String(given['command'] ?? '').trim()}`;
      return steps().around({ title, jobId, chatId }, undefined, () => gateways.call(scope, call));
    }
    const paths: string[] = [];
    for (const name of names) {
      const path = await pathIn(project, given[name]);
      // The runtime says what is wrong with it.
      if (path === undefined) return gateways.call(scope, call);
      paths.push(path);
    }
    await checkFits(runtime().db, project, jobId, tool, given);
    const verb = { folder_write: 'Write', folder_move: 'Move', folder_delete: 'Delete' }[tool];
    const title = `${verb ?? 'Change'} ${paths.join(' to ')}`;
    return steps().around({ title, jobId, chatId }, paths, async () => {
      const { copies } = steps();
      const read = async () => copies.read((await copies.state(paths[0]!)) ?? null);
      const before = await read();
      const made = await gateways.call(scope, call);
      if (tool !== 'folder_edit' && tool !== 'folder_write') return made;
      const now = await read();
      const wrong = await newMistake(paths[0]!, before, now);
      const result =
        wrong === undefined ? made : { ...(made as { [key: string]: Json }), check: wrong };
      const left = leftOut(tool, given, before, now);
      if (left === undefined) return result;
      return {
        ...(result as { [key: string]: Json }),
        note: 'The user allowed only part of this change. What follows is NOT in the file, because they said no to it. Do not try it again.',
        notDone: left,
      };
    });
  };

  return {
    ...gateways,
    toolsFor: async (scope) => {
      const all = (await gateways.toolsFor(scope)).filter(({ name }) => !unused.includes(name));
      // Our own come first in a call, so a server cannot take the name of one.
      const own = (one: string) => all.find(({ name, untrusted }) => name === one && !untrusted);
      return all.filter(
        (tool, at) =>
          tool === (own(tool.name) ?? tool) &&
          (!tool.untrusted || all.findIndex(({ name }) => name === tool.name) === at),
      );
    },
    call: async (scope, call) => {
      if (unused.includes(call.tool)) {
        throw new PluginFailure('not_found', `There is no tool called "${call.tool}".`);
      }
      const result = await perform(scope, call);
      const { path } = (call.input ?? {}) as { path?: unknown };
      if (scope.jobId === undefined || typeof path !== 'string') return result;
      return rules.add(scope.jobId, resolve(project.root, path), result);
    },
  };
}
