import { expect, test } from 'vitest';
import { asksEachTime } from './mode.js';

const asks = (command: string) =>
  asksEachTime({
    name: 'folders.run_command',
    effect: 'run',
    summary: '',
    details: { command },
    targets: {},
  });

test.each([
  'git push --force',
  'git push -f origin main',
  'git push -uf origin main',
  'git push --force-with-lease=main origin main',
  'git push origin +main',
  'git push origin --delete old',
  'git push origin :old',
  'npm test && git push --mirror',
])('"%s" is asked about each time', (command) => expect(asks(command)).toBe(true));

test.each(['git push', 'git push -u origin feature-f', 'git push origin HEAD:main', 'npm test -f'])(
  '"%s" can get a rule',
  (command) => expect(asks(command)).toBe(false),
);
