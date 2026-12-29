import type { Engine } from './engine.js';
import { Problem } from './problem.js';

/** Asks one question, and writes the answer as it comes. */
export async function ask(
  engine: Engine,
  text: string,
  write: (text: string) => void,
): Promise<void> {
  const { id } = await engine.send(text);
  let last = '';
  let problem: string | undefined;
  for await (const event of await engine.watch(id)) {
    if (event.type === 'error') problem = event.message;
    // What it said before it used a tool is not the answer, but ends here.
    if (event.type === 'trail' && last !== '' && !last.endsWith('\n')) write((last = '\n'));
    if (event.type === 'text') write((last = event.text));
  }
  if (last !== '' && !last.endsWith('\n')) write('\n');
  if (problem !== undefined) throw new Problem(problem);
}
