import { spawn } from 'node:child_process';
import { lstat, readdir, realpath, stat } from 'node:fs/promises';
import { devNull, homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Problem } from './problem.js';
import { inside } from './project.js';

export interface GitResult {
  code: number;
  out: Buffer;
  error: string;
}

interface GitOptions {
  input?: Buffer;
  env?: Record<string, string>;
  patience?: number;
  /** For a commit and a push, which a person has allowed: the checks of the project run. */
  checks?: boolean;
}

/** Runs the git that the user has, without the programs that a project names in its settings. */
export async function git(
  root: string,
  words: string[],
  { checks = false, env, ...options }: GitOptions = {},
): Promise<GitResult> {
  const settings = await settingsOf(root);
  return run(root, words, { ...options, env: { ...safely(settings, root, checks), ...env } });
}

function run(root: string, words: string[], { input, env, patience }: GitOptions = {}) {
  return new Promise<GitResult>((done, failed) => {
    // A repo can name a program there that git would start by itself.
    const child = spawn('git', ['-c', 'core.fsmonitor=false', ...words], {
      cwd: root,
      windowsHide: true,
      ...(patience !== undefined && { timeout: patience }),
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
    });
    const out: Buffer[] = [];
    let error = '';
    child.stdout.on('data', (part: Buffer) => out.push(part));
    child.stderr.setEncoding('utf8').on('data', (part: string) => (error += part));
    // It may end before it has read everything.
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
    child.once('error', failed);
    child.once('close', (code) => done({ code: code ?? 1, out: Buffer.concat(out), error }));
  });
}

interface Setting {
  /** The file it is in, if it is in one. */
  file: string | undefined;
  /** Whether it comes with the project, and not from the user. */
  ofProject: boolean;
  /** In small letters, but for the name in the middle. */
  key: string;
  value: string;
}

const known = new Map<string, { at: number; settings: Promise<Setting[]> }>();

/** All that git is told about this folder. Kept for a moment, as one tool asks git many times. */
function settingsOf(root: string): Promise<Setting[]> {
  const before = known.get(root);
  if (before && Date.now() - before.at < 300) return before.settings;
  const settings = readSettings(root);
  known.set(root, { at: Date.now(), settings });
  settings.catch(() => known.delete(root));
  return settings;
}

async function readSettings(root: string): Promise<Setting[]> {
  const words = ['config', '--list', '-z', '--show-scope', '--show-origin'];
  const { code, out, error } = await run(root, words);
  if (code !== 0) {
    throw new Problem(
      /unknown option/.test(error)
        ? 'This git is too old. Netro Code needs 2.31 or newer.'
        : `Git cannot read its settings: ${error.trim()}`,
    );
  }
  const parts = out.toString('utf8').split('\0');
  const settings: Setting[] = [];
  for (let at = 0; at + 2 < parts.length; at += 3) {
    const [scope, origin, line] = [parts[at]!, parts[at + 1]!, parts[at + 2]!];
    const end = line.indexOf('\n');
    const file = origin.startsWith('file:') ? resolve(root, origin.slice(5)) : undefined;
    settings.push({
      file,
      ofProject:
        scope === 'local' || scope === 'worktree' || (file !== undefined && inside(root, file)),
      key: end < 0 ? line : line.slice(0, end),
      value: end < 0 ? '' : line.slice(end + 1),
    });
  }
  return settings;
}

/** The name in the middle of a key, such as "lfs" in "filter.lfs.clean". */
const middle = (key: string) => key.slice(key.indexOf('.') + 1, key.lastIndexOf('.'));

