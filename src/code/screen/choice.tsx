import { Box, Text, useInput } from 'ink';
import { useRef, useState } from 'react';
import type { Draft } from './input.js';

export interface Option<T> {
  label: string;
  value: T;
}

export interface ChoiceProps<T> {
  title?: string;
  options: Option<T>[];
  /** What the person was typing when this came up. The rest of it is not an answer. */
  draft?: { current: Draft };
  /** Nothing if the person pressed Esc. */
  onChoose(value: T | undefined): void;
}

const mostShown = 10;
/** Nobody has read a question sooner than this after the last key. */
const pause = 700;

/** A list to choose from, with the arrows and Enter or with a number. */
export function Choice<T>({ title, options, draft, onChoose }: ChoiceProps<T>) {
  const at = useRef(0);
  const [, draw] = useState(0);
  const go = (to: number) => {
    at.current = (to + options.length) % options.length;
    draw((count) => count + 1);
  };
  useInput((input, key) => {
    if (draft && Date.now() - draft.current.keyAt < pause) {
      draft.current = { ...draft.current, keyAt: Date.now() };
      return;
    }
    if (key.escape) return onChoose(undefined);
    if (key.upArrow) return go(at.current - 1);
    if (key.downArrow) return go(at.current + 1);
    if (key.return) return onChoose(options[at.current]!.value);
    const number = Number(input);
    const found = Number.isInteger(number) && number > 0 ? options[number - 1] : undefined;
    if (found && number <= mostShown) onChoose(found.value);
  });
  const from = Math.max(0, Math.min(at.current - mostShown + 1, options.length - mostShown));
  return (
    <Box flexDirection="column">
      {title !== undefined && <Text>{title}</Text>}
      {options.slice(from, from + mostShown).map(({ label }, index) => {
        const mine = from + index === at.current;
        return (
          <Text key={from + index} bold={mine} wrap="truncate">
            {mine ? '> ' : '  '}
            {from + index + 1}. {label}
          </Text>
        );
      })}
      {options.length > mostShown && <Text dimColor> {options.length} in all</Text>}
    </Box>
  );
}
