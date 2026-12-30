import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { Problem } from './problem.js';

/** Whether a path is a folder or in it. Both have to be real paths. */
export function inside(folder: string, path: string): boolean {
  const way = relative(folder, path);
  return way !== '..' && !way.startsWith(`..${sep}`) && !isAbsolute(way);
}

/** Everything Netro Code keeps, outside of every project. */
export const homeFolder = () => process.env['NETRO_CODE_HOME'] || join(homedir(), '.netro-code');

/** A folder that Netro Code works in, usually a git repo. */
export interface Project {
  name: string;
  root: string;
  /** What is kept about it: chats, memory, rules and copies. Never in the repo itself. */
  data: string;
  git: boolean;
}

/** The project that a folder is in: the whole git repo, or the folder itself without one. */
export async function projectAt(folder: string, home = homeFolder()): Promise<Project> {
  const start = await realpath(folder).catch(() => undefined);
  if (!start || !(await stat(start)).isDirectory()) {
    throw new Problem(`There is no folder ${folder}.`);
  }
  const own = await realpath(homedir()).catch(() => homedir());
  let root = start;
  let git = false;
  // A repo that holds all of the home folder, as some keep for their settings, is not the project.
  for (let at = start; !inside(at, own); at = dirname(at)) {
    if (await stat(join(at, '.git')).catch(() => undefined)) {
      root = at;
      git = true;
      break;
    }
    if (dirname(at) === at) break;
  }
  if (inside(root, own)) {
    throw new Problem('Go to the folder of a project first. This one holds all of your files.');
  }
  await mkdir(home, { recursive: true, mode: 0o700 });
  const kept = await realpath(home);
  if (inside(kept, root)) throw new Problem('This folder has the data of Netro Code itself.');
  const name = basename(root) || root;
  const short = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40);
  const id = createHash('sha256').update(root).digest('hex').slice(0, 12);
  return { name, root, data: join(kept, 'projects', `${short}-${id}`), git };
}

const about = (project: Project) => join(project.data, 'project.json');

/** Whether the person said that they trust what is in the folder. */
export async function isTrusted(project: Project): Promise<boolean> {
  try {
    const known = JSON.parse(await readFile(about(project), 'utf8')) as Record<string, unknown>;
    return known['trusted'] === true && known['root'] === project.root;
  } catch {
    return false;
  }
}

/** Every project that the person trusts and that is still there, the last one used first. */
export async function knownProjects(
  home = homeFolder(),
): Promise<{ name: string; root: string }[]> {
  const folder = join(home, 'projects');
  const found = await Promise.all(
    (await readdir(folder).catch(() => [])).map(async (name) => {
      const data = join(folder, name);
      try {
        const known = JSON.parse(await readFile(join(data, 'project.json'), 'utf8')) as {
          root?: unknown;
          trusted?: unknown;
        };
        const { root } = known;
        if (known.trusted !== true || typeof root !== 'string') return [];
        if (!(await stat(root)).isDirectory()) return [];
        // Written each time that the project is opened.
        const { mtimeMs } = await stat(join(data, 'open.db')).catch(() => stat(data));
        return [{ name: basename(root) || root, root, at: mtimeMs }];
      } catch {
        return [];
      }
    }),
  );
  return found
    .flat()
    .sort((a, b) => b.at - a.at)
    .map(({ name, root }) => ({ name, root }));
}

export async function trust(project: Project): Promise<void> {
  await mkdir(project.data, { recursive: true, mode: 0o700 });
  const known = { root: project.root, trusted: true };
  await writeFile(about(project), `${JSON.stringify(known, null, 2)}\n`, { mode: 0o600 });
}
