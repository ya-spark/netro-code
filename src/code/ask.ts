import type { Id } from '@netro-runtime/contracts';
import type { Engine } from './engine.js';
import { Problem } from './problem.js';

/** Asks one question, and writes the answer as it comes. */
export async function ask(
  engine: Engine,
  text: string,
  write: (text: string) => void,
  chatId?: Id,
): Promise<void> {
  const { id } = await engine.send(text, chatId);
  let last = '';
  let problem: string | undefined;
  for await (const event of await engine.watch(id)) {
    if (event.type === 'error') problem = event.message;
    // What it said before it used a tool is not the answer, but ends here.
    if (event.type === 'trail' && last !== '' && !last.endsWith('\n')) write((last = '\n'));
    if (event.type === 'text') write((last = event.text));
  }
  if (last !== '' && !last.endsWith('\n')) write('\n');
  // Nobody is there to say yes.
  if ((await engine.runtime.jobs.status(engine.scope, id)) === 'waiting') {
    await engine.runtime.jobs.stop(engine.scope, id);
    problem = 'It wanted to change something or run a command, which has to be asked first.';
  }
  if (problem !== undefined) throw new Problem(problem);
}
