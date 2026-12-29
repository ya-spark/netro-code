import { diffLines, structuredPatch } from 'diff';

/** A text file as the AI model sees it: without a mark at the start, and with plain line ends. */
export function textOf(bytes: Buffer): string | undefined {
  try {
    if (bytes.includes(0)) return undefined;
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // The same as the runtime does: only if every line ends that way.
    return /(?<!\r)\n/.test(text) ? text : text.replaceAll('\r\n', '\n');
  } catch {
    return undefined;
  }
}

/** One place where two texts differ. */
export interface Part {
  /** Lines with "+", "-" or " " before them, with a few around the change. */
  lines: string[];
  /** Where it starts in the text before and after. */
  before: number;
  after: number;
}

const near = 3;

/** Changes with fewer lines between them than this belong together. */
interface Piece {
  same: boolean;
  before: string;
  after: string;
}

function pieces(before: string, after: string): Piece[] {
  const found: Piece[] = [];
  for (const { added, removed, value } of diffLines(before, after)) {
    const last = found.at(-1);
    if (!added && !removed) found.push({ same: true, before: value, after: value });
    else if (last && !last.same) last[added ? 'after' : 'before'] += value;
    else found.push({ same: false, before: added ? '' : value, after: added ? value : '' });
  }
  return found;
}

const linesOf = (text: string) => {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
};

/** Each change by itself, so that a person can take one and leave another. */
export function partsOf(before: string, after: string): Part[] {
  const all = pieces(before, after);
  const parts: Part[] = [];
  let old = 1;
  let now = 1;
  for (const [at, piece] of all.entries()) {
    const [was, is] = [linesOf(piece.before), linesOf(piece.after)];
    if (!piece.same) {
      const head = linesOf(all[at - 1]?.after ?? '').slice(-near);
      const tail = linesOf(all[at + 1]?.after ?? '').slice(0, near);
      const lines = [
        ...head.map((line) => ` ${line}`),
        ...was.map((line) => `-${line}`),
        ...is.map((line) => `+${line}`),
        ...tail.map((line) => ` ${line}`),
      ];
      parts.push({ lines, before: old - head.length, after: now - head.length });
    }
    old += was.length;
    now += is.length;
  }
  return parts;
}

/** The text with only the chosen changes in it. */
export function withParts(before: string, after: string, chosen: boolean[]): string {
  let next = 0;
  return pieces(before, after)
    .map((piece) => (piece.same || !chosen[next++] ? piece.before : piece.after))
    .join('');
}

/** What it takes to get from one text to the other, as git shows it. */
export function patch(before: string, after: string): string {
  const { hunks } = structuredPatch('', '', before, after, '', '', { context: 2 });
  return hunks
    .map(({ oldStart, newStart, lines }) =>
      [`@@ -${oldStart} +${newStart} @@`, ...lines].join('\n'),
    )
    .join('\n');
}

/** How many lines were added and removed. */
export function counted(before: string, after: string): { added: number; removed: number } {
  let [added, removed] = [0, 0];
  for (const piece of pieces(before, after)) {
    if (piece.same) continue;
    added += linesOf(piece.after).length;
    removed += linesOf(piece.before).length;
  }
  return { added, removed };
}
