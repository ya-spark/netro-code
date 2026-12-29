import { spawn } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { isAbsolute, matchesGlob, relative, resolve, sep } from 'node:path';
import {
  type Action,
  type Gateways,
  type Json,
  PluginFailure,
  type ToolInfo,
} from '@netro-runtime/contracts';
import { isSecret, type NetroRuntime } from '@netro-runtime/core';
import { rgPath } from '@vscode/ripgrep';
import { inside, type Project } from './project.js';

/** What the actions here are called in rules and in the history. */
export const codeId = 'code';

const mostLines = 150;
const mostFiles = 300;
const longestLine = 300;
const patience = 20_000;

const text = (description: string) => ({ type: 'string', description });
const where = text('A folder or file to look in. Leave out for the whole project.');
const files = 'Only files like this, such as "*.ts" or "src/**/*.md".';

export const searchTools: ToolInfo[] = [
  {
    name: 'search_code',
    description:
      'Finds text in the files of the project, and gives the files and lines. Fast, so use it first to find your way. It leaves out what git ignores, and files that usually hold passwords.',
    input: {
      type: 'object',
      properties: {
        text: text('The text to find, exactly as it is. Capitals count only if you write some.'),
        regex: { type: 'boolean', description: 'Read the text as a regular expression.' },
        files: text(files),
        path: where,
      },
      required: ['text'],
    },
    effect: 'read',
  },
  {
    name: 'find_files',
    description:
      'Finds files in the project by name. It leaves out what git ignores, and files that usually hold passwords.',
    input: {
      type: 'object',
      properties: {
        name: text(
          'A part of the name or path, such as "date", or a pattern such as "*.test.ts". Leave out for all files.',
        ),
        path: where,
      },
      required: [],
    },
    effect: 'read',
  },
  {
    name: 'find_definitions',
    description:
      'Finds where a function, class, method or type is defined, with its lines. With "path" and no "name", it gives the outline of a file or folder, which is much shorter than reading it. For TypeScript, JavaScript, Python, Go, Java, C#, C, C++, Rust, Ruby and PHP.',
    input: {
      type: 'object',
      properties: {
        name: text('All or a part of its name, such as "formatDate" or "Store.get".'),
        path: where,
      },
      required: [],
    },
    effect: 'read',
  },
];

const names = searchTools.map(({ name }) => name);
/** What each one does, in the words of a rule. */
export const searchWords: Record<string, string> = {
  search_code: 'search the code',
  find_files: 'find files',
  find_definitions: 'find definitions',
};

const invalid = (message: string) => new PluginFailure('invalid', message);

/** Puts these tools beside the others. They go through the permission gate like all of them. */
export function withSearch(
  gateways: Gateways,
  project: Project,
  gate: () => NetroRuntime['gate'],
): Gateways {
  return {
    ...gateways,
    toolsFor: async (scope) => [...searchTools, ...(await gateways.toolsFor(scope))],
    call: async (scope, call) => {
      if (!names.includes(call.tool)) return gateways.call(scope, call);
      const given = (call.input ?? {}) as Record<string, unknown>;
      const string = (name: string) => (typeof given[name] === 'string' ? given[name] : '');
      const wanted = string(call.tool === 'search_code' ? 'text' : 'name');
      if (call.tool === 'search_code' && wanted === '') throw invalid('Give "text".');
      const details = {
        ...(call.tool === 'search_code'
          ? { text: wanted, regex: given['regex'] === true, files: string('files') }
          : { name: wanted }),
        path: string('path'),
      };
      const action: Action = {
        name: `${codeId}.${call.tool}`,
        effect: 'read',
        summary:
          wanted === ''
            ? call.tool === 'find_definitions'
              ? 'Look at the outline'
              : 'List the files'
            : `Look for "${wanted.slice(0, 100)}"`,
        details,
        targets: { folder: [project.root] },
      };
      return gate().act(codeId, scope, call.id, action, async (): Promise<Json> => {
        const path = await placeIn(project, details.path);
        if (call.tool === 'find_definitions') {
          const { named, outline } = await import('./definitions.js');
          return wanted === ''
            ? outline(project, { path })
            : named(project, { name: wanted, path });
        }
        return call.tool === 'search_code'
          ? search(project, {
              text: wanted,
              regex: given['regex'] === true,
              files: string('files'),
              path,
            })
          : find(project, { name: wanted, path });
      });
    },
  };
}

/** From the root of the project, as ripgrep is run there. */
async function placeIn({ root }: Project, given: string): Promise<string> {
  const path = await realpath(resolve(root, given || '.')).catch(() => {
    throw new PluginFailure('not_found', `There is no ${given} in the project.`);
  });
  if (!inside(root, path)) {
    throw new PluginFailure('not_allowed', 'That is not in the project.');
  }
  return relative(root, path) || '.';
}

