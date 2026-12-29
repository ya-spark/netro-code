import { Box, Text, useInput, usePaste } from 'ink';
import { useRef, useState } from 'react';

/** What is typed and not sent. It is kept while something else takes the place of the line. */
export interface Draft {
  text: string;
  at: number;
  /** When the last key was pressed, or 0 if nothing is left to send. */
  keyAt: number;
}

export interface InputProps {
  draft: { current: Draft };
  isActive: boolean;
  /** A key, which nobody else should see on the screen. */
  isSecret?: boolean;
  hint: string;
  onSend(text: string): void;
}

/** One line to type in, that grows. Alt and Enter, or "\" before Enter, starts a new line. */
export function Input({ draft: typed, isActive, isSecret = false, hint, onSend }: InputProps) {
  const sent = useRef<string[]>([]);
  const back = useRef(0);
  const [, draw] = useState(0);
  const set = (text: string, at = text.length) => {
    // Keys can come faster than the screen is drawn, so what counts is not in the state.
    typed.current = {
      text,
      at: Math.max(0, Math.min(at, text.length)),
      keyAt: text === '' ? 0 : Date.now(),
    };
    draw((count) => count + 1);
  };
  const add = (more: string) => {
    const { text, at } = typed.current;
    set(text.slice(0, at) + more + text.slice(at), at + more.length);
  };
  const enter = () => {
    const { text, at } = typed.current;
    if (text[at - 1] === '\\') return set(`${text.slice(0, at - 1)}\n${text.slice(at)}`, at);
    if (text.trim() === '') return;
    if (!isSecret) sent.current.push(text);
    back.current = 0;
    set('');
    onSend(text.trim());
  };

  usePaste((text) => add(text.replaceAll('\r\n', '\n').replaceAll('\r', '\n')), { isActive });
  useInput(
    (input, key) => {
      const { text, at } = typed.current;
      if (key.return) {
        if (key.meta || key.shift) return add('\n');
        return enter();
      }
      if (key.leftArrow) return set(text, at - 1);
      if (key.rightArrow) return set(text, at + 1);
      if (key.home || (key.ctrl && input === 'a')) return set(text, 0);
      if (key.end || (key.ctrl && input === 'e')) return set(text);
      if (key.ctrl && input === 'u') return set(text.slice(at), 0);
      if (key.ctrl && input === 'w') {
        const kept = text.slice(0, at).replace(/\S*\s*$/, '');
        return set(kept + text.slice(at), kept.length);
      }
      // Terminals do not agree on which of the two the backspace key is.
      if (key.backspace || key.delete) {
        return set(text.slice(0, Math.max(0, at - 1)) + text.slice(at), at - 1);
      }
      if (key.upArrow || key.downArrow) {
        const next = back.current + (key.upArrow ? 1 : -1);
        if (next < 0 || next > sent.current.length) return;
        back.current = next;
        return set(next === 0 ? '' : sent.current.at(-next)!);
      }
      if (key.ctrl || key.meta || key.tab || key.escape || key.pageUp || key.pageDown) return;
      // Over a slow line the text and the Enter after it can come as one piece.
      if (input.length > 1 && input.indexOf('\r') === input.length - 1) {
        add(input.slice(0, -1));
        return enter();
      }
      if (input !== '') add(input.replaceAll('\r', '\n'));
    },
    { isActive },
  );

  const { at } = typed.current;
  const text = isSecret ? '*'.repeat(typed.current.text.length) : typed.current.text;
  return (
    <Box>
      <Text bold>{'> '}</Text>
      {text === '' ? (
        <Text>
          {isActive && <Text inverse> </Text>}
          <Text dimColor>{hint}</Text>
        </Text>
      ) : (
        <Text>
          {text.slice(0, at)}
          {isActive && <Text inverse>{text[at] === '\n' ? ' ' : (text[at] ?? ' ')}</Text>}
          {text[at] === '\n' && '\n'}
          {text.slice(at + 1)}
        </Text>
      )}
    </Box>
  );
}
