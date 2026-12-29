import { lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Id } from '@netro-runtime/contracts';
import type { State } from './copies.js';
import { filtered, git, type GitResult } from './git.js';
import { Problem } from './problem.js';
import type { Project } from './project.js';
import type { Change, Step, Steps } from './steps.js';

/** A file in git: what it holds, by the name that git gave it, and its kind. */
interface Entry {
  mode: string;
  id: string;
}

/** What a chat changed that is not in a commit yet. */
export interface Plan {
  /** Where the commit goes. Nothing if no branch is checked out. */
  on: string | undefined;
  isMain: boolean;
  files: string[];
  /** Files of the chat that cannot go in, and why. */
  left: { path: string; why: string }[];
  /** The name git gives to all files as they would be, so that nothing else is committed. */
  tree: string;
}

interface Made extends Plan {
  head: string | undefined;
  entries: Map<string, Entry | null>;
}

const windows = process.platform === 'win32';
/** The checks of a project can take long, but not for ever. */
const patience = 15 * 60_000;
const nothing = '0'.repeat(40);

const lines = (result: GitResult) => result.out.toString('utf8').split('\0').filter(Boolean);
const said = ({ out, error }: GitResult) =>
  [out.toString('utf8').trim(), error.trim()].filter(Boolean).join('\n');

/** Commits what a chat changed, and nothing else, with the git that the user has. */
export class Commits {
  constructor(
    private readonly project: Project,
    private readonly steps: Steps,
  ) {}

  private async git(words: string[], options?: Parameters<typeof git>[2]): Promise<GitResult> {
    const result = await git(this.project.root, words, options);
    if (result.code !== 0) throw new Problem(`Git says: ${said(result) || 'no reason'}`);
    return result;
  }

  /** The words of an answer, or nothing if git says no. */
  private async ask(words: string[]): Promise<string | undefined> {
    const result = await git(this.project.root, words);
    return result.code === 0 ? result.out.toString('utf8').trim() : undefined;
  }

  private async check(): Promise<void> {
    if (!this.project.git) {
      throw new Problem(
        'This project does not use git, so there are no branches or commits. Everything else works.',
      );
    }
    await this.git(['--version']).catch((error: NodeJS.ErrnoException) => {
      throw error.code === 'ENOENT' ? new Problem('Git is not installed.') : error;
    });
  }

