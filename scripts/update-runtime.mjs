// Brings in another version of the runtime that runs the agents.
//
//   node scripts/update-runtime.mjs <folder of netro-runtime>
//
// It builds the packages there, and puts those that Netro Code uses in vendor/.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, copyFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const vendor = join(root, 'vendor');
if (!process.argv[2]) throw new Error('Say where netro-runtime is.');
const from = resolve(process.argv[2]);

/** Netro Code uses one agent framework and one memory, and no AWS. */
const unused = /plugin-(framework-strands|memory-simple|models-bedrock)-/;

const npm = (cwd, ...words) =>
  execFileSync('npm', words, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });

const made = await mkdtemp(join(tmpdir(), 'netro-runtime-'));
npm(from, 'run', 'packages', '--', made);
await rm(vendor, { recursive: true, force: true });
await mkdir(vendor);
const files = {};
for (const file of (await readdir(made)).sort()) {
  if (unused.test(file)) continue;
  await copyFile(join(made, file), join(vendor, file));
  const words = ['-xzOf', file, 'package/package.json'];
  const { name } = JSON.parse(execFileSync('tar', words, { cwd: vendor, encoding: 'utf8' }));
  files[name] = `file:vendor/${file}`;
}
await rm(made, { recursive: true, force: true });

const path = join(root, 'package.json');
const own = JSON.parse(await readFile(path, 'utf8'));
const others = Object.entries(own.dependencies).filter(([, from]) => !from.startsWith('file:'));
own.dependencies = Object.fromEntries(
  [...others, ...Object.entries(files)].sort(([a], [b]) => (a < b ? -1 : 1)),
);
await writeFile(path, `${JSON.stringify(own, null, 2)}\n`);

// npm keeps what is installed and what is in the lock file if the version is the same, even if the
// file is not.
const lockPath = join(root, 'package-lock.json');
const lock = JSON.parse(await readFile(lockPath, 'utf8'));
for (const name of Object.keys(lock.packages)) {
  if (/^node_modules\/@netro-(runtime|gateway)\/[^/]+$/.test(name)) delete lock.packages[name];
}
await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
for (const scope of ['@netro-runtime', '@netro-gateway']) {
  await rm(join(root, 'node_modules', scope), { recursive: true, force: true });
}
await rm(join(root, 'node_modules/.package-lock.json'), { force: true });
npm(root, 'install');
