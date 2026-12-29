import { Box, Text } from 'ink';
import { useState } from 'react';
import { contentOf } from '../content.js';
import type { Ask } from '../engine.js';
import { plain } from '../words.js';
import { Choice, type Option } from './choice.js';
import type { Draft } from './input.js';
import { Lines, Parts } from './lines.js';

export type Reply =
  | { type: 'answer'; answer: 'allow' | 'deny'; always: boolean }
  | { type: 'parts'; chosen: boolean[] }
  | { type: 'instead' };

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
  const [choosing, setChoosing] = useState(false);
  const { title, lines } = contentOf(ask);
  const { edit, suggested } = ask;
  if (choosing && edit) {
    return (
      <Parts
        parts={edit.parts}
        yes="Take this part"
        no="Leave it out"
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

  return (
    <Box flexDirection="column">
      <Text bold>{title}</Text>
      <Lines lines={lines} />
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
