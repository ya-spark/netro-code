import type { Id } from '@netro-runtime/contracts';
import type { Conversation } from '../conversation.js';
import { counted } from '../diff.js';
import { modelChoice, modelName } from '../models.js';
import { modes } from '../mode.js';
import { Problem } from '../problem.js';
import { textOf } from '../diff.js';
import { siteOf, usualSites } from '../sandbox.js';
import { usableModels } from '../setup.js';
import type { Step } from '../steps.js';
import { plain } from '../words.js';
import type { Option } from './choice.js';

/** What a command may do with the screen. */
export interface Desk {
  chat: Conversation;
  /** Has the person choose. Nothing if they pressed Esc. */
  choose<T>(title: string, options: Option<T>[]): Promise<T | undefined>;
  /** Shows another chat, or a new one. */
  open(chatId?: Id): Promise<void>;
  refresh(): Promise<void>;
  /** Asks for a key or a local model. */
  setup(): void;
  quit(): void;
}

interface Command {
  about: string;
  run(desk: Desk, words: string): Promise<void>;
}

const when = (at: string) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const files = (count: number) => (count === 1 ? '1 file' : `${count} files`);
const note = ({ chat }: Desk, text: string) => chat.add({ type: 'note', text });

const setMode = (mode: keyof typeof modes): Command => ({
  about: `${modes[mode].name} mode. ${modes[mode].about}`,
  async run(desk) {
    await desk.chat.engine.setMode(mode);
    note(desk, `${modes[mode].name} mode. ${modes[mode].about}.`);
    await desk.refresh();
  },
});