  /** What is checked out. */
  async branch(): Promise<{ on: string | undefined; isMain: boolean }> {
    const on = await this.ask(['symbolic-ref', '--quiet', '--short', 'HEAD']);
    const main = await this.ask(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
    const mains = main ? [main.replace(/^origin\//, '')] : ['main', 'master', 'trunk'];
    return { on, isMain: on !== undefined && mains.includes(on) };
  }

  /** What there is to commit, and what else is changed in the project. */
  async look(chatId: Id) {
    await this.check();
    const plan = await this.plan(chatId);
    const words = ['status', '--porcelain=v1', '-z', '--no-renames', '--ignore-submodules=dirty'];
    const status = lines(await this.git(words));
    const others = status
      .map((line) => ({ path: line.slice(3), kind: line.slice(0, 2).trim() }))
      .filter(({ path }) => !plan.files.includes(path));
    const log = (await this.ask(['log', '-5', '--format=%s'])) ?? '';
    return { ...plan, others, messages: log.split('\n').filter(Boolean) };
  }

  /** The changes of a chat, as they would go into a commit now. */
  async plan(chatId: Id, only?: string[]): Promise<Plan> {
    await this.check();
    return this.inIndex(async (index) => {
      const { entries: _, head: __, ...plan } = await this.make(chatId, index, only);
      return plan;
    });
  }

  /** With a list of files of its own, so that what the user has prepared stays as it is. */
  private async inIndex<T>(work: (env: Record<string, string>) => Promise<T>): Promise<T> {
    await mkdir(this.project.data, { recursive: true });
    const folder = await mkdtemp(join(this.project.data, 'commit-'));
    try {
      return await work({ GIT_INDEX_FILE: join(folder, 'index') });
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 5 });
    }
  }

  private async make(chatId: Id, env: Record<string, string>, only?: string[]): Promise<Made> {
    const changes = changesOf(await this.steps.all(), chatId);
    const head = await this.ask(['rev-parse', '--quiet', '--verify', 'HEAD^{commit}']);
    await this.git(head ? ['read-tree', head] : ['read-tree', '--empty'], { env });
    const ignored = await this.ignored([...changes.keys()]);
    const filters = await filtered(this.project.root, [...changes.keys()]);
    const entries: Made['entries'] = new Map();
    const left: Plan['left'] = [];
    for (const [path, own] of [...changes].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const why =
        only && !only.includes(path)
          ? 'It was not asked for.'
          : ignored.has(path)
            ? 'Git ignores it.'
            : (await this.isElsewhere(path))
              ? 'It is in a git repo of its own.'
              : filters.has(path)
                ? `A program of this project, the filter "${filters.get(path)}", changes it on its way into git, and is not run here. The user can commit it.`
                : undefined;
      if (why !== undefined) {
        left.push({ path, why });
        continue;
      }
      const was = await this.entry(head, path);
      const now = await this.with(path, was, own);
      if (typeof now === 'string') left.push({ path, why: now });
      else if (now?.id !== was?.id || now?.mode !== was?.mode) entries.set(path, now);
    }
    await this.put(entries, env);
    const tree = (await this.git(['write-tree'], { env })).out.toString().trim();
    return { ...(await this.branch()), files: [...entries.keys()], left, tree, head, entries };
  }

  private async ignored(paths: string[]): Promise<Set<string>> {
    if (paths.length === 0) return new Set();
    const input = Buffer.from(paths.map((path) => `${path}\0`).join(''));
    // It ends with 1 if none is ignored.
    return new Set(
      lines(await git(this.project.root, ['check-ignore', '-z', '--stdin'], { input })),
    );
  }

  private async isElsewhere(path: string): Promise<boolean> {
    for (let at = dirname(path); at !== '.'; at = dirname(at)) {
      if (await lstat(join(this.project.root, at, '.git')).catch(() => undefined)) return true;
    }
    return false;
  }

  private async entry(commit: string | undefined, path: string): Promise<Entry | null> {
    if (commit === undefined) return null;
    const words = ['--literal-pathspecs', 'ls-tree', '-z', commit, '--', path];
    return entryOf(lines(await this.git(words))[0]);
  }

  /** The text of a file as it is in the folder, such as with the line endings of Windows. */
  private async text(path: string, entry: Entry): Promise<Buffer> {
    if (entry.mode === '120000') return (await this.git(['cat-file', 'blob', entry.id])).out;
    return (await this.git(['cat-file', '--filters', `--path=${path}`, entry.id])).out;
  }

  private async write(path: string, text: Buffer, mode: string): Promise<Entry> {
    const how = mode === '120000' ? ['--no-filters'] : [`--path=${path}`];
    const { out } = await this.git(['hash-object', '-w', '--stdin', ...how], { input: text });
    return { mode, id: out.toString().trim() };
  }

  /** A file with these changes in it, or why they do not go in. */
  private async with(path: string, was: Entry | null, changes: Change[]) {
    if (was === null && changes[0]!.before !== null) {
      return 'You made it, and git does not have it yet. Commit it yourself first.';
    }
    let now = was;
    for (const { before, after } of changes) {
      if (after === null) {
        now = null;
        continue;
      }
      const theirs = await this.bytes(after);
      const mode = modeOf(before, after, now);
      if (now === null || before === null) {
        const made = await this.write(path, theirs, mode);
        if (now !== null && now.id !== made.id) return 'Another file is there in git by now.';
        now = made;
        continue;
      }
      const base = await this.bytes(before);
      const ours = await this.text(path, now);
      const text = await this.merged(ours, base, theirs);
      if (text === undefined) return 'Your own changes, not committed yet, are in the same lines.';
      now = await this.write(path, text, mode);
    }
    return now;
  }

  private async bytes(state: State): Promise<Buffer> {
    if ('link' in state) return Buffer.from(state.link);
    return (await this.steps.copies.read(state))!;
  }

  /** What is in `ours`, with the change from `base` to `theirs`. Nothing if they do not fit. */
  private async merged(ours: Buffer, base: Buffer, theirs: Buffer): Promise<Buffer | undefined> {
    if (ours.equals(base) || ours.equals(theirs)) return theirs;
    if (base.equals(theirs)) return ours;
    const folder = await mkdtemp(join(this.project.data, 'merge-'));
    try {
      const names = ['ours', 'base', 'theirs'].map((name) => join(folder, name));
      await Promise.all([ours, base, theirs].map((text, at) => writeFile(names[at]!, text)));
      const { code, out } = await git(folder, ['merge-file', '-p', '-q', ...names]);
      // Otherwise it is how many did not fit, or 255 for what is not text.
      return code === 0 ? out : undefined;
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 5 });
    }
  }

  private async put(entries: Made['entries'], env?: Record<string, string>): Promise<void> {
    if (entries.size === 0) return;
    // Those that go come first, as a file can take the place of a folder.
    const sorted = [...entries].sort(([, a], [, b]) => Number(a !== null) - Number(b !== null));
    const input = sorted
      .map(([path, entry]) => `${entry?.mode ?? '0'} ${entry?.id ?? nothing}\t${path}\0`)
      .join('');
    await this.git(['update-index', '-z', '--index-info'], {
      input: Buffer.from(input),
      ...(env && { env }),
    });
  }

  /** Why no new commit can be made now. */
  private async refuseIfBusy(): Promise<void> {
    const signs = {
      MERGE_HEAD: 'merge',
      CHERRY_PICK_HEAD: 'cherry-pick',
      REVERT_HEAD: 'revert',
      'rebase-merge': 'rebase',
      'rebase-apply': 'rebase',
    };
    for (const [name, what] of Object.entries(signs)) {
      const path = await this.ask(['rev-parse', '--path-format=absolute', '--git-path', name]);
      if (path && (await lstat(path).catch(() => undefined))) {
        throw new Problem(`A ${what} is not finished in this repo. The user has to end it first.`);
      }
    }
  }

  /** Says no to a new branch that git would not make. */
  async checkBranch(name: string): Promise<void> {
    if (name.startsWith('-') || (await this.ask(['check-ref-format', '--branch', name])) !== name) {
      throw new Problem(`"${name}" cannot be the name of a branch.`);
    }
    if (
      (await this.ask(['rev-parse', '--quiet', '--verify', `refs/heads/${name}`])) !== undefined
    ) {
      throw new Problem(`There is a branch "${name}" already. Choose another name.`);
    }
  }

  /** Commits exactly what `tree` is the name of. The checks of the project run as always. */
  async commit(
    chatId: Id,
    wanted: { message: string; branch?: string; only?: string[]; tree: string },
  ): Promise<{ id: string; on: string | undefined; files: string[]; said: string }> {
    await this.check();
    await this.refuseIfBusy();
    const { message, branch, only, tree } = wanted;
    if (branch !== undefined) await this.checkBranch(branch);
    return this.inIndex(async (env) => {
      const made = await this.make(chatId, env, only);
      if (made.files.length === 0) throw new Problem('There is nothing to commit.');
      if (made.tree !== tree) throw new Problem('The files changed meanwhile. Look again.');
      if (branch !== undefined) await this.git(['switch', '--quiet', '--create', branch]);
      const result = await git(this.project.root, ['commit', '--file=-', '--cleanup=strip'], {
        input: Buffer.from(message),
        env,
        patience,
        checks: true,
      });
      if (result.code !== 0) {
        if (branch !== undefined) await this.leave(branch, made);
        throw new Problem(
          `Nothing was committed. Git, or a check of the project that runs before a commit, says:\n${said(result).slice(-4000) || 'It took too long.'}`,
        );
      }
      const id = (await this.git(['rev-parse', 'HEAD'])).out.toString().trim();
      await this.follow(made.head, id);
      await this.mark(chatId, made);
      return { id, on: branch ?? made.on, files: made.files, said: said(result).slice(-2000) };
    });
  }

  /** Back to where it was, as if the new branch had never been made. */
  private async leave(branch: string, { on, head }: Made): Promise<void> {
    if (on === undefined) await this.git(['switch', '--quiet', '--detach', head!]);
    else await this.git(['symbolic-ref', 'HEAD', `refs/heads/${on}`]);
    if (head !== undefined) await this.git(['branch', '--quiet', '-D', branch]);
  }

  /**
   * What the user has prepared for their own next commit gets the new changes too. Otherwise git
   * would think that they want to take them back.
   */
  private async follow(before: string | undefined, after: string): Promise<void> {
    const words = ['diff-tree', '--root', '--no-commit-id', '--name-only', '--no-renames'];
    const paths = lines(await this.git([...words, '-r', '-z', after]));
    const entries: Made['entries'] = new Map();
    for (const path of paths) {
      const [was, is] = [await this.entry(before, path), await this.entry(after, path)];
      const listed = ['--literal-pathspecs', 'ls-files', '--stage', '-z', '--', path];
      const own = entryOf(lines(await this.git(listed))[0]);
      if (own?.id === was?.id) entries.set(path, is);
      else if (own && was && is) {
        const texts = await Promise.all([own, was, is].map((entry) => this.text(path, entry)));
        const text = await this.merged(texts[0]!, texts[1]!, texts[2]!);
        if (text) entries.set(path, await this.write(path, text, own.mode));
      }
    }
    await this.put(entries);
    // Only so that the next "git status" is fast. It ends with 1 if there are other changes.
    await git(this.project.root, ['update-index', '-q', '--refresh']);
  }

  /** Steps with a file that was left out are looked at again the next time. */
  private async mark(chatId: Id, { left }: Made): Promise<void> {
    const out = new Set(left.map(({ path }) => path));
    const done = (await this.steps.all()).filter(
      (step) =>
        step.chatId === chatId &&
        step.kind !== 'undo' &&
        !Object.keys(step.changes).some((path) => out.has(path)),
    );
    const ids = (steps: Step[]) => steps.map(({ id }) => id);
    await this.steps.mark(ids(done.filter(({ undone }) => !undone)), 'committed');
    await this.steps.mark(ids(done.filter(({ undone }) => undone)), 'not committed');
  }
}

