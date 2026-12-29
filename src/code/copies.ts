import { createHash, randomUUID } from 'node:crypto';
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  rmdir,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { promisify } from 'node:util';
import { zstdCompress, zstdDecompress } from 'node:zlib';
import { git } from './git.js';
import { Problem } from './problem.js';
import { inside, type Project } from './project.js';
import { ripgrep } from './search.js';
import { each } from './turns.js';

const pack = promisify(zstdCompress);
const unpack = promisify(zstdDecompress);

/** A file as it was. */
export type State = { hash: string; mode: number } | { link: string };
/** By path from the root of the project, with "/". `null` is for a file that was not there. */
export type Files = Map<string, State | null>;

/** A larger file is not copied, so it cannot be put back. */
const largest = 50_000_000;

const same = (a: State | null | undefined, b: State | null | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export { same as sameState };

/** Copies of the files of a project, kept in the data of Netro Code and never in the repo. */
export class Copies {
  /** What was seen of each file, so that only those that changed are read again. */
  private readonly seen = new Map<string, { stamp: string; state: State }>();
  private readonly folder: string;

  constructor(private readonly project: Pick<Project, 'root' | 'data' | 'git'>) {
    this.folder = join(project.data, 'copies');
  }

  /** What git tracks and every new file, or all that no ignore file leaves out. */
  async list(): Promise<string[]> {
    return this.listIn(this.project.root, '');
  }

  private async listIn(root: string, before: string): Promise<string[]> {
    const words = ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];
    const listed =
      this.project.git || before !== '' ? await git(root, words).catch(() => undefined) : undefined;
    const paths: string[] = [];
    if (listed?.code === 0) {
      const own = new Set(listed.out.toString('utf8').split('\0').filter(Boolean));
      for (const path of own) {
        // A repo in this repo is only a folder to git.
        const isRepo =
          path.endsWith('/') ||
          (await lstat(join(root, path)).catch(() => undefined))?.isDirectory();
        if (!isRepo) paths.push(before + path);
        else {
          const inner = path.replace(/\/$/, '');
          paths.push(...(await this.listIn(join(root, inner), `${before}${inner}/`)));
        }
      }
      return paths;
    }
    await ripgrep(root, ['--files'], (line) => {
      paths.push(before + line.replace(/\r$/, '').split(sep).join('/'));
    });
    return paths;
  }

  /** How these files are now, or all of them, with a copy of each. */
  async take(paths?: string[]): Promise<Files> {
    const files: Files = new Map();
    await mkdir(this.folder, { recursive: true, mode: 0o700 });
    await each(paths ?? (await this.list()), async (path) => {
      const state = await this.state(path);
      if (state !== undefined) files.set(path, state);
    });
    return files;
  }

  /** Nothing for what cannot be copied, such as a file that is too large. */
  async state(path: string): Promise<State | null | undefined> {
    const full = join(this.project.root, path);
    try {
      const found = await lstat(full, { bigint: true });
      if (found.isSymbolicLink()) return { link: await readlink(full) };
      if (!found.isFile() || found.size > largest) return undefined;
      const stamp = `${found.size} ${found.mtimeNs} ${found.ctimeNs} ${found.ino} ${found.mode}`;
      const before = this.seen.get(path);
      if (before?.stamp === stamp) return before.state;
      const bytes = await readFile(full);
      const state = {
        hash: createHash('sha256').update(bytes).digest('hex'),
        mode: Number(found.mode) & 0o777,
      };
      await this.keep(state.hash, bytes);
      // One written just now could change again without looking different.
      if (Date.now() - Number(found.mtimeMs) > 2000) this.seen.set(path, { stamp, state });
      return state;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT' || code === 'ENOTDIR') return null;
      if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') return undefined;
      throw error;
    }
  }

  private place = (hash: string) => join(this.folder, hash.slice(0, 2), hash);

  private async keep(hash: string, bytes: Buffer): Promise<void> {
    const place = this.place(hash);
    if (await lstat(place).catch(() => undefined)) return;
    await mkdir(dirname(place), { recursive: true, mode: 0o700 });
    const unfinished = `${place}.${randomUUID()}`;
    await writeFile(unfinished, await pack(bytes), { mode: 0o600 });
    await rename(unfinished, place);
  }

  /** Keeps a file that is not in the project yet. */
  async add(bytes: Buffer, mode: number): Promise<State> {
    const hash = createHash('sha256').update(bytes).digest('hex');
    await this.keep(hash, bytes);
    return { hash, mode };
  }

  async read(state: State | null): Promise<Buffer | undefined> {
    if (state === null || 'link' in state) return undefined;
    return unpack(await readFile(this.place(state.hash)));
  }

  /** Makes a file as it was, bytes and permissions, or takes it away. */
  async putBack(path: string, state: State | null): Promise<void> {
    const { root } = this.project;
    const full = join(root, path);
    // The folder may have become a link that leads somewhere else.
    let near = dirname(full);
    while (!(await lstat(near).catch(() => undefined))) near = dirname(near);
    if (!inside(root, await realpath(near))) {
      throw new Problem(`${path} leads out of the project now, so it was left as it is.`);
    }
    this.seen.delete(path);
    if (state === null) {
      await rm(full, { force: true });
      await this.clear(dirname(full));
      return;
    }
    await mkdir(dirname(full), { recursive: true });
    const unfinished = join(dirname(full), `.${randomUUID()}.part`);
    try {
      if ('link' in state) await symlink(state.link, unfinished);
      else {
        await writeFile(unfinished, (await this.read(state))!, { flag: 'wx' });
        await chmod(unfinished, state.mode);
      }
      await rename(unfinished, full);
    } finally {
      await rm(unfinished, { force: true });
    }
  }

  /** Git knows no empty folders, so those that a removed file leaves go too. */
  private async clear(folder: string): Promise<void> {
    if (folder === this.project.root) return;
    try {
      await rmdir(folder);
    } catch {
      // There is something else in it.
      return;
    }
    await this.clear(dirname(folder));
  }

  /** Deletes the copies that no step needs any more. */
  async tidy(needed: Set<string>): Promise<void> {
    for (const part of await readdir(this.folder).catch(() => [])) {
      for (const name of await readdir(join(this.folder, part)).catch(() => [])) {
        if (!needed.has(name)) await rm(join(this.folder, part, name), { force: true });
      }
    }
  }
}