export const commands: Record<string, Command> = {
  plan: setMode('plan'),
  ask: setMode('ask'),
  go: {
    about: 'Says that the plan is right, and starts the work in Ask mode',
    async run(desk) {
      const { engine } = desk.chat;
      if (engine.mode !== 'plan' || desk.chat.now.state !== 'idle' || !desk.chat.id) {
        return note(desk, 'There is no plan to start. /plan sets Plan mode.');
      }
      await engine.setMode('ask');
      await desk.refresh();
      await desk.chat.send('The plan is right. Do it now.');
    },
  },
  changes: {
    about: 'Shows what this chat changed',
    async run(desk) {
      const { steps } = desk.chat.engine;
      const found = await steps.list(desk.chat.id ?? '');
      if (found.length === 0) return note(desk, 'This chat has changed no files.');
      const { copies } = steps;
      const first = new Map<string, Step['changes'][string]>();
      for (const { changes } of found.toReversed()) {
        for (const [path, change] of Object.entries(changes)) {
          first.set(path, {
            before: first.get(path)?.before ?? change.before,
            after: change.after,
          });
        }
      }
      const lines: string[] = [];
      for (const [path, { before, after }] of first) {
        const text = async (state: typeof before) => {
          const bytes = await copies.read(state);
          return bytes ? textOf(bytes) : '';
        };
        const [was, is] = [await text(before), await text(after)];
        const kind = before === null ? 'new' : after === null ? 'deleted' : 'changed';
        const count = was === undefined || is === undefined ? undefined : counted(was, is);
        lines.push(
          `  ${plain(path)}  ${kind}${count ? `  +${count.added} -${count.removed}` : ''}`,
        );
      }
      note(
        desk,
        `${files(first.size)} in ${found.length} ${found.length === 1 ? 'step' : 'steps'}. /undo goes back.\n${lines.join('\n')}`,
      );
    },
  },
  undo: {
    about: 'Goes back to before a step',
    async run(desk) {
      const { chat } = desk;
      if (chat.now.state !== 'idle') return note(desk, 'Stop what it is doing first, with Esc.');
      const { steps } = chat.engine;
      const all = await steps.list();
      if (all.length === 0) return note(desk, 'There is nothing to undo.');
      const chosen = await desk.choose(
        'Go back to before which step? All that came after it is undone too.',
        all.slice(0, 50).map((step) => ({
          label: `${plain(step.title).replaceAll('\n', ' ')}  (${files(Object.keys(step.changes).length)}, ${when(step.at)})`,
          value: step.id,
        })),
      );
      if (chosen === undefined) return;
      const plan = await steps.plan(chosen);
      const edited = plan.files.filter((file) => file.edited).map(({ path }) => plain(path));
      let also: 'keep edited' | 'edited too' = 'keep edited';
      if (edited.length > 0) {
        const answer = await desk.choose(
          `These files were changed since, not by a step here:\n${edited.map((path) => `  ${path}`).join('\n')}`,
          [
            { label: 'Leave those files as they are', value: 'keep edited' as const },
            { label: 'Put them back too, and lose those changes', value: 'edited too' as const },
          ],
        );
        if (answer === undefined) return;
        also = answer;
      }
      const { back, left } = await steps.undo(chosen, also);
      const list = (paths: string[]) => paths.map((path) => `  ${plain(path)}`).join('\n');
      note(
        desk,
        [
          back.length > 0
            ? `Put back ${files(back.length)}:\n${list(back)}`
            : 'No file was put back.',
          left.length > 0 && `Left as they are:\n${list(left)}`,
          'This does not cover files that git ignores, or anything outside of the project.',
        ]
          .filter(Boolean)
          .join('\n'),
      );
    },
  },
  details: {
    about: 'Shows what each step of the last task gave back. Ctrl and O does the same',
    run: ({ chat }) => chat.details(),
  },
  chats: {
    about: 'Goes to an earlier chat of this project',
    async run(desk) {
      const all = await desk.chat.engine.chats();
      if (all.length === 0) return note(desk, 'There are no chats yet.');
      const chosen = await desk.choose(
        'Which chat?',
        all.map(({ id, title, updatedAt }) => ({
          label: `${plain(title).replaceAll('\n', ' ')}  (${when(updatedAt)})`,
          value: id,
        })),
      );
      if (chosen !== undefined) await desk.open(chosen);
    },
  },
  new: { about: 'Starts a new chat', run: (desk) => desk.open() },
  memory: {
    about: 'Shows what it remembers about this project, to delete some of it',
    async run(desk) {
      const { engine } = desk.chat;
      const all = await engine.memories();
      if (all.length === 0) {
        return note(desk, 'It remembers nothing yet. Say "remember that ..." in a chat.');
      }
      const chosen = await desk.choose(
        'What it remembers. Enter deletes one, and Esc closes this.',
        all.map(({ id, text }) => ({ label: plain(text), value: id })),
      );
      if (chosen === undefined) return;
      await engine.forget(chosen);
      note(desk, 'Deleted.');
    },
  },
  rules: {
    about: 'Shows what you said "always" to, to delete some of it',
    async run(desk) {
      const { engine } = desk.chat;
      const all = await engine.rules();
      if (all.length === 0) return note(desk, 'There are no rules in this project.');
      const chosen = await desk.choose(
        'The rules of this project. Enter deletes one, and Esc closes this.',
        all.map(({ id, text }) => ({ label: plain(text), value: id })),
      );
      if (chosen === undefined) return;
      await engine.deleteRule(chosen);
      note(desk, 'Deleted. It will ask again.');
    },
  },
  model: {
    about: 'Uses another AI model in this project. /model alone shows the list',
    async run(desk, words) {
      const { engine } = desk.chat;
      let model = words === '' ? undefined : modelChoice(words);
      if (!model) {
        const all = await usableModels(engine);
        if (all.length === 0) return note(desk, 'No model answers now. /setup adds a key.');
        const now = await engine.model();
        model = await desk.choose(
          `It uses ${now ? modelName(now) : 'no model yet'}. Which one from now on?`,
          all.map((one) => ({ label: plain(modelName(one)), value: one })),
        );
        if (!model) return;
      }
      await engine.useModel(model);
      note(desk, `It uses ${modelName(model)} from now on.`);
      await desk.refresh();
    },
  },
  sites: {
    about: 'Sites that commands may reach. /sites add <site> allows one more',
    async run(desk, words) {
      const { engine } = desk.chat;
      const sites = await engine.sites();
      const [verb = '', site = ''] = words.split(/\s+/);
      if (verb === 'add' && site !== '') {
        await engine.setSites([...sites, site]);
        return note(desk, `Commands in this project may reach ${siteOf(site)} from now on.`);
      }
      if (words !== '') return note(desk, 'Write /sites, or /sites add <site>.');
      const problem = await engine.sandbox.problem();
      if (problem) {
        return note(
          desk,
          `${problem}\nWithout it, a command can reach every site, and you see each one first.`,
        );
      }
      if (sites.length === 0) {
        return note(
          desk,
          `Commands in the sandbox reach only the usual places for libraries, such as ${usualSites[0]}. /sites add <site> allows one more.`,
        );
      }
      const chosen = await desk.choose(
        'Commands may reach these, and the usual places for libraries. Enter takes one away, and Esc closes this.',
        sites.map((one) => ({ label: one, value: one })),
      );
      if (chosen === undefined) return;
      await engine.setSites(sites.filter((one) => one !== chosen));
      note(desk, `Commands do not reach ${chosen} any more.`);
    },
  },
  setup: { about: 'Adds a key, or a model on this computer', run: async (desk) => desk.setup() },
  help: {
    about: 'Shows this',
    async run(desk) {
      const list = Object.entries(commands).map(
        ([name, { about }]) => `  /${name.padEnd(9)}${about}`,
      );
      note(
        desk,
        [
          ...list,
          '',
          '  Esc         Stops what it is doing',
          '  Shift+Tab   Changes the mode',
          '  Alt+Enter   Starts a new line, and so does \\ before Enter',
          '  Ctrl+C      Closes Netro Code. What is not finished waits for you',
        ].join('\n'),
      );
    },
  },
  quit: { about: 'Closes Netro Code', run: async (desk) => desk.quit() },
};

/** Whether a message is a command. A path such as /src/a.ts is not. */
export const isCommand = (text: string) => /^\/[a-z]+(\s|$)/.test(text);

export async function runCommand(desk: Desk, text: string): Promise<void> {
  const [, name = '', words = ''] = /^\/([a-z]+)\s*([^]*)$/.exec(text) ?? [];
  const found = Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!found) return note(desk, `There is no /${name}. /help shows what there is.`);
  try {
    await found.run(desk, words.trim());
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    desk.chat.add({ type: 'problem', text: error.message });
  }
}
