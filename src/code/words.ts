import type { TrailStep } from '@netro-runtime/contracts';
import type { Used } from './engine.js';

/**
 * Text from files, commands and AI models can hold signs that steer a terminal, or that nobody
 * sees. A person has to see what is there, above all before they allow it.
 */
export function plain(text: string): string {
  return text
    .replaceAll('\r\n', '\n')
    .replaceAll('\t', '    ')
    .replace(
      /[^\P{Cc}\n]|[\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/gu,
      (sign) => `\\u{${sign.codePointAt(0)!.toString(16)}}`,
    );
}

/** One thing that was done: while it is done, when it is done, and for several of them. */
const doing: Record<string, [now: string, done: string, many: string]> = {
  search_code: ['Searching for', 'Searched for', 'Searched %n times'],
  find_files: ['Looking for', 'Looked for', 'Looked for files %n times'],
  find_definitions: ['Looking up', 'Looked up', 'Looked up %n definitions'],
  folder_list: ['Listing', 'Listed', 'Listed %n folders'],
  folder_read: ['Reading', 'Read', 'Read %n files'],
  folder_write: ['Writing', 'Wrote', ''],
  folder_edit: ['Changing', 'Changed', ''],
  folder_move: ['Moving', 'Moved', ''],
  folder_delete: ['Deleting', 'Deleted', ''],
  run_command: ['Running', 'Ran', ''],
  save_memory: ['Remembering', 'Remembered', ''],
  forget_memory: ['Forgetting', 'Forgot', ''],
  git_commit: ['Committing', 'Committed', ''],
  open_pull_request: ['Opening a pull request', 'Opened a pull request', ''],
  read_github: ['Reading on GitHub', 'Read on GitHub', 'Read %n things on GitHub'],
  git_changes: ['Looking at what changed', 'Looked at what changed', ''],
};

export type ToolStep = Extract<TrailStep, { type: 'tool' }>;

/** One line of what was done. */
export interface Line {
  state: 'doing' | 'done' | 'failed' | 'said';
  text: string;
  problem?: string;
}

function words({ action, about, state }: ToolStep, root: string): string {
  // The AI model may give the whole path. In the project the rest is enough.
  const inside = [`${root}/`, `${root}\\`].find((start) => about?.startsWith(start));
  const what = inside === undefined ? about : about!.slice(inside.length);
  const [now, done] = doing[action] ?? [`Using ${action}`, `Used ${action}`];
  return [state === 'doing' ? now : done, what].filter(Boolean).join(' ');
}

/** The steps of a task as lines, with several of a kind in one. `root` is the project's folder. */
export function linesOf(steps: TrailStep[], root: string): Line[] {
  const lines: Line[] = [];
  for (let at = 0; at < steps.length; at++) {
    const step = steps[at]!;
    if (step.type === 'thinking') continue;
    if (step.type === 'text') {
      if (step.text.trim() !== '') lines.push({ state: 'said', text: plain(step.text.trim()) });
      continue;
    }
    const many = doing[step.action]?.[2];
    let last = at;
    const alike = (one?: TrailStep) =>
      one?.type === 'tool' && one.action === step.action && one.state === 'done';
    if (many && alike(step)) while (alike(steps[last + 1])) last++;
    if (last - at >= 2) {
      lines.push({ state: 'done', text: many!.replace('%n', String(last - at + 1)) });
      at = last;
      continue;
    }
    const { state, problem } = step;
    lines.push({
      state,
      text: plain(words(step, root)),
      ...(problem && { problem: plain(problem) }),
    });
  }
  return lines;
}

export const files = (count: number) => (count === 1 ? '1 file' : `${count} files`);

/** A cost in dollars. Small ones are not shown as nothing. */
export const dollars = (amount: number) =>
  amount > 0 && amount < 0.01 ? 'under $0.01' : `$${amount.toFixed(2)}`;

/** Such as "12.3k". */
export const short = (count: number) =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
    .format(count)
    .replace('K', 'k');

/** What was used, for a person to read. */
export function usedText({ input, output, total, all }: Used, count = short): string {
  const cost = total === 0 && all ? '$0.00' : dollars(total);
  const more = all ? '' : ' and more, as a price is not known';
  return `${count(input)} tokens in, ${count(output)} out, ${cost}${more}`;
}
