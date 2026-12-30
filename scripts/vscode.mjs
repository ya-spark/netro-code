// Puts the VS Code extension into one file, which VS Code can install.
//
//   node scripts/vscode.mjs <folder>
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVSIX } from '@vscode/vsce';
import { build } from 'esbuild';
import { licences } from './licences.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const place = join(root, 'editors', 'vscode');
const file = join(resolve(process.argv[2] ?? join(root, 'build')), 'netro-code.vsix');
const both = {
  absWorkingDir: place,
  bundle: true,
  minify: true,
  metafile: true,
  logLevel: 'warning',
};

await rm(join(place, 'out'), { recursive: true, force: true });
const made = await Promise.all([
  build({
    ...both,
    entryPoints: ['src/extension.ts'],
    outfile: 'out/extension.js',
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['vscode'],
  }),
  build({
    ...both,
    entryPoints: ['src/web/view.ts', 'src/web/usage.ts'],
    outdir: 'out',
    format: 'iife',
    target: 'chrome140',
  }),
]);
// From the folder that it was built in.
const used = made
  .flatMap(({ metafile }) => Object.keys(metafile.inputs))
  .map((path) => relative(root, join(place, path)));
await Promise.all([
  writeFile(join(place, 'out/LIBRARIES.txt'), await licences(used, 'This extension')),
  ...['view.css', 'usage.css'].map((name) =>
    cp(join(place, 'src/web', name), join(place, 'out', name)),
  ),
  cp(join(root, 'LICENSE'), join(place, 'LICENSE')),
]);
await mkdir(join(file, '..'), { recursive: true });
await createVSIX({ cwd: place, packagePath: file, dependencies: false });
console.log(file);
