import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { isPluginError } from '@netro-runtime/contracts';
import { ask } from './ask.js';
import type { Engine } from './engine.js';
import { providers } from './models.js';
import { openWith } from './open.js';
import { Problem } from './problem.js';
import { homeFolder, isTrusted, type Project, projectAt, trust } from './project.js';
import { closeSandbox } from './sandbox.js';
import { homeOf } from './setup.js';
import { aboutUpdate, program } from './update.js';

const help = `Netro Code works in your own code with you.

  netro code                  Opens a chat in the project you are in
  netro code "a request"      The same, and starts with this

  --continue        Goes on in the last chat of this project
  --trust           Says that you trust the folder you are in
  --model <model>   Such as claude/claude-sonnet-5-6 or ollama/qwen3.5:4b
  --help            Shows this

Without a terminal, such as in a script, it prints the answer to a question and ends.
The first time, it asks for an AI key or a model on your own computer. It also finds a key in
${providers.flatMap(({ variable }) => variable ?? []).join(', ')}, and a model in NETRO_CODE_MODEL.

What it keeps is in ${homeFolder()}, with a copy of files from before each change.
To remove Netro Code: npm uninstall --global netro, and delete that folder. Your projects stay as
they are.`;

/** `netro code`. Gives back the exit code. */
export async function code(words: string[]): Promise<number> {
  try {
    const { values, positionals } = read(words);
    const hasScreen = process.stdin.isTTY && process.stdout.isTTY;
    if (values.help || (positionals.length === 0 && !hasScreen)) {
      console.log(help);
      return 0;
    }
    const project = await projectAt(process.cwd());
    if (!(await isTrusted(project))) {
      if (!values.trust && !(await isFine(project))) return 1;
      await trust(project);
    }
    const { engine, needsSetup } = await openWith(project, values.model);
    try {
      const [last] = await engine.chats();
      const text = positionals.join(' ');
      if (hasScreen) {
        // What was not finished is shown first.
        const open = last && (await engine.unfinished(last.id)).length > 0;
        const { show } = await import('./screen/show.js');
        const news = newsFor(engine);
        await show({
          engine,
          needsSetup,
          news,
          ...(last && (values.continue || open) && { chatId: last.id }),
          ...(text !== '' && { first: text }),
        });
        return 0;
      }
      if (needsSetup) {
        throw new Problem(
          `Netro Code needs an AI model. Run "netro code" in a terminal to set one up.\n\n${help}`,
        );
      }
      const write = (text: string) => void process.stdout.write(text);
      await ask(engine, text, write, values.continue ? last?.id : undefined);
    } finally {
      await engine.close();
      await closeSandbox();
    }
    return 0;
  } catch (error) {
    if (!(error instanceof Problem) && !isPluginError(error)) throw error;
    console.error(error.message);
    return 1;
  }
}

/** What is good to know at the start, when it is known. */
async function newsFor(engine: Engine): Promise<string | undefined> {
  const [update, problem] = await Promise.all([
    aboutUpdate(homeOf(engine.project), await program()),
    engine.sandbox.problem(),
  ]);
  const sandbox =
    problem && `${problem}\nUntil then commands run without one, and you see each one first.`;
  return [update, sandbox].filter(Boolean).join('\n') || undefined;
}

function read(words: string[]) {
  try {
    return parseArgs({
      args: words,
      allowPositionals: true,
      options: {
        model: { type: 'string' },
        continue: { type: 'boolean', short: 'c' },
        trust: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    throw new Problem(`${(error as Error).message}\n\n${help}`);
  }
}

/** Nothing in a folder is read before the person trusts it. */
async function isFine({ root }: Project): Promise<boolean> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Problem(
      `Netro Code does not know ${root} yet. If you trust what is in it, add --trust.`,
    );
  }
  const screen = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(`${root}\n
Do you trust what is in this folder? Netro Code reads its files and sends parts of them to the AI
model you chose. It asks before it changes a file or runs a command.\n`);
    return /^y(es)?$/i.test((await screen.question('Type yes to go on: ')).trim());
  } finally {
    screen.close();
  }
}
