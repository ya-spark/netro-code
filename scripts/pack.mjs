// Puts Netro into one file that npm can install. Run after `npm run build`.
//
//   node scripts/pack.mjs <folder>
//
// The runtime is not on npm yet, so it goes into the file, with the libraries.
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = resolve(process.argv[2] ?? join(root, 'build'));
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const npm = (cwd, ...words) =>
  execFileSync('npm', words, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });

const place = await mkdtemp(join(tmpdir(), 'netro-pack-'));
try {
  const parts = ['bin', 'dist', 'vendor', 'LICENSE', 'README.md', 'package.json'];
  for (const name of [...parts, 'package-lock.json']) {
    await cp(join(root, name), join(place, name), { recursive: true });
  }
  npm(place, 'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--silent');
  const {
    devDependencies: _,
    scripts: __,
    dependencies,
    ...own
  } = await json(join(root, 'package.json'));
  for (const name of Object.keys(dependencies)) {
    // Exactly what was tested.
    dependencies[name] = (await json(join(place, 'node_modules', name, 'package.json'))).version;
  }
  // npm mixes up what is shared between a library in the file and one outside of it, and installs
  // half of it. So only the program that is another one on each system is outside.
  const bundleDependencies = Object.keys(dependencies).filter((name) => name !== '@vscode/ripgrep');
  const made = { ...own, dependencies, bundleDependencies };
  await writeFile(join(place, 'package.json'), `${JSON.stringify(made, null, 2)}\n`);
  await mkdir(out, { recursive: true });
  npm(place, 'pack', '--silent', '--ignore-scripts', '--pack-destination', out);
} finally {
  await rm(place, { recursive: true, force: true, maxRetries: 10 });
}