/** Always with "/", as models write it. */
export const shown = (path: string) =>
  path
    .replace(/^\.[\\/]/, '')
    .split(sep)
    .join('/');

/** A pattern without a folder is for the name alone, wherever the file is. */
function fits(path: string, pattern: string): boolean {
  if (pattern === '') return true;
  return matchesGlob(pattern.includes('/') ? path : path.split('/').at(-1)!, pattern);
}

const always = [
  '--no-config',
  '--hidden',
  '--no-require-git',
  '--glob',
  '!.git',
  '--color',
  'never',
];

/** Runs ripgrep, and gives each line to `take`. Says whether it took too long. */
export function ripgrep(root: string, words: string[], take: (line: string) => void) {
  return new Promise<boolean>((done, failed) => {
    const child = spawn(rgPath, [...always, ...words], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      child.kill();
    }, patience);
    let rest = '';
    let problem = '';
    child.stdout.setEncoding('utf8').on('data', (part: string) => {
      const lines = (rest + part).split('\n');
      rest = lines.pop()!;
      for (const line of lines) take(line);
    });
    child.stderr.setEncoding('utf8').on('data', (part: string) => {
      if (problem.length < 1000) problem += part;
    });
    child.once('error', failed);
    child.once('close', (code) => {
      clearTimeout(timer);
      if (rest !== '') take(rest);
      // 1 is "nothing found". With 2, some files could not be read, or the search was not right.
      if (/regex parse error/.test(problem)) failed(invalid(problem.trim()));
      else if (code === 2 && problem.includes('unrecognized')) failed(new Error(problem));
      else done(late);
    });
  });
}

const tooLong = 'The search took too long, so there may be more. Look in one folder.';

export async function search(
  { root }: Pick<Project, 'root'>,
  wanted: { text: string; regex?: boolean; files?: string; path?: string },
): Promise<Json> {
  const { text, regex = false, files: pattern = '', path = '.' } = wanted;
  const byFile = new Map<string, string[]>();
  const alsoIn = new Set<string>();
  let count = 0;
  let left = 0;
  const words = ['--line-number', '--no-heading', '--null', '--smart-case', '--sort', 'path'];
  words.push('--max-filesize', '5M');
  // Not as --glob, because that would bring back files that git ignores.
  const last = pattern.split('/').at(-1)!;
  if (last !== '' && last !== '**') words.push('--type-add', `wanted:${last}`, '--type', 'wanted');
  if (!regex) words.push('--fixed-strings');
  const late = await ripgrep(root, [...words, '--regexp', text, '--', path], (line) => {
    const end = line.indexOf('\0');
    if (end === -1) return;
    const file = shown(line.slice(0, end));
    if (isSecret(file) || !fits(file, pattern)) return;
    if (count >= mostLines) {
      left++;
      if (!byFile.has(file)) alsoIn.add(file);
      return;
    }
    count++;
    const found = line.slice(end + 1).replace(/\r$/, '');
    const cut = found.length > longestLine ? `${found.slice(0, longestLine)} [line cut]` : found;
    byFile.set(file, [...(byFile.get(file) ?? []), cut]);
  });
  return {
    found: Object.fromEntries([...byFile].map(([file, lines]) => [file, lines.join('\n')])),
    ...(count === 0 && { note: 'Nothing was found.' }),
    ...(left > 0 && {
      leftOut: `${left} more lines, in ${alsoIn.size} other files. Look for less, or in one folder.`,
    }),
    ...(late && { late: tooLong }),
  };
}

/** Every file that is not ignored, without those that usually hold passwords. */
export async function find(
  { root }: Pick<Project, 'root'>,
  { name = '', path = '.' }: { name?: string; path?: string },
): Promise<Json> {
  const isPattern = /[*?[{]/.test(name);
  const part = name.toLowerCase();
  const found: string[] = [];
  let left = 0;
  const late = await ripgrep(root, ['--files', '--sort', 'path', '--', path], (line) => {
    const file = shown(line.replace(/\r$/, ''));
    if (isSecret(file)) return;
    if (isPattern ? !fits(file, name) : !file.toLowerCase().includes(part)) return;
    if (found.length < mostFiles) found.push(file);
    else left++;
  });
  return {
    files: found,
    ...(left > 0 && { leftOut: `${left} more files. Give a name or a folder.` }),
    ...(late && { late: tooLong }),
  };
}

/** From the project, for a path that was written in any way. */
export const fromRoot = ({ root }: Project, path: string) =>
  shown(isAbsolute(path) ? relative(root, path) || '.' : path);
