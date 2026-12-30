import type { Id } from '@netro-runtime/contracts';
import type { Conversation } from '../conversation.js';
import { modelChoice, modelName } from '../models.js';
import { modes } from '../mode.js';
import { Problem } from '../problem.js';
import { siteOf, usualSites } from '../sandbox.js';
import { mostSteps } from '../engine.js';
import { serverOf } from '../servers.js';
import { homeOf, Setup, usableModels } from '../setup.js';
import { type Changed, changesOf, type Kept, listOf } from '../review.js';
import { dollars, files, plain, usedText } from '../words.js';
import type { Option } from './choice.js';

/** What a command may do with the screen. */
export interface Desk {
  chat: Conversation;
  /** Has the person choose. Nothing if they pressed Esc. */
  choose<T>(title: string, options: Option<T>[]): Promise<T | undefined>;
  /** Has the person look at changes. Nothing if they pressed Esc. */
  review(changed: Changed[]): Promise<{ file: Changed; kept: Kept }[] | undefined>;
  /** Has the person paste a key, which is not shown. Nothing if they pressed Esc. */
  askKey(text: string): Promise<string | undefined>;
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
const note = ({ chat }: Desk, text: string) => chat.add({ type: 'note', text });

const setMode = (mode: keyof typeof modes): Command => ({
  about: `${modes[mode].name} mode. ${modes[mode].about}`,
  async run(desk) {
    await desk.chat.engine.setMode(mode);
    note(desk, `${modes[mode].name} mode. ${modes[mode].about}.`);
    if (mode === 'auto' && (await desk.chat.engine.sandbox.problem()) !== undefined)
      note(
        desk,
        'There is no sandbox here, so it still asks before each command. /sites says why.',
      );
    await desk.refresh();
  },
});

export const commands: Record<string, Command> = {
  plan: setMode('plan'),
  ask: setMode('ask'),
  auto: setMode('auto'),
  go: {
    about: 'Starts the work of a plan in Ask mode. /go auto does it in Auto mode',
    async run(desk, words) {
      const { engine } = desk.chat;
      if (engine.mode !== 'plan' || desk.chat.now.state !== 'idle' || !desk.chat.id) {
        return note(desk, 'There is no plan to start. /plan sets Plan mode.');
      }
      if (words !== '' && words !== 'auto') return note(desk, 'Write /go, or /go auto.');
      await engine.setMode(words === 'auto' ? 'auto' : 'ask');
      await desk.refresh();
      await desk.chat.send('The plan is right. Do it now.');
    },
  },
  changes: {
    about: 'Shows what this chat changed',
    async run(desk) {
      const { steps } = desk.chat.engine;
      const found = await steps.list(desk.chat.id ?? '');
      const changed = await changesOf(steps, found.reverse());
      if (changed.length === 0) return note(desk, 'This chat has changed no files.');
      const count = `${files(changed.length)} in ${found.length} ${found.length === 1 ? 'step' : 'steps'}`;
      note(desk, `${count}. /undo goes back.\n${listOf(changed)}`);
    },
  },
  review: {
    about: 'Goes through what this chat changed, to keep it or put it back',
    async run(desk) {
      const { chat } = desk;
      if (chat.now.state !== 'idle') return note(desk, 'Stop what it is doing first, with Esc.');
      const changed = chat.id === undefined ? [] : await chat.engine.toReview(chat.id);
      if (changed.length === 0) return note(desk, 'There is nothing new to look at.');
      const reviewed = await desk.review(changed);
      if (!reviewed) return note(desk, 'Nothing was put back.');
      await chat.engine.review(chat.id!, reviewed);
      const back = reviewed.filter(({ kept }) => !kept.every(Boolean));
      note(
        desk,
        back.length === 0
          ? 'You kept everything.'
          : `Put back what you did not keep of ${files(back.length)}:\n${back.map(({ file }) => `  ${plain(file.path)}`).join('\n')}\n/undo has it too, if you want it again.`,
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
  github: {
    about: 'Adds a token for GitHub, for pull requests and issues',
    async run(desk) {
      const { engine } = desk.chat;
      const setup = await Setup.read(homeOf(engine.project));
      if (setup.keyOf('github') !== undefined) {
        const answer = await desk.choose('There is a token for GitHub.', [
          { label: 'Use another one', value: 'other' as const },
          { label: 'Forget it', value: 'forget' as const },
        ]);
        if (answer === undefined) return;
        if (answer === 'forget') {
          await setup.save({ forget: ['github'] });
          return note(desk, 'Forgotten here. To end it, delete it on GitHub too.');
        }
      }
      const key = await desk.askKey(
        'Paste a token for GitHub, and press Enter. You make one at https://github.com/settings/personal-access-tokens/new. Choose the repositories it is for, and allow it to read and write pull requests, and to read issues, contents and actions. Esc goes back.',
      );
      if (key === undefined) return;
      const who = await engine.github.whose(key.trim());
      await setup.save({ keys: { github: key.trim() } });
      note(desk, `It works, and belongs to ${plain(who)}. It is for all of your projects.`);
    },
  },
  servers: {
    about: 'Tools from MCP servers. /servers add <name> <address or command> adds one',
    async run(desk, words) {
      const { servers, scope, agentId, project } = desk.chat.engine;
      if (desk.chat.now.state !== 'idle')
        return note(desk, 'Stop what it is doing first, with Esc.');
      const [, given] = /^add\s+([^]+)$/.exec(words) ?? [];
      if (given !== undefined) {
        const server = serverOf(given);
        const add = async (key?: string) => {
          const tools = await servers.add(scope, agentId, server, key);
          const list = tools.map((name) => `  ${plain(name)}`).join('\n');
          note(
            desk,
            `${server.name} is added, for all of your projects. You are asked before each use of a tool. It has:\n${list}`,
          );
        };
        try {
          return await add();
        } catch (error) {
          if (!(error instanceof Problem) || !('url' in server)) throw error;
          const key = await desk.askKey(
            `${error.message} If it needs a key, paste it and press Enter. Esc goes back.`,
          );
          if (key === undefined) return;
          return add(key.trim());
        }
      }
      if (words !== '')
        return note(desk, 'Write /servers, or /servers add <name> <address or command>.');
      const { servers: all } = await Setup.read(homeOf(project));
      if (all.length === 0)
        return note(
          desk,
          'There are no servers. /servers add <name> <address or command> adds one, for all of your projects.',
        );
      const chosen = await desk.choose(
        'The servers for all of your projects. Enter removes one, and Esc closes this.',
        all.map((one) => ({
          label: `${one.name}  (${plain('url' in one ? one.url : [one.command, ...one.args].join(' '))}, ${one.tools.length} tools)`,
          value: one.name,
        })),
      );
      if (chosen === undefined) return;
      await servers.remove(scope, agentId, chosen);
      note(desk, `${chosen} is removed.`);
    },
  },
  limits: {
    about: 'How much a task may use before it asks. Such as /limits steps 100, or cost 5',
    async run(desk, words) {
      const { engine } = desk.chat;
      if (words !== '') {
        const [, what, given] = /^(steps|cost)\s+\$?(\d+(?:\.\d+)?|none)$/.exec(words) ?? [];
        const amount = given === 'none' ? null : Number(given);
        const fits =
          what === 'cost' ||
          (what === 'steps' && Number.isInteger(amount) && amount! >= 1 && amount! <= mostSteps);
        if (!fits) {
          throw new Problem(
            'Write such as /limits steps 100, with 1 to 500, or /limits cost 5, in dollars. /limits cost none takes that one away.',
          );
        }
        await engine.setLimits(what === 'steps' ? { steps: amount! } : { cost: amount });
      }
      const { steps, cost } = await engine.limits();
      note(
        desk,
        `A task stops to ask after ${steps} steps${cost === null ? ', whatever it costs' : ` or ${dollars(cost)}, whichever comes first`}.`,
      );
    },
  },
  usage: {
    about: 'Shows the tokens and the cost of this chat, and of this project',
    async run(desk) {
      const { engine, id } = desk.chat;
      const [{ today, all, models }, chat] = [
        await engine.usage(),
        id === undefined ? undefined : await engine.cost(id),
      ];
      const whole = (count: number) => count.toLocaleString('en-US');
      const rows: [string, string][] = [
        ...(chat ? [['This chat', usedText(chat, whole)] as [string, string]] : []),
        ['Today', usedText(today, whole)],
        ['This project', usedText(all, whole)],
        ...models.map(({ name, used }): [string, string] => [name, usedText(used, whole)]),
      ];
      const width = Math.max(...rows.map(([name]) => name.length)) + 2;
      note(
        desk,
        [
          'The cost is an estimate. The bill of your AI provider is what counts.',
          ...rows.map(([name, text]) => `  ${name.padEnd(width)}${text}`),
        ].join('\n'),
      );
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
