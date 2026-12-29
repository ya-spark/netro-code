import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { rest, say, type Workshop, workshop } from '../testing/engine.js';
import { find, search } from './search.js';

let shop: Workshop;
beforeEach(async () => (shop = await workshop()));
afterEach(() => shop.end());

const files = {
  '.gitignore': 'dist/\n*.log\n',
  '.env': 'KEY=hunter2',
  '.github/check.yml': 'run: checkDate',
  'src/date.ts': 'export function checkDate() {\n  return "€ ü";\n}\n',
  'src/date.test.ts': 'checkDate();\r\n',
  'dist/date.js': 'checkDate()',
  'build.log': 'checkDate',
};

test.each([true, false])('finds text and files, with git %s', async (git) => {
  const project = await shop.project('app', files);
  if (git) execFileSync('git', ['init', '-q'], { cwd: project.root });
  expect(await search(project, { text: 'checkdate' })).toEqual({
    found: {
      '.github/check.yml': '1:run: checkDate',
      'src/date.test.ts': '1:checkDate();',
      'src/date.ts': '1:export function checkDate() {',
    },
  });
  expect(await search(project, { text: 'checkdate', files: '*.ts', path: 'src' })).toMatchObject({
    found: { 'src/date.ts': expect.anything() },
  });
  const only = async (more: object) =>
    Object.keys(
      ((await search(project, { text: 'checkDate', ...more })) as { found: object }).found,
    );
  expect(await only({ files: 'src/**/*.test.ts' })).toEqual(['src/date.test.ts']);
  // A pattern does not bring back what is ignored.
  expect(await only({ files: '*.log' })).toEqual([]);
  expect(await only({ files: '*.js' })).toEqual([]);
  expect(await search(project, { text: '€ ü' })).toEqual({
    found: { 'src/date.ts': '2:  return "€ ü";' },
  });
  expect(await search(project, { text: 'check.*\\(\\) \\{', regex: true })).toMatchObject({
    found: { 'src/date.ts': expect.anything() },
  });
  expect(await search(project, { text: 'hunter2' })).toMatchObject({
    found: {},
    note: 'Nothing was found.',
  });
  await expect(search(project, { text: '(', regex: true })).rejects.toThrow('regex parse error');

  expect(await find(project, {})).toEqual({
    files: ['.github/check.yml', '.gitignore', 'src/date.test.ts', 'src/date.ts'],
  });
  expect(await find(project, { name: 'DATE' })).toEqual({
    files: ['src/date.test.ts', 'src/date.ts'],
  });
  expect(await find(project, { name: '*.test.ts' })).toEqual({ files: ['src/date.test.ts'] });
});

test('says how much of a long result was left out', async () => {
  const project = await shop.project('app', {
    'a.txt': 'word\n'.repeat(140),
    'b.txt': 'word\n'.repeat(20),
    'c.txt': `word${'x'.repeat(5000)}\n`,
  });
  const result = (await search(project, { text: 'word' })) as { leftOut: string };
  expect(result.leftOut).toContain('11 more lines, in 1 other files');
  expect(JSON.stringify(result).length).toBeLessThan(5000);
});

test('the AI model gets code word for word, and a password only after a yes', async () => {
  const project = await shop.project('app', files);
  const engine = await shop.start(project);
  shop.does(
    ['search_code', { text: 'hunter2' }],
    ['find_files', {}],
    ['search_code', { text: 'x', path: '..' }],
    ['folder_search', { text: 'checkDate' }],
    ['folder_read', { path: 'src/date.ts' }],
    ['folder_read', { path: '.env' }],
  );
  const { job, status } = await say(engine, 'Look around');
  expect(status).toBe('waiting');
  const sent = () => JSON.stringify(shop.ai.requests);
  expect(sent()).toContain('€ ü');
  expect(sent()).toContain('That is not in the project');
  expect(sent()).toContain('no tool called');
  expect(sent()).not.toContain('KEY=');
  expect(shop.ai.requests[0]!.tools!.map(({ function: { name } }) => name)).toEqual(
    expect.arrayContaining([
      'search_code',
      'find_files',
      'folder_read',
      'folder_edit',
      'run_command',
    ]),
  );
  const [waiting] = await engine.runtime.rules.waiting(engine.scope);
  expect(waiting!.action.summary).toBe('Read .env');
  await engine.runtime.rules.answer(engine.scope, waiting!.approvalId, 'allow');
  expect(await rest(engine, job.id)).toMatchObject({ status: 'done' });
  expect(sent()).toContain('KEY=hunter2');
});

test('a search in 50,000 files takes less than two seconds', async () => {
  const project = await shop.project('app');
  for (let folder = 0; folder < 250; folder++) {
    await mkdir(join(project.root, `f${folder}`));
    await Promise.all(
      Array.from({ length: 200 }, (_, n) =>
        writeFile(join(project.root, `f${folder}/n${n}.ts`), `export const v${n} = ${folder};\n`),
      ),
    );
  }
  const since = performance.now();
  expect(await search(project, { text: 'v77 = 99' })).toMatchObject({
    found: { 'f99/n77.ts': expect.anything() },
  });
  // A hosted Windows runner is much slower than a laptop.
  expect(performance.now() - since).toBeLessThan(process.platform === 'win32' ? 20_000 : 2000);
}, 120_000);
