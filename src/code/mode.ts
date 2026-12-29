import type { Action } from '@netro-runtime/contracts';
import { commitAction } from './git-tools.js';

/** How freely Netro Code may work. The person chooses it, and nothing that it reads can. */
export type Mode = 'ask' | 'plan';

export const modes: Record<Mode, { name: string; about: string }> = {
  ask: { name: 'Ask', about: 'It asks before each change and each command' },
  plan: { name: 'Plan', about: 'It only reads and searches, and gives you a plan' },
};

/** Why an action may not be done in this mode. The runtime asks this at each action. */
export function forbidden(mode: Mode, { name, effect }: Action): string | undefined {
  // Reading a file with passwords still asks the person, so it is not only "read".
  if (mode === 'ask' || effect === 'read' || name === 'folders.folder_read') return undefined;
  return 'The user has set Plan mode, in which nothing is changed and no command is run. Only read and search, and give the user a plan.';
}

export function aboutMode(mode: Mode): string {
  return mode === 'plan'
    ? 'The user has set Plan mode. You can only read and search. For a question, answer it. For a change, look at the code first, and then give a plan: what you would change in which file, how you would check it, and what is not clear yet. Keep it short. The user starts the work when the plan is right.'
    : 'The user sees each change and each command before it is done, and says yes or no.';
}

/**
 * What a person is asked about every time, even if they said "always" before: a commit, and a push
 * that can throw away the work of others.
 */
export function asksEachTime({ name, details }: Action): boolean {
  if (name === commitAction) return true;
  if (name !== 'folders.run_command') return false;
  const { command = '' } = details as { command?: string };
  return (
    /\bpush\b/.test(command) &&
    /(^|\s)(-[a-z]*[fd][a-z]*|--force\S*|--mirror|--delete|--prune|["']?[+:]\S+)(?=\s|$)/i.test(
      command,
    )
  );
}
