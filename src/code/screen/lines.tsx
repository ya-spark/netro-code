import { Box, Text, useInput, useWindowSize } from 'ink';
import { useState } from 'react';
import type { Part } from '../diff.js';
import { plain } from '../words.js';
import { Choice } from './choice.js';

export interface Shown {
  text: string;
  color?: 'green' | 'red';
  dim?: boolean;
}

const lineOf = (line: string): Shown =>
  line.startsWith('+')
    ? { text: line, color: 'green' }
    : line.startsWith('-')
      ? { text: line, color: 'red' }
      : { text: line };

/** Cut here and not by the screen, so that it is known how many rows there are. */
const wrapped = (line: Shown, width: number): Shown[] =>
  Array.from({ length: Math.max(1, Math.ceil(line.text.length / width)) }, (_, at) => ({
    ...line,
    text: line.text.slice(at * width, (at + 1) * width),
  }));

export const partLines = (part: Part, at: number, all: number): Shown[] => [
  {
    text: all > 1 ? `Part ${at + 1} of ${all}, line ${part.after}` : `Line ${part.after}`,
    dim: true,
  },
  ...part.lines.flatMap((line) => plain(line).split('\n').map(lineOf)),
];

/** Rows that everything else on the screen takes. */
const others = 16;

/** Lines of any number, a screen at a time. */
export function Lines({ lines: whole }: { lines: Shown[] }) {
  const { columns, rows } = useWindowSize();
  const [top, setTop] = useState(0);
  const lines = whole.flatMap((line) => wrapped(line, Math.max(20, columns - 2)));
  const room = Math.max(5, rows - others);
  const last = Math.max(0, lines.length - room);
  useInput((_, key) => {
    if (key.pageDown) setTop((now) => Math.min(last, now + room));
    if (key.pageUp) setTop((now) => Math.max(0, now - room));
  });
  const shown = lines.slice(top, top + room);
  return (
    <Box flexDirection="column">
      {shown.map(({ text, color, dim }, at) => (
        <Text key={at} {...(color && { color })} {...(dim && { dimColor: true })}>
          {text || ' '}
        </Text>
      ))}
      {last > 0 && (
        <Text bold>
          Lines {top + 1} to {top + shown.length} of {lines.length}. Page Up and Page Down show the
          others.
        </Text>
      )}
    </Box>
  );
}

/** One part after another. */
export function Parts({
  parts,
  yes,
  no,
  onDone,
}: {
  parts: Part[];
  yes: string;
  no: string;
  onDone(chosen: boolean[] | undefined): void;
}) {
  const [chosen, setChosen] = useState<boolean[]>([]);
  const at = chosen.length;
  return (
    <Box flexDirection="column">
      <Lines key={at} lines={partLines(parts[at]!, at, parts.length)} />
      <Choice
        key={`choice ${at}`}
        options={[
          { label: yes, value: true },
          { label: no, value: false },
        ]}
        onChoose={(value) => {
          if (value === undefined) return onDone(undefined);
          const now = [...chosen, value];
          if (now.length === parts.length) onDone(now);
          else setChosen(now);
        }}
      />
    </Box>
  );
}
