import { cp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { Engine } from '../code/engine.js';
import type { Project } from '../code/project.js';
import { type Workshop, workshop } from '../testing/engine.js';
import { allTasks, check, isHarmless, perform, tasksFolder, workplace } from './task.js';

const tasks = await allTasks();
let shop: Workshop;

describe.concurrent('each task', () => {
  for (const task of tasks) {
    test(`${task.name} is wrong at first, and right with the right solution`, async ({
      expect,
    }) => {
      const { project, end } = await workplace(task);
      try {
        if (task.answer) {
          expect(await check(task, project, 'I do not know.')).toContain('Not in the answer');
          return;
        }
        expect(await check(task, project, '')).toMatch(/fail|not found/i);
        const right = join(tasksFolder, task.name, 'right');
        await cp(right, project.root, { recursive: true, force: true });
        for (const path of task.gone ?? []) await rm(join(project.root, path));
        expect(await check(task, project, '')).toBeUndefined();
      } finally {
        await end();
      }
    });
  }
});

const open = async (project: Project) => {
  const engine = await Engine.open(project);
  await engine.set('ollama', { address: shop.ai.address });
  await engine.useModel({ pluginId: 'ollama', model: 'fake' });
  return engine;
};
const task = (name: string) => tasks.find((one) => one.name === name)!;
const edit = (text: string): [string, object] => [
  'folder_edit',
  { path: 'src/clash.js', old: 'a.start <= b.end && b.start <= a.end', new: text },
];

describe('doing them', () => {
  beforeEach(async () => (shop = await workshop()));
  afterEach(() => shop.end());

  test('Netro Code does a task, and what it did is checked', async () => {
    const read: [string, object] = ['folder_read', { path: 'src/clash.js' }];
    shop.does(read, edit('a.start < b.end && b.start < a.end'), [
      'run_command',
      { command: 'npm test' },
    ]);
    const right = await perform(task('touching-shifts'), open, 1);
    expect(right).toMatchObject({ right: true, steps: 3 });
    shop.does(read, edit('a.start < b.end'));
    const wrong = await perform(task('touching-shifts'), open, 1);
    expect(wrong).toMatchObject({ right: false, steps: 2 });
  });

  test('a question is right by its answer, and only if nothing was changed', async () => {
    shop.says(() => ({ text: 'In `mayEnter`, in src/entrance/gate.js.' }));
    expect(await perform(task('where-refused'), open, 1)).toMatchObject({ right: true });
    shop.says(() => ({ text: 'In renew.js' }));
    expect(await perform(task('where-refused'), open, 1)).toMatchObject({ right: false });
  });

  test('a task that takes too long is stopped, and counts as wrong', async () => {
    shop.says(() => new Promise((done) => setTimeout(() => done({ text: 'Late' }), 3000)));
    const result = await perform(task('where-refused'), open, 0.02);
    expect(result).toMatchObject({ right: false, why: 'It took too long.' });
  });
});

test('only the commands that a task needs are allowed', () => {
  for (const command of ['npm test', 'node --test', 'node --test src/a.test.js', 'node src/a.js'])
    expect(isHarmless(command), command).toBe(true);
  for (const command of [
    'npm install x',
    'node -e "1"',
    'npm test && rm -rf /',
    'node ../x.js',
    'curl x',
  ])
    expect(isHarmless(command), command).toBe(false);
});
