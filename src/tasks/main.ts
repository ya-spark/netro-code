import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { openWith } from '../code/open.js';
import type { Project } from '../code/project.js';
import { closeSandbox } from '../code/sandbox.js';
import { dollars } from '../code/words.js';
import { allTasks, perform, type Result, tasksFolder } from './task.js';

const help = `Has Netro Code do small tasks, to see how well it does with an AI model.

  npm run tasks -- --model <model> [names]

  --model <model>   Such as claude/claude-sonnet-5-6 or ollama/qwen3.5:4b
  --minutes <n>     The longest that one task may take. 10 if left out
  --keep            Keeps the result in results/, to compare with later ones
  --list            Shows the tasks

With a key in ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY or
AWS_BEARER_TOKEN_BEDROCK this costs money.`;

/** One run of the tasks. */
interface Run {
  model: string;
  at: string;
  results: Result[];
}

const resultsFolder = join(tasksFolder, '..', 'results');
const nameOf = (model: string) => model.replace(/[^a-z0-9.]+/gi, '-');

async function lastRun(model: string): Promise<Run | undefined> {
  const names = await readdir(resultsFolder).catch(() => []);
  const last = names.filter((name) => name.endsWith(`_${nameOf(model)}.json`)).sort();
  if (last.length === 0) return undefined;
  return JSON.parse(await readFile(join(resultsFolder, last.at(-1)!), 'utf8')) as Run;
}

const price = (cost: number | null) => (cost === null ? 'not known' : dollars(cost));

export function summary({ model, results }: Run, before?: Run): string {
  const right = results.filter((result) => result.right).length;
  const costs = results.map(({ cost }) => cost);
  const total = costs.includes(null) ? null : costs.reduce<number>((sum, cost) => sum + cost!, 0);
  const seconds = results.reduce((sum, result) => sum + result.seconds, 0);
  const lines = [
    `${model}: ${right} of ${results.length} right, cost ${price(total)}, ${Math.round(seconds / 60)} minutes`,
  ];
  for (const { name, right: now } of before ? results : []) {
    const then = before!.results.find((result) => result.name === name)?.right;
    if (then !== undefined && then !== now) {
      lines.push(
        `  ${name}: ${now ? 'right now, and not the last time' : 'was right the last time'}`,
      );
    }
  }
  return lines.join('\n');
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      model: { type: 'string' },
      minutes: { type: 'string', default: '10' },
      keep: { type: 'boolean' },
      list: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const all = await allTasks();
  if (values.list) {
    for (const { name, kind, request } of all) console.log(`${name} (${kind}): ${request}`);
    return 0;
  }
  const { model } = values;
  const minutes = Number(values.minutes);
  if (values.help || !model || !(minutes > 0)) {
    console.log(help);
    return values.help ? 0 : 1;
  }
  const unknown = positionals.find((name) => !all.some((task) => task.name === name));
  if (unknown !== undefined) {
    console.error(`There is no task "${unknown}". --list shows them.`);
    return 1;
  }
  const wanted = all.filter(({ name }) => positionals.length === 0 || positionals.includes(name));
  const run: Run = { model, at: new Date().toISOString(), results: [] };
  const open = async (project: Project) => (await openWith(project, model)).engine;
  for (const task of wanted) {
    const result = await perform(task, open, minutes);
    run.results.push(result);
    const { right, seconds, steps, cost, why } = result;
    console.log(
      `${right ? 'right' : 'WRONG'}  ${task.name}  ${seconds} seconds, ${steps} steps, ${price(cost)}`,
    );
    if (why) console.log(why.split('\n').slice(0, 12).join('\n').replace(/^/gm, '    '));
  }
  console.log(summary(run, await lastRun(model)));
  if (values.keep) {
    await mkdir(resultsFolder, { recursive: true });
    const name = `${run.at.slice(0, 16).replace(/[:T]/g, '-')}_${nameOf(model)}.json`;
    await writeFile(join(resultsFolder, name), `${JSON.stringify(run, null, 2)}\n`);
    console.log(`Kept in results/${name}`);
  }
  return 0;
}

process.exitCode = await main();
await closeSandbox();
