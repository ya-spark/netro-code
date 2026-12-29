import type { Id } from '@netro-runtime/contracts';
import type { State } from './copies.js';
import { counted, patch, textOf, withParts } from './diff.js';
import type { Edit } from './edits.js';
import { partsOf } from './diff.js';
import type { Step, Steps } from './steps.js';
import { plain } from './words.js';

/** All that some steps did to one file. */
export interface Changed {
  path: string;
  kind: 'new' | 'changed' | 'deleted';
  /** Before the first of the steps. */
  was: State | null;
  /** As it is now, with what anyone else changed since. */
  now: State | null;
  /** For a text file, what is different. */
  edit?: Edit;
}

/** What the steps did in the end. A file that is as it was before is not in it. */
export async function changesOf(steps: Steps, some: Step[]): Promise<Changed[]> {
  const { copies } = steps;
  const first = new Map<string, State | null>();
  for (const { changes } of some)
    for (const [path, { before }] of Object.entries(changes))
      if (!first.has(path)) first.set(path, before);
  const text = async (state: State | null) => {
    if (state === null) return '';
    const bytes = await copies.read(state);
    return bytes && textOf(bytes);
  };
  const found: Changed[] = [];
  for (const [path, was] of [...first].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const now = await copies.state(path);
    // Too large to be put back.
    if (now === undefined || JSON.stringify(now) === JSON.stringify(was)) continue;
    const [before, after] = [await text(was), await text(now)];
    found.push({
      path,
      kind: was === null ? 'new' : now === null ? 'deleted' : 'changed',
      was,
      now,
      ...(before !== undefined &&
        after !== undefined && {
          edit: {
            path,
            before: was === null ? undefined : before,
            after,
            parts: partsOf(before, after),
          },
        }),
    });
  }
  return found;
}

/** A line for each file. */
export function listOf(changed: Changed[]): string {
  return changed
    .map(({ path, kind, edit }) => {
      const count = edit && counted(edit.before ?? '', edit.after);
      return `  ${plain(path)}  ${kind}${count ? `  +${count.added} -${count.removed}` : ''}`;
    })
    .join('\n');
}

/** For each part of a file whether the person keeps it. One for a file that is not text. */
export type Kept = boolean[];

/** Puts back what the person did not keep. */
export async function putBack(
  steps: Steps,
  about: { jobId: Id; chatId: Id },
  reviewed: { file: Changed; kept: Kept }[],
): Promise<void> {
  const wanted = [];
  for (const { file, kept } of reviewed) {
    if (kept.every(Boolean)) continue;
    const { path, was, now, edit } = file;
    if (!edit || !kept.some(Boolean)) {
      wanted.push({ path, now, to: was });
      continue;
    }
    // The first bytes and the line ends are not in the text.
    const old = (await steps.copies.read(now ?? was))!;
    const mark = old.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) ? '\ufeff' : '';
    const whole = new TextDecoder().decode(old);
    const text = withParts(edit.before ?? '', edit.after, kept);
    const ends = whole.includes('\r\n') && !textOf(old)!.includes('\r');
    wanted.push({
      path,
      now,
      to: Buffer.from(mark + (ends ? text.replaceAll('\n', '\r\n') : text)),
    });
  }
  await steps.review(about, wanted);
}

const longest = 4000;

/** So that the agent does not go on as if all of its work was still there. */
export async function aboutReviewed(steps: Steps, all: Step[], chatId?: Id): Promise<string> {
  const some = all
    .filter((step) => step.kind === 'review' && !step.undone && step.chatId === chatId)
    .slice(-3);
  const lines: string[] = [];
  for (const { changes } of some) {
    for (const [path, { before, after }] of Object.entries(changes)) {
      const [had, has] = await Promise.all([steps.copies.read(before), steps.copies.read(after)]);
      const [from, to] = [has ? textOf(has) : '', had ? textOf(had) : ''];
      if (after === null) lines.push(`${path}: the file you made is deleted.`);
      else if (before === null) lines.push(`${path}: the file you deleted is back.`);
      else if (from === undefined || to === undefined) lines.push(`${path}: all of it.`);
      else lines.push(`${path}, where "+" is what they took out:\n${patch(from, to)}`);
    }
  }
  if (lines.length === 0) return '';
  const text = lines.join('\n');
  return `The user looked at your changes and put some of them back, so the files are without them. Do not make them again unless the user asks:\n${text.slice(0, longest)}${text.length > longest ? '\n[and more]' : ''}`;
}
