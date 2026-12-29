// Puts Netro into one file that npm can install. Run after `npm run build`.
//
//   node scripts/pack.mjs <folder>
//
// The runtime is not on npm yet, so it goes into the file. The other libraries do too, joined into
// a few files, which makes installing and starting much faster.
import { execFileSync } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { grammars } from '../dist/code/definitions.js';
import { used } from '../dist/code/plugins.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = resolve(process.argv[2] ?? join(root, 'build'));
const modules = join(root, 'node_modules');
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
/** It is another program on each system, so npm chooses it. */
const outside = ['@vscode/ripgrep'];

const place = await mkdtemp(join(tmpdir(), 'netro-pack-'));
try {
  const plugin = (name) => join(modules, '@netro-runtime', `plugin-${name}`);
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: {
      'dist/app/netro': 'dist/netro.js',
      ...Object.fromEntries(
        used.map((name) => [`plugins/${name}/dist/index`, join(plugin(name), 'dist', 'index.js')]),
      ),
    },
    outdir: place,
    chunkNames: 'dist/chunks/[hash]',
    bundle: true,
    splitting: true,
    minify: true,
    keepNames: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    metafile: true,
    legalComments: 'none',
    // Only for looking into a screen while it is made.
    external: [...outside, 'react-devtools-core'],
    // Some libraries are older than `import`.
    banner: {
      js: "import { createRequire as netroRequire } from 'node:module'; const require = netroRequire(import.meta.url);",
    },
    logLevel: 'warning',
  });
  for (const name of used) {
    const file = 'netro.plugin.json';
    await cp(join(plugin(name), file), join(place, 'plugins', name, file));
  }
  for (const { name, file } of grammars()) await cp(file, join(place, 'grammars', `${name}.wasm`));
  // The part of the sandbox that is not JavaScript, for Linux.
  const seccomp = join(modules, '@anthropic-ai/sandbox-runtime/vendor/seccomp');
  await cp(seccomp, join(place, 'vendor', 'seccomp'), {
    recursive: true,
    filter: (path) => !path.endsWith('.ts'),
  });

  await mkdir(join(place, 'bin'));
  const program = await readFile(join(root, 'bin/netro.js'), 'utf8');
  await writeFile(
    join(place, 'bin/netro.js'),
    program.replace('../dist/netro.js', '../dist/app/netro.js'),
  );
  await chmod(join(place, 'bin/netro.js'), 0o755);
  for (const name of ['LICENSE', 'README.md']) await cp(join(root, name), join(place, name));
  await writeFile(
    join(place, 'LIBRARIES.txt'),
    await licences([...Object.keys(metafile.inputs), 'node_modules/@vscode/tree-sitter-wasm/x']),
  );

  const { name, version, description, license, type, engines, bin, ...own } = await json(
    join(root, 'package.json'),
  );
  const dependencies = {};
  // Exactly what was tested.
  for (const one of outside)
    dependencies[one] = (await json(join(modules, one, 'package.json'))).version;
  const made = {
    ...{ name, version, private: own.private, description, license, type, engines, bin },
    dependencies,
  };
  await writeFile(join(place, 'package.json'), `${JSON.stringify(made, null, 2)}\n`);
  await mkdir(out, { recursive: true });
  execFileSync('npm', ['pack', '--silent', '--ignore-scripts', '--pack-destination', out], {
    cwd: place,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
} finally {
  await rm(place, { recursive: true, force: true, maxRetries: 10 });
}

/** The licences of the libraries say that they have to go with every copy. */
async function licences(files) {
  const folders = new Set();
  for (const file of files) {
    const parts = file.split(/[\\/]/);
    const at = parts.lastIndexOf('node_modules');
    if (at === -1) continue;
    folders.add(parts.slice(0, at + (parts[at + 1].startsWith('@') ? 3 : 2)).join(sep));
  }
  const texts = [];
  for (const folder of [...folders].sort()) {
    const { name, version, license } = await json(join(root, folder, 'package.json'));
    if (name.startsWith('@netro-')) continue;
    const names = (await readdir(join(root, folder))).filter((one) =>
      /^(licen[cs]e|notice|copying)/i.test(one),
    );
    const all = await Promise.all(names.map((one) => readFile(join(root, folder, one), 'utf8')));
    texts.push([`${name} ${version} (${license})`, ...all.map((text) => text.trim())].join('\n\n'));
  }
  return `Netro has these libraries in it:\n\n${texts.join(`\n\n${'-'.repeat(80)}\n\n`)}\n`;
}