/** Git LFS and git-crypt, which are programs of the computer and not of the project. */
function isKnown(command: string, root: string): boolean {
  if (/[;&|`$<>\n\\]/.test(command)) return false;
  if (/^git[ -]lfs /.test(command)) return true;
  const [, quoted, bare] = /^(?:"([^"]+)"|'?([^\s"']+)'?)(?:\s|$)/.exec(command) ?? [];
  const program = quoted ?? bare ?? '';
  if (!['git-crypt', 'git-lfs'].includes(basename(program))) return false;
  return program === basename(program) || (isAbsolute(program) && !inside(root, program));
}

/** Filters that the project itself brings. They are programs, so they are left out. */
function ownFilters(settings: Setting[], root: string): Set<string> {
  return new Set(
    settings
      .filter(({ key }) => /^filter\..+\.(clean|smudge|process)$/s.test(key))
      .filter(({ ofProject, value }) => ofProject && value !== '' && !isKnown(value, root))
      .map(({ key }) => middle(key)),
  );
}

/** What git is told on top of its settings, so that nothing runs that nobody said yes to. */
function safely(settings: Setting[], root: string, checks: boolean): Record<string, string> {
  const more: [string, string][] = [
    ['gc.auto', '0'],
    ['maintenance.auto', 'false'],
    ['submodule.recurse', 'false'],
    ['diff.ignoreSubmodules', 'dirty'],
    ['log.showSignature', 'false'],
  ];
  for (const name of ownFilters(settings, root)) {
    for (const kind of ['clean', 'smudge', 'process']) more.push([`filter.${name}.${kind}`, '']);
    more.push([`filter.${name}.required`, 'false']);
  }
  const usual: Record<string, string> = {
    'gpg.program': 'gpg',
    'gpg.openpgp.program': 'gpg',
    'gpg.x509.program': 'gpgsm',
    'gpg.ssh.program': 'ssh-keygen',
    'gpg.ssh.defaultkeycommand': '',
  };
  for (const { ofProject, key } of settings) {
    if (ofProject && usual[key] !== undefined) more.push([key, usual[key]]);
    if (!checks && /^hook\..+\.command$/s.test(key)) {
      more.push([`hook.${middle(key)}.enabled`, 'false']);
    }
  }
  if (!checks) more.push(['core.hooksPath', devNull]);
  const before = Number(process.env['GIT_CONFIG_COUNT'] ?? 0) || 0;
  return {
    // Not as "-c", where a name with "=" in it would be read as something else.
    ...Object.fromEntries(
      more.flatMap(([key, value], at) => [
        [`GIT_CONFIG_KEY_${before + at}`, key],
        [`GIT_CONFIG_VALUE_${before + at}`, value],
      ]),
    ),
    GIT_CONFIG_COUNT: String(before + more.length),
    // It would get what is missing from a server, with the programs that are named for that.
    ...(!checks && { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' }),
  };
}

/** Those of these files that a program of the project would change on their way into git. */
export async function filtered(root: string, paths: string[]): Promise<Map<string, string>> {
  const own = ownFilters(await settingsOf(root), root);
  if (own.size === 0 || paths.length === 0) return new Map();
  const input = Buffer.from(paths.map((path) => `${path}\0`).join(''));
  const { out } = await git(root, ['check-attr', '-z', '--stdin', 'filter'], { input });
  const parts = out.toString('utf8').split('\0');
  const found = new Map<string, string>();
  for (let at = 0; at + 2 < parts.length; at += 3) {
    if (own.has(parts[at + 2]!)) found.set(parts[at]!, parts[at + 2]!);
  }
  return found;
}

/** Where git looks for the checks of a project, which it runs by itself. */
async function hooksFolder(root: string): Promise<string | undefined> {
  const { code, out } = await run(root, ['rev-parse', '--git-path', 'hooks']);
  return code === 0 ? resolve(root, out.toString('utf8').trim()) : undefined;
}

/** Husky keeps the files that git starts in "_", and the checks themselves beside it. */
const checksFolder = (hooks: string) => (basename(hooks) === '_' ? dirname(hooks) : hooks);

export type Checks = {
  names: string[];
  /** Files of the project that these are in and that are not as in the last commit. */
  changed: string[];
};

const ofCommit = ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit'];

/** What runs by itself, outside of the sandbox, when this is done. */
export async function checksOf(root: string, what: 'commit' | 'push'): Promise<Checks> {
  const wanted = what === 'push' ? ['pre-push'] : ofCommit;
  const names = new Set<string>();
  const changed: string[] = [];
  const hooks = await hooksFolder(root);
  if (hooks !== undefined) {
    const folder = checksFolder(hooks);
    const there: string[] = await readdir(hooks).catch(() => []);
    const real: string[] = folder === hooks ? there : await readdir(folder).catch(() => []);
    for (const name of wanted) {
      // On Windows, no file says whether it can be run.
      const runs =
        process.platform === 'win32' ||
        ((await stat(join(hooks, name)).catch(() => undefined))?.mode ?? 0) & 0o111;
      if (there.includes(name) && real.includes(name) && runs) names.add(name);
    }
    if (names.size > 0 && inside(root, folder) && folder !== root) {
      const path = relative(root, folder).split(sep).join('/');
      const words = ['--literal-pathspecs', 'status', '--porcelain=v1', '-z', '--no-renames'];
      const { out } = await git(root, [...words, '--untracked-files=all', '--', path]);
      const lines = out.toString('utf8').split('\0').filter(Boolean);
      changed.push(...lines.map((line) => line.slice(3)));
    }
  }
  // Newer versions of git have them in the settings too.
  const settings = await settingsOf(root);
  for (const { key, value } of settings) {
    if (!/^hook\..+\.event$/s.test(key) || !wanted.includes(value)) continue;
    names.add(`${value} (${middle(key)})`);
  }
  return { names: [...names], changed };
}

/**
 * What tells git to run something: its own folder, settings that are kept in the project, and the
 * folder with the checks. A command in the sandbox may not change these, as git would run what is
 * in there later, outside.
 */
export async function guarded(root: string): Promise<string[]> {
  const own = join(root, '.git');
  // Also if there is none yet, so that no command makes one that is trusted afterwards.
  const found = new Set([own]);
  if (!(await lstat(own).catch(() => undefined))) return [...found];
  const add = async (path: string) => {
    if (!inside(root, path) || path === root || inside(own, path)) return;
    found.add(path);
    const real = await realpath(path).catch(() => path);
    if (inside(root, real) && real !== root) found.add(real);
  };
  const places = ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'];
  const { code, out } = await run(root, places);
  // Not a repo, only a folder with that name.
  if (code !== 0) return [...found];
  for (const line of out.toString('utf8').split('\n').filter(Boolean)) await add(resolve(line));

  for (const { file, key, value } of await readSettings(root)) {
    if (file !== undefined) await add(file);
    // Also one that is not there yet, or does not count now.
    if (file === undefined || !/^include(if\..+)?\.path$/s.test(key)) continue;
    const path = value.startsWith('~/') ? join(homedir(), value.slice(2)) : value;
    await add(resolve(dirname(file), path));
  }
  const hooks = await hooksFolder(root);
  if (hooks === root) for (const name of [...ofCommit, 'pre-push']) await add(join(root, name));
  else if (hooks !== undefined) {
    const folder = checksFolder(hooks);
    await add(folder === root ? hooks : folder);
  }
  return [...found];
}
