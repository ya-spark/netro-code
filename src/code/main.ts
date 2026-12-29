import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { isPluginError } from '@netro-runtime/contracts';
import { ask } from './ask.js';
import { providers } from './models.js';
import { openWith } from './open.js';
import { Problem } from './problem.js';
import { isTrusted, type Project, projectAt, trust } from './project.js';

const help = `Netro Code works in your own code with you.

  netro code                  Opens a chat in the project you are in
  netro code "a request"      The same, and starts with this

  --continue        Goes on in the last chat of this project
  --trust           Says that you trust the folder you are in
  --model <model>   Such as claude/claude-sonnet-5-6 or ollama/qwen3.5:4b
  --help            Shows this

Without a terminal, such as in a script, it prints the answer to a question and ends.
Without --model, it uses the one in NETRO_CODE_MODEL, or one for the first key it finds in
${providers.flatMap(({ variable }) => variable ?? []).join(', ')}.`;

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
    const engine = await openWith(project, values.model, help);
    try {
      const [last] = await engine.chats();
      const text = positionals.join(' ');
      if (hasScreen) {
        // What was not finished is shown first.
        const open = last && (await engine.unfinished(last.id)).length > 0;
        const { show } = await import('./screen/show.js');
        await show({
          engine,
          ...(last && (values.continue || open) && { chatId: last.id }),
          ...(text !== '' && { first: text }),
        });
        return 0;
      }
      const write = (text: string) => void process.stdout.write(text);
      await ask(engine, text, write, values.continue ? last?.id : undefined);
    } finally {
      await engine.close();
    }
    return 0;
  } catch (error) {
    if (!(error instanceof Problem) && !isPluginError(error)) throw error;
    console.error(error.message);
    return 1;
  }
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
