import { readdir, readFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** The licences of the libraries say that they have to go with every copy. */
export async function licences(files, whose) {
  const folders = new Set();
  for (const file of files) {
    const parts = file.split(/[\\/]/);
    const at = parts.lastIndexOf('node_modules');
    if (at === -1) continue;
    folders.add(parts.slice(0, at + (parts[at + 1].startsWith('@') ? 3 : 2)).join(sep));
  }
  const texts = [];
  for (const folder of [...folders].sort()) {
    const { name, version, license } = JSON.parse(
      await readFile(join(root, folder, 'package.json'), 'utf8'),
    );
    if (name.startsWith('@netro-')) continue;
    const names = (await readdir(join(root, folder))).filter((one) =>
      /^(licen[cs]e|notice|copying)/i.test(one),
    );
    const all = await Promise.all(names.map((one) => readFile(join(root, folder, one), 'utf8')));
    texts.push([`${name} ${version} (${license})`, ...all.map((text) => text.trim())].join('\n\n'));
  }
  return `${whose} has these libraries in it:\n\n${texts.join(`\n\n${'-'.repeat(80)}\n\n`)}\n`;
}
