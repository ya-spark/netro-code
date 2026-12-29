import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { render } from 'ink';
import type { ReactNode } from 'react';
import { stripVTControlCharacters } from 'node:util';

export const keys = {
  enter: '\r',
  escape: '\u001b',
  up: '\u001b[A',
  down: '\u001b[B',
  pageDown: '\u001b[6~',
  shiftTab: '\u001b[Z',
  ctrlC: '\u0003',
  ctrlO: '\u000f',
};

/** A terminal that only remembers what was written to it. */
export function terminal(node: ReactNode, { columns = 80, rows = 40 } = {}) {
  let last = '';
  let all = '';
  const stdout = Object.assign(new EventEmitter(), {
    columns,
    rows,
    isTTY: true,
    write(text: string, ...rest: unknown[]) {
      // Without the marks that only steer the terminal.
      const seen = stripVTControlCharacters(text);
      if (seen.trim() !== '') last = seen;
      all += seen;
      const done = rest.at(-1);
      if (typeof done === 'function') done();
      return true;
    },
  });
  const stdin = Object.assign(new PassThrough(), {
    isTTY: true,
    setRawMode: () => stdin,
    ref: () => stdin,
    unref: () => stdin,
  });
  const screen = render(node, {
    stdout: stdout as unknown as NodeJS.WriteStream,
    stdin: stdin as unknown as NodeJS.ReadStream,
    debug: true,
    exitOnCtrlC: false,
    patchConsole: false,
  });
  return {
    /** All that is on the screen now, with what has scrolled away. */
    text: () => last,
    all: () => all,
    async press(...pressed: string[]) {
      // What was just drawn only listens a moment later.
      await new Promise((done) => setTimeout(done, 60));
      for (const key of pressed) {
        stdin.write(key);
        // A real one also gets them one by one.
        await new Promise((done) => setTimeout(done, 30));
      }
    },
    ended: () => screen.waitUntilExit(),
    close: () => screen.unmount(),
  };
}
