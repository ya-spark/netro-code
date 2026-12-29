import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type Action,
  type Gateways,
  type Json,
  PluginFailure,
  type ToolInfo,
} from '@netro-runtime/contracts';
import { isSecret, type NetroRuntime } from '@netro-runtime/core';
import type { Commits } from './commit.js';
import { patch, textOf } from './diff.js';
import { pathIn } from './edits.js';
import { type Checks, checksOf, git } from './git.js';
import { Problem } from './problem.js';
import type { Project } from './project.js';
import { codeId, fromRoot } from './search.js';
import type { Steps } from './steps.js';

export const commitAction = `${codeId}.git_commit`;

const text = (description: string) => ({ type: 'string', description });
const mostFiles = 100;

export const gitTools: ToolInfo[] = [
  {
    name: 'git_changes',
    description:
      'Shows the branch, what you changed in this chat and is not in a commit yet, what else is changed, and the messages of the last commits. With a path, it shows how that file differs from the last commit.',
    input: {
      type: 'object',
      properties: { path: text('A file, to see what changed in it.') },
      required: [],
    },
    effect: 'read',
  },
  {
    name: 'git_commit',
    description:
      'Commits what you changed in this chat, and nothing else, so the own changes of the user are left alone. Only when the user asks for a commit. The user sees the files and the message first. On the main branch, give a new branch, unless the user wants the commit there. The checks of the project run. If one fails, tell the user why, and never go around it.',
    input: {
      type: 'object',
      properties: {
        message: text('What the commit does, in the style of the last ones.'),
        branch: text('A new branch to make for it. Leave out to commit on the branch as it is.'),
        onMain: {
          type: 'boolean',
          description: 'Only if the user said that it should go on the main branch.',
        },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Only these files. Leave out for all that you changed.',
        },
      },
      required: ['message'],
    },
    effect: 'run',
  },
];

const names = gitTools.map(({ name }) => name);
/** What each one does, in the words of a rule. */
export const gitWords: Record<string, string> = {
  git_changes: 'look at what changed',
  git_commit: 'commit',
};

const invalid = (message: string) => new PluginFailure('invalid', message);

