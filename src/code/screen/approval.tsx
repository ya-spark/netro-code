import { Box, Text, useInput, useWindowSize } from 'ink';
import { useRef, useState } from 'react';
import { counted, type Part } from '../diff.js';
import type { Ask } from '../engine.js';
import { plain } from '../words.js';
import { Choice, type Option } from './choice.js';
import type { Draft } from './input.js';

export type Reply =
  | { type: 'answer'; answer: 'allow' | 'deny'; always: boolean }
  | { type: 'parts'; chosen: boolean[] }
  | { type: 'instead' };

interface Shown {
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

const partLines = (part: Part, at: number, all: number): Shown[] => [
  {
    text: all > 1 ? `Part ${at + 1} of ${all}, line ${part.after}` : `Line ${part.after}`,
    dim: true,
  },
  ...part.lines.flatMap((line) => plain(line).split('\n').map(lineOf)),
];

/** All of what will happen, so that nobody allows what they did not see. */
function contentOf({ action, edit }: Ask): { title: string; lines: Shown[] } {
  if (edit) {
    const { added, removed } = counted(edit.before ?? '', edit.after);
    const verb = edit.before === undefined ? 'Make' : 'Change';
    return {
      title: `${verb} ${plain(edit.path)}? (+${added} -${removed})`,
      lines: edit.parts.flatMap((part, at) => partLines(part, at, edit.parts.length)),
    };
  }
  const { command, path, seconds, outside } = action.details as Record<string, unknown>;
  if (action.name === 'folders.run_command') {
    return {
      title: 'Run this command?',
      lines: [
        ...plain(String(command))
          .split('\n')
          .map((text) => ({ text: `  ${text}` })),
        { text: `In ${plain(String(path))}, for at most ${String(seconds)} seconds.`, dim: true },
        outside === false
          ? { text: 'In the sandbox: it can change files only in the project.', dim: true }
          : {
              text: 'Outside the sandbox: it can do all that you can, also to other files.',
              color: 'red' as const,
            },
      ],
    };
  }
  if (action.name === 'code.git_commit') {
    const {
      message,
      files = [],
      left = [],
      branch,
      on,
    } = action.details as {
      message: string;
      files?: string[];
      left?: string[];
      branch?: string;
      on?: string;
    };
    return {
      title: branch
        ? `Make the branch ${plain(branch)}, and commit there?`
        : `Commit on ${plain(on ?? '')}?`,
      lines: [
        ...plain(message)
          .split('\n')
          .map((text) => ({ text: `  ${text}` })),
        { text: 'With the changes of this chat in:', dim: true },
        ...files.map((file) => ({ text: `  ${plain(file)}` })),
        ...(left.length > 0
          ? [
              { text: 'These changes stay out of it:', dim: true },
              ...left.map((line) => ({ text: `  ${plain(line)}` })),
            ]
          : []),
      ],
    };
  }
  const lines = action.targets['secret']
    ? [{ text: 'This file usually holds passwords or keys. The AI model would read it.' }]
    : action.name === 'folders.folder_read' || action.name.startsWith('folders.')
      ? []
      : plain(JSON.stringify(action.details, null, 2))
          .split('\n')
          .map((text) => ({ text }));
  return { title: `${plain(action.summary)}?`, lines };
}

/** Rows that everything else on the screen takes. */
const others = 16;

/** Shows what will happen, and asks. */
export function Approval({
  ask,
  more,
  draft,
  onReply,
}: {
  ask: Ask;
  more: number;
  draft: { current: Draft };
  onReply(reply: Reply): void;
}) {
  const { columns, rows } = useWindowSize();
  const [choosing, setChoosing] = useState(false);
  const top = useRef(0);
  const [, draw] = useState(0);
  const { title, lines: whole } = contentOf(ask);
  const lines = whole.flatMap((line) => wrapped(line, Math.max(20, columns - 2)));
  const room = Math.max(5, rows - others);
  const last = Math.max(0, lines.length - room);
  useInput((_, key) => {
    if (!key.pageUp && !key.pageDown) return;
    top.current = Math.max(0, Math.min(last, top.current + (key.pageDown ? room : -room)));
    draw((count) => count + 1);
  });

  const { edit, suggested } = ask;
  if (choosing && edit) {
    return (
      <Parts
        parts={edit.parts}
        onDone={(chosen) => (chosen ? onReply({ type: 'parts', chosen }) : setChoosing(false))}
      />
    );
  }
  const [rule] = suggested;
  const options: Option<Reply | 'parts'>[] = [
    { label: 'Allow once', value: { type: 'answer', answer: 'allow', always: false } },
  ];
  if (rule)
    options.push({
      label: 'Allow always',
      value: { type: 'answer', answer: 'allow', always: true },
    });
  if (edit && edit.parts.length > 1) options.push({ label: 'Choose parts', value: 'parts' });
  options.push({ label: 'Deny once', value: { type: 'answer', answer: 'deny', always: false } });
  if (rule)
    options.push({ label: 'Deny always', value: { type: 'answer', answer: 'deny', always: true } });
  options.push({ label: 'Say what to do instead', value: { type: 'instead' } });

  const shown = lines.slice(top.current, top.current + room);
  return (
    <Box flexDirection="column">
      <Text bold>{title}</Text>
      {shown.map(({ text, color, dim }, at) => (
        <Text key={at} {...(color && { color })} {...(dim && { dimColor: true })}>
          {text || ' '}
        </Text>
      ))}
      {last > 0 && (
        <Text bold>
          Lines {top.current + 1} to {top.current + shown.length} of {lines.length}. Page Up and
          Page Down show the others.
        </Text>
      )}
      {rule && <Text dimColor>&quot;Always&quot; means: {plain(rule.text)}.</Text>}
      {more > 0 && <Text dimColor>{more} more to answer after this.</Text>}
      <Choice
        options={options}
        draft={draft}
        onChoose={(value) => {
          if (value === 'parts') setChoosing(true);
          else if (value) onReply(value);
        }}
      />
    </Box>
  );
}

/** One part after another. */
function Parts({ parts, onDone }: { parts: Part[]; onDone(chosen: boolean[] | undefined): void }) {
  const [chosen, setChosen] = useState<boolean[]>([]);
  const { columns, rows } = useWindowSize();
  const at = chosen.length;
  const lines = partLines(parts[at]!, at, parts.length).flatMap((line) =>
    wrapped(line, Math.max(20, columns - 2)),
  );
  const room = Math.max(5, rows - others);
  const [top, setTop] = useState(0);
  useInput((_, key) => {
    if (key.pageDown) setTop((now) => Math.min(Math.max(0, lines.length - room), now + room));
    if (key.pageUp) setTop((now) => Math.max(0, now - room));
  });
  return (
    <Box flexDirection="column">
      {lines.slice(top, top + room).map(({ text, color, dim }, index) => (
        <Text key={index} {...(color && { color })} {...(dim && { dimColor: true })}>
          {text || ' '}
        </Text>
      ))}
      {lines.length > room && (
        <Text bold>
          Lines {top + 1} to {Math.min(lines.length, top + room)} of {lines.length}. Page Up and
          Page Down show the others.
        </Text>
      )}
      <Choice
        key={at}
        options={[
          { label: 'Take this part', value: true },
          { label: 'Leave it out', value: false },
        ]}
        onChoose={(value) => {
          if (value === undefined) return onDone(undefined);
          const now = [...chosen, value];
          setTop(0);
          if (now.length === parts.length) onDone(now);
          else setChosen(now);
        }}
      />
    </Box>
  );
}
