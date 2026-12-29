import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isPluginError } from '@netro-runtime/contracts';
import { ask } from './ask.js';
import { Engine } from './engine.js';
import { modelChoice, providers, suggested } from './models.js';
import { Problem } from './problem.js';

const help = `Netro Code works in your own code with you.

  netro code "a question"     Asks one question and prints the answer

  --model <model>   Such as claude/claude-sonnet-5-6 or ollama/qwen3.5:4b
  --help            Shows this

Without --model, it uses the one in NETRO_CODE_MODEL, or one for the first key it finds in
${providers.flatMap(({ variable }) => variable ?? []).join(', ')}.`;

/** `netro code`. Gives back the exit code. */
export async function code(words: string[]): Promise<number> {
  try {
    const { values, positionals } = read(words);
    if (values.help || positionals.length === 0) {
      console.log(help);
      return 0;
    }
    const engine = await open(values.model);
    try {
      await ask(engine, positionals.join(' '), (text) => void process.stdout.write(text));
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
      options: { model: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
    });
  } catch (error) {
    throw new Problem(`${(error as Error).message}\n\n${help}`);
  }
}

/** Until there is a first setup, the key and the model come from the environment. */
async function open(given = process.env['NETRO_CODE_MODEL']): Promise<Engine> {
  const chosen = given ? modelChoice(given) : undefined;
  const folder = process.env['NETRO_CODE_HOME'] || join(homedir(), '.netro-code');
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const engine = await Engine.open({ folder: join(folder, 'data') });
  try {
    let first: string | undefined;
    for (const { id, variable } of providers) {
      const key = variable && process.env[variable];
      if (!key) continue;
      await engine.set(id, { apiKey: key });
      first ??= id;
    }
    const address = process.env['OLLAMA_HOST'];
    if (address) {
      const whole = address.includes('://') ? address : `http://${address}`;
      await engine.set('ollama', { address: whole });
    }
    const model = chosen ?? (first && (await suggested(engine.runtime, first)));
    if (!model) throw new Problem(`Netro Code needs an AI model.\n\n${help}`);
    await engine.useModel(model);
    return engine;
  } catch (error) {
    await engine.close();
    throw error;
  }
}
