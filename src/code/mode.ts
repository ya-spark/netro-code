import type { Action } from '@netro-runtime/contracts';
import { commitAction } from './git-tools.js';
import { pullRequestAction } from './github.js';

/** How freely Netro Code may work. The person chooses it, and nothing that it reads can. */
export type Mode = 'ask' | 'plan' | 'auto';

export const modes: Record<Mode, { name: string; about: string }> = {
  ask: { name: 'Ask', about: 'It asks before each change and each command' },
  plan: { name: 'Plan', about: 'It only reads and searches, and gives you a plan' },
  auto: {
    name: 'Auto',
    about: 'It works on its own in the project, and shows you all changes at the end',
  },
};

/** Why an action may not be done in this mode. The runtime asks this at each action. */
export function forbidden(mode: Mode, { name, effect }: Action): string | undefined {
  // Reading a file with passwords still asks the person, so it is not only "read".
  if (mode !== 'plan' || effect === 'read' || name === 'folders.folder_read') return undefined;
  return 'The user has set Plan mode, in which nothing is changed and no command is run. Only read and search, and give the user a plan.';
}

export function aboutMode(mode: Mode): string {
  if (mode === 'auto')
    return 'The user has set Auto mode, and may not be there. Changes in the project and commands in the sandbox are done without asking. Do all of the work: make the change, run the tests or whatever checks it, and mend what fails. Do not stop to ask what you can find out. For what cannot be known, choose the simplest way that fits the request, and say so. Only what has to happen outside of the sandbox waits for the user, so leave that to the end. When all is done, say what you changed, how you checked it, and what is not done.';
  return mode === 'plan'
    ? 'The user has set Plan mode. You can only read and search. For a question, answer it. For a change, look at the code first, and then give a plan: what you would change in which file, how you would check it, and what is not clear yet. Keep it short. The user starts the work when the plan is right.'
    : 'The user sees each change and each command before it is done, and says yes or no.';
}

const inProject = ['folder_write', 'folder_edit', 'folder_move', 'folder_delete'].map(
  (name) => `folders.${name}`,
);

/** What Auto mode does without asking. All of it can be undone, or stays in the sandbox. */
export function goesAlone({ name, details, targets }: Action): boolean {
  if ((targets['secret'] ?? []).length > 0) return false;
  if (inProject.includes(name)) return true;
  // Without a sandbox, every command says that it is outside.
  return name === 'folders.run_command' && (details as { outside?: unknown }).outside === false;
}

/**
 * What a person is asked about every time, even if they said "always" before: a commit, a pull
 * request, and a push that can throw away the work of others.
 */
export function asksEachTime({ name, details }: Action): boolean {
  if (name === commitAction || name === pullRequestAction) return true;
  if (name !== 'folders.run_command') return false;
  const { command = '' } = details as { command?: string };
  return (
    /\bpush\b/.test(command) &&
    /(^|\s)(-[a-z]*[fd][a-z]*|--force\S*|--mirror|--delete|--prune|["']?[+:]\S+)(?=\s|$)/i.test(
      command,
    )
  );
}