/** Whether a command would commit, past the tool that shows what goes in. */
export const isCommit = (command: string) =>
  /\bgit(\.exe)?["']?(\s+(-[cC]\s+("[^"]*"|'[^']*'|\S+)|-\S+))*\s+commit\b(?!-)/.test(command);

export interface GitOptions {
  project: Project;
  runtime: () => NetroRuntime;
  steps: () => Steps;
  commits: () => Commits;
}

/** Puts the tools for git beside the others. A commit always waits for the yes of a person. */
export function withGit(gateways: Gateways, options: GitOptions): Gateways {
  const { project, runtime, steps, commits } = options;
  return {
    ...gateways,
    toolsFor: async (scope) => [...gitTools, ...(await gateways.toolsFor(scope))],
    call: async (scope, call) => {
      if (!names.includes(call.tool)) return gateways.call(scope, call);
      const { jobId } = scope;
      const { chatId } = await runtime().projects.around(scope);
      if (jobId === undefined || chatId === undefined) throw invalid('This needs a chat.');
      const given = (call.input ?? {}) as Record<string, unknown>;
      const string = (name: string) =>
        typeof given[name] === 'string' ? given[name].trim() : undefined;
      const act = (
        { targets, ...action }: Omit<Action, 'targets'> & Partial<Action>,
        run: () => Promise<Json>,
      ) =>
        runtime().gate.act(
          codeId,
          scope,
          call.id,
          { ...action, targets: { folder: [project.root], ...targets } },
          () => asFailure(run),
        );

      if (call.tool === 'git_changes') {
        const path = string('path');
        const summary = path ? `Look at what changed in ${path}` : 'Look at what changed';
        const details = { path: path ?? '' };
        return act({ name: `${codeId}.git_changes`, effect: 'read', summary, details }, () =>
          path ? difference(project, fromRoot(project, path)) : overview(commits(), chatId),
        );
      }

      const message = string('message');
      if (!message) throw invalid('Give "message".');
      const branch = string('branch') || undefined;
      const files = Array.isArray(given['files'])
        ? given['files'].map((path) => fromRoot(project, String(path)))
        : undefined;
      const only = files && files.length > 0 ? files : undefined;
      // What is wrong with it is said before a person is asked.
      const plan = await asFailure(async () => {
        const found = await commits().plan(chatId, only);
        if (branch !== undefined) await commits().checkBranch(branch);
        return found;
      });
      if (plan.files.length === 0) {
        throw invalid(
          ['There is nothing of yours to commit.', ...plan.left.map(leftLine)].join('\n'),
        );
      }
      if (plan.isMain && branch === undefined && given['onMain'] !== true) {
        throw invalid(
          `"${plan.on}" is the main branch. Give a new "branch" with a short name for this work. If the user said that it should go on "${plan.on}", set "onMain".`,
        );
      }
      const details = {
        message,
        files: plan.files,
        // Without the reason that it was not asked for, which the person sees from the files.
        left: only ? [] : plan.left.map(leftLine),
        on: plan.on ?? '',
        // The yes is for exactly these changes.
        tree: plan.tree,
        ...(branch !== undefined && { branch }),
        ...(await runsWith(project.root, 'commit')),
      };
      const title = message.split('\n')[0]!.slice(0, 100);
      const summary = `Commit "${title}"`;
      // As a command, because no rule can allow those in general. It also runs the checks.
      const targets = { command: [`git commit ${plan.tree}`] };
      return act({ name: commitAction, effect: 'run', summary, details, targets }, () =>
        // A check may change files too, and that can be undone like everything else.
        steps().around({ title: summary, jobId, chatId }, undefined, async () => {
          const done = await commits().commit(chatId, {
            message,
            tree: plan.tree,
            ...(branch !== undefined && { branch }),
            ...(only && { only }),
          });
          return {
            commit: done.id.slice(0, 10),
            branch: done.on ?? 'none',
            files: done.files,
            ...(details.left.length > 0 && { leftOut: details.left }),
            git: done.said,
          };
        }),
      );
    },
  };
}

/** For the person, who says yes to these too. */
export async function runsWith(
  root: string,
  what: 'commit' | 'push',
): Promise<{ checks?: Checks }> {
  const checks = await checksOf(root, what);
  return checks.names.length > 0 ? { checks } : {};
}

const leftLine = ({ path, why }: { path: string; why: string }) => `${path}: ${why}`;

/** What is wrong in the project is for the agent to read, and not a mistake in this program. */
export async function asFailure<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Problem) throw new PluginFailure('failed', error.message);
    throw error;
  }
}

const some = (all: string[]) =>
  all.length > mostFiles ? [...all.slice(0, mostFiles), `${all.length - mostFiles} more`] : all;

async function overview(commits: Commits, chatId: string): Promise<Json> {
  const { on, isMain, files, left, others, messages } = await commits.look(chatId);
  return {
    branch: on ?? 'none is checked out',
    ...(isMain && { note: 'This is the main branch.' }),
    yours: some(files),
    ...(left.length > 0 && { cannotBeCommitted: some(left.map(leftLine)) }),
    alsoChanged: some(others.map(({ path, kind }) => `${path} (${kind === '??' ? 'new' : kind})`)),
    lastCommits: messages,
  };
}

const longest = 30_000;

async function difference(project: Project, path: string): Promise<Json> {
  if (!project.git) throw new Problem('This project does not use git.');
  if (isSecret(path)) {
    throw new Problem('That file usually holds passwords or keys, so its changes are not shown.');
  }
  const words = ['--literal-pathspecs', 'cat-file', '--filters', `HEAD:${path}`];
  const was = await git(project.root, words);
  const place = await pathIn(project, path);
  if (place === undefined) throw new Problem('That is not in the project.');
  if (isSecret(place)) throw new Problem('That file usually holds passwords or keys.');
  const now = await readFile(join(project.root, place)).catch(() => undefined);
  if (was.code !== 0 && !now) throw new Problem(`There is no ${path}, now or in the last commit.`);
  const [before, after] = [was.code === 0 ? textOf(was.out) : '', now ? textOf(now) : ''];
  if (before === undefined || after === undefined) return { note: 'It is not a text file.' };
  if (before === after) return { note: 'It is as in the last commit.' };
  const text = patch(before, after);
  return text.length > longest
    ? { text: text.slice(0, longest), note: 'This is only the start of it.' }
    : { text };
}