/** What to do to each file, in order, to have the work of a chat that is not committed yet. */
function changesOf(all: Step[], chatId: Id): Map<string, Change[]> {
  const found = new Map<string, Change[]>();
  const add = (path: string, change: Change) =>
    found.set(path, [...(found.get(path) ?? []), change]);
  const own = all.filter((step) => step.kind !== 'undo' && step.chatId === chatId);
  // One that was committed and then undone has to come out again, the last one first.
  for (const step of own.filter(({ undone, committed }) => undone && committed).reverse()) {
    const since = all.slice(all.indexOf(step));
    for (const [path, { before, after }] of Object.entries(step.changes)) {
      // Unless the undo left that file as it was.
      if (since.some(({ kind, changes }) => kind === 'undo' && changes[path]))
        add(path, { before: after, after: before });
    }
  }
  for (const step of own.filter(({ undone, committed }) => !undone && !committed)) {
    for (const [path, change] of Object.entries(step.changes)) add(path, change);
  }
  return found;
}

function modeOf(before: State | null, after: State, now: Entry | null): string {
  if ('link' in after) return '120000';
  const runs = (state: State | null) =>
    state !== null && 'mode' in state && (state.mode & 0o100) > 0;
  // Windows does not know which files can be run, so there git decides.
  const same = windows || runs(before) === runs(after);
  if (now !== null && now.mode !== '120000' && same) return now.mode;
  return !windows && runs(after) ? '100755' : '100644';
}

/** From `ls-tree` ("mode kind id path") and `ls-files` ("mode id stage path"). */
function entryOf(line: string | undefined): Entry | null {
  if (line === undefined) return null;
  const [mode, second, third] = line.split('\t')[0]!.split(' ');
  return { mode: mode!, id: /^[0-9a-f]{40,}$/.test(second!) ? second! : third! };
}
