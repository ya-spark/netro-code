import { createInterface } from 'node:readline/promises';
import { Readable, Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { isPluginError } from '@netro-runtime/contracts';
import { ask, exits, piped } from './ask.js';
import { type Engine, type Limits, mostSteps } from './engine.js';
import { type Mode, modes } from './mode.js';
import { providers } from './models.js';
import { openWith } from './open.js';
import { Problem } from './problem.js';
import { homeFolder, isTrusted, knownProjects, type Project, projectAt, trust } from './project.js';
import { closeSandbox } from './sandbox.js';
import { homeOf } from './setup.js';
import { aboutUpdate, program } from './update.js';
import { plain } from './words.js';

const help = `Netro Code works in your own code with you.

  netro code                  Opens a chat in the project you are in
  netro code "a request"      The same, and starts with this

  --continue        Goes on in the last chat of this project
  --trust           Says that you trust the folder you are in
  --model <model>   Such as claude/claude-sonnet-5-6 or ollama/qwen3.5:4b
  --setup           Asks for an AI key or a model on this computer
  --help            Shows this

In a script, or with --print, it does one task without the screen, prints the answer and ends.

  --print           Without the screen, also in a terminal
  --json            Prints the outcome as JSON: the answer, the changed files and the cost
  --mode <mode>     ask, plan or auto. In a script it is ask, which stops where a yes is needed.
                    auto works on its own in the project, and leaves out what needs a yes
  --max-steps <n>   Stops after so many steps
  --max-cost <n>    Stops at about so many dollars
  --chat <id>       Goes on in the chat that --json named
  -                 Takes more text from another program: git diff | netro code "Review this" -

It ends with 0 if it is done, 1 if something went wrong, and 2 if it needs you.

  --acp             Talks to an editor, such as Zed, over the Agent Client Protocol
  --projects        Prints the projects that you trust as JSON, for other programs

The first time, it asks for an AI key or a model on your own computer. It also finds a key in
${providers.flatMap(({ variable }) => variable ?? []).join(', ')},
and a model in NETRO_CODE_MODEL.

What it keeps is in ${homeFolder()}, with a copy of files from before each change.
To remove Netro Code: npm uninstall --global netro, and delete that folder. Your projects stay as
they are.`;

/** `netro code`. Gives back the exit code. */
export async function code(words: string[]): Promise<number> {
  try {
    const { values, positionals } = read(words);
    const hasScreen = process.stdin.isTTY && process.stdout.isTTY && !values.print && !values.json;
    if (
      values.help ||
      (positionals.length === 0 && !hasScreen && !values.acp && !values.projects)
    ) {
      console.log(help);
      return 0;
    }
    if (values.projects) {
      console.log(JSON.stringify(await knownProjects(), null, 2));
      return 0;
    }
    if (values.acp && !values.setup) return await serve();
    const project = await projectAt(process.cwd());
    if (!(await isTrusted(project))) {
      if (!values.trust && !(await isFine(project))) return 1;
      await trust(project);
    }
    const mode = modeIn(values.mode);
    const limits = limitsIn(values);
    const wanted = positionals.filter((word) => word !== '-').join(' ');
    const more = positionals.includes('-') ? await piped() : '';
    const { engine, needsSetup } = await openWith(project, values.model);
    try {
      const [last] = await engine.chats();
      const text = [wanted, more].filter(Boolean).join('\n\n');
      if (hasScreen) {
        // What was not finished is shown first.
        const open = last && (await engine.unfinished(last.id)).length > 0;
        if (mode) engine.useMode(mode);
        if (limits) await engine.setLimits(limits);
        const { show } = await import('./screen/show.js');
        const news = newsFor(engine);
        await show({
          engine,
          needsSetup: needsSetup || values.setup === true,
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
      const chatId = values.chat ?? (values.continue ? last?.id : undefined);
      if (values.chat && !(await engine.chats()).some(({ id }) => id === values.chat))
        throw new Problem(`There is no chat "${values.chat}" in this project.`);
      const stop = new AbortController();
      const end = () => stop.abort();
      process.once('SIGINT', end).once('SIGTERM', end);
      const outcome = await ask(engine, text, {
        mode: mode ?? 'ask',
        stop: stop.signal,
        ...(chatId !== undefined && { chatId }),
        ...(limits && { limits }),
        ...(!values.json && {
          write: (text: string) =>
            void process.stdout.write(process.stdout.isTTY ? plain(text) : text),
        }),
      });
      if (values.json) console.log(JSON.stringify(outcome, null, 2));
      else {
        if (outcome.problem !== undefined) console.error(outcome.problem);
        for (const one of outcome.notAllowed) console.error(`Not allowed: ${one}`);
      }
      return exits[
        outcome.state === 'needs a person'
          ? 'needsPerson'
          : outcome.state === 'done'
            ? 'done'
            : 'problem'
      ];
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

/** Talks to an editor until that ends. */
async function serve(): Promise<number> {
  // What it says there has to be the protocol and nothing else.
  console.log = console.info = console.error;
  const { AcpServer } = await import('./acp.js');
  const { ndJsonStream } = await import('@agentclientprotocol/sdk');
  const { version } = await program();
  const server = new AcpServer({ open: (project) => openWith(project), version });
  const stream = ndJsonStream(
    Writable.toWeb(process.stdout),
    Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
  );
  const end = () => void server.close().finally(() => process.exit(0));
  process.once('SIGINT', end).once('SIGTERM', end);
  await server.serve(stream);
  await closeSandbox();
  return 0;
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
        print: { type: 'boolean', short: 'p' },
        json: { type: 'boolean' },
        acp: { type: 'boolean' },
        projects: { type: 'boolean' },
        setup: { type: 'boolean' },
        mode: { type: 'string' },
        chat: { type: 'string' },
        'max-steps': { type: 'string' },
        'max-cost': { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    throw new Problem(`${(error as Error).message}\n\n${help}`);
  }
}

function modeIn(given?: string): Mode | undefined {
  if (given === undefined || Object.hasOwn(modes, given)) return given as Mode | undefined;
  throw new Problem(`"${given}" is not a mode. There is ${Object.keys(modes).join(', ')}.`);
}

function limitsIn(values: {
  'max-steps'?: string;
  'max-cost'?: string;
}): Partial<Limits> | undefined {
  const { 'max-steps': steps, 'max-cost': cost } = values;
  if (
    steps !== undefined &&
    !(/^\d+$/.test(steps) && Number(steps) >= 1 && Number(steps) <= mostSteps)
  )
    throw new Problem(`--max-steps takes 1 to ${mostSteps}.`);
  if (cost !== undefined && !/^\d+(\.\d+)?$/.test(cost))
    throw new Problem('--max-cost takes an amount in dollars, such as 0.50.');
  if (steps === undefined && cost === undefined) return undefined;
  return {
    ...(steps !== undefined && { steps: Number(steps) }),
    ...(cost !== undefined && { cost: Number(cost) }),
  };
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
