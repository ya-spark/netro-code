import { Box, Text } from 'ink';
import { useState } from 'react';
import { partLines } from '../content.js';
import { counted } from '../diff.js';
import type { Changed, Kept } from '../review.js';
import { plain } from '../words.js';
import { Choice, type Option } from './choice.js';
import { Lines, Parts } from './lines.js';

export type Reviewed = { file: Changed; kept: Kept }[];

const verbs = { new: 'New', changed: 'Changed', deleted: 'Deleted' };

/** One changed file after another. Nothing is put back before the last answer. */
export function Review({
  changed,
  onDone,
}: {
  changed: Changed[];
  onDone(reviewed: Reviewed | undefined): void;
}) {
  const [done, setDone] = useState<Reviewed>([]);
  const [choosing, setChoosing] = useState(false);
  const file = changed[done.length]!;
  const { edit, path, kind } = file;
  const parts = edit?.parts ?? [];

  const answer = (...kept: Kept[]) => {
    setChoosing(false);
    const all = [
      ...done,
      ...kept.map((one, at) => ({ file: changed[done.length + at]!, kept: one })),
    ];
    if (all.length === changed.length) onDone(all);
    else setDone(all);
  };
  if (choosing) {
    return (
      <Parts
        parts={parts}
        yes="Keep this part"
        no="Put it back"
        onDone={(kept) => (kept ? answer(kept) : setChoosing(false))}
      />
    );
  }
  const count = edit && counted(edit.before ?? '', edit.after);
  const options: Option<'keep' | 'rest' | 'parts' | 'back'>[] = [{ label: 'Keep', value: 'keep' }];
  if (parts.length > 1) options.push({ label: 'Choose parts', value: 'parts' });
  options.push({ label: 'Put back', value: 'back' });
  const left = changed.length - done.length;
  if (left > 1) options.push({ label: `Keep this and the ${left - 1} after it`, value: 'rest' });
  return (
    <Box flexDirection="column">
      <Text bold>
        {done.length + 1} of {changed.length}. {verbs[kind]}: {plain(path)}
        {count && ` (+${count.added} -${count.removed})`}
      </Text>
      <Lines
        key={path}
        lines={
          edit
            ? parts.flatMap((part, at) => partLines(part, at, parts.length))
            : [{ text: 'This is not a text file.', dim: true }]
        }
      />
      <Choice
        key={`choice ${path}`}
        options={options}
        onChoose={(value) => {
          if (value === undefined) onDone(undefined);
          else if (value === 'parts') setChoosing(true);
          else if (value === 'rest') answer(...Array.from({ length: left }, () => [true]));
          else answer([value === 'keep']);
        }}
      />
    </Box>
  );
}
