import type { Id } from '@netro-runtime/contracts';
import { Box, Static, Text, useApp, useInput, useWindowSize } from 'ink';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Conversation, type Entry } from '../conversation.js';
import type { Engine } from '../engine.js';
import { type ModelChoice, modelName } from '../models.js';
import { type Mode, modes } from '../mode.js';
import { messageOf } from '../problem.js';
import type { Changed } from '../review.js';
import { dollars, type Line, linesOf } from '../words.js';
import { Approval, type Reply } from './approval.js';
import { Choice, type Option } from './choice.js';
import { type Desk, isCommand, runCommand } from './commands.js';
import { type Draft, Input } from './input.js';
import { Review, type Reviewed } from './review.js';
import { KeyInput, SetupScreen } from './setup.js';

export interface AppProps {
  engine: Engine;
  /** An earlier chat to go on in. */
  chatId?: Id;
  /** The first message. */
  first?: string;
  /** There is no AI model to use yet. */
  needsSetup?: boolean;
  /** Something to tell when it is known, such as about a new version. */
  news?: Promise<string | undefined>;
}

interface Asking {
  title: string;
  options: Option<unknown>[];
  answer(value: unknown): void;
}

export function App({ engine, chatId, first, needsSetup = false, news }: AppProps) {
  const { exit } = useApp();
  const { columns, rows } = useWindowSize();
  const [, draw] = useState(0);
  const redraw = useCallback(() => draw((count) => count + 1), []);
  /** All that was shown so far, also from chats before this one. */
  const shown = useRef<Entry[]>([]);
  const taken = useRef(0);
  const chat = useRef<Conversation>(undefined);
  const draft = useRef<Draft>({ text: '', at: 0, keyAt: 0 });
  const [model, setModel] = useState('');
  const [inSetup, setInSetup] = useState(needsSetup);
  const waiting = useRef(needsSetup ? first : undefined);
  const [asking, setAsking] = useState<Asking>();
  const [reviewing, setReviewing] = useState<{
    changed: Changed[];
    answer(reviewed: Reviewed | undefined): void;
  }>();
  const [forKey, setForKey] = useState<{ text: string; answer(key: string | undefined): void }>();
  const [instead, setInstead] = useState(false);

  /** What is over is written once, above the rest, and scrolls away with the terminal. */
  const update = useCallback(() => {
    const { entries } = chat.current!;
    if (entries.length > taken.current) {
      shown.current = [...shown.current, ...entries.slice(taken.current)];
      taken.current = entries.length;
    }
    redraw();
  }, [redraw]);

  const open = useCallback(
    async (id?: Id) => {
      // What it was doing goes on, and is there when the person comes back to that chat.
      const next = new Conversation(engine, () => {
        if (chat.current === next) update();
      });
      chat.current = next;
      taken.current = 0;
      setInstead(false);
      if (id !== undefined) await next.open(id);
      redraw();
    },
    [engine, redraw, update],
  );
  if (!chat.current) {
    chat.current = new Conversation(engine, update);
  }

  const problem = useCallback((error: unknown) => {
    const message = messageOf(error);
    chat.current!.add({ type: 'problem', text: message });
  }, []);

  const refresh = useCallback(async () => {
    const found = await engine.model();
    setModel(found ? modelName(found) : 'no AI model');
  }, [engine]);

  useEffect(() => {
    const begin = async () => {
      await refresh();
      if (chatId !== undefined) await chat.current!.open(chatId);
      if (first !== undefined && !needsSetup) await chat.current!.send(first);
    };
    begin().catch(problem);
    void news?.then((text) => {
      if (text !== undefined) chat.current!.add({ type: 'note', text });
    });
    // Only once.
  }, []);

  const desk = (): Desk => ({
    chat: chat.current!,
    choose: <T,>(title: string, options: Option<T>[]) =>
      new Promise<T | undefined>((done) =>
        setAsking({
          title,
          options,
          answer(value) {
            setAsking(undefined);
            done(value as T | undefined);
          },
        }),
      ),
    review: (changed) =>
      new Promise((done) =>
        setReviewing({
          changed,
          answer(reviewed) {
            setReviewing(undefined);
            done(reviewed);
          },
        }),
      ),
    askKey: (text) =>
      new Promise((done) =>
        setForKey({
          text,
          answer(key) {
            setForKey(undefined);
            done(key);
          },
        }),
      ),
    open,
    refresh,
    setup: () => setInSetup(true),
    quit: () => exit(),
  });

  const { now } = chat.current;
  const { state } = now;
  const typing =
    !inSetup && !reviewing && !forKey && asking === undefined && (state !== 'asking' || instead);

  const send = (text: string) => {
    setInstead(false);
    const work = isCommand(text) ? runCommand(desk(), text) : chat.current!.send(text);
    work.catch(problem);
  };
  const reply = (given: Reply) => {
    const [ask] = now.asks;
    if (!ask) return;
    if (given.type === 'instead') return setInstead(true);
    const work =
      given.type === 'parts'
        ? chat.current!.answerParts(ask, given.chosen)
        : chat.current!.answer(ask, given.answer, given.always);
    work.catch(problem);
  };

  useInput((input, key) => {
    if (key.ctrl && input === 'c') return exit();
    if (key.ctrl && input === 'o') return void chat.current!.details().catch(problem);
    if (key.tab && key.shift) {
      const next = nextMode[engine.mode];
      return void engine.setMode(next).then(redraw, problem);
    }
    if (key.escape && asking === undefined && !reviewing && !forKey && !inSetup) {
      if (instead) return setInstead(false);
      if (state !== 'idle') chat.current!.stop().catch(problem);
    }
  });

  const setupDone = (model: ModelChoice | undefined) => {
    setInSetup(false);
    refresh().catch(problem);
    if (!model) return;
    chat.current!.add({
      type: 'note',
      text: `It uses ${modelName(model)}. /model changes that for this project.`,
    });
    const text = waiting.current;
    waiting.current = undefined;
    if (text !== undefined) chat.current!.send(text).catch(problem);
  };

  const cost = now.cost.total === 0 && now.cost.all ? '$0.00' : dollars(now.cost.total);
  return (
    <>
      <Static items={shown.current}>
        {(entry, at) => <Over key={at} entry={entry} width={columns} />}
      </Static>
      <Box flexDirection="column" marginTop={1}>
        {(state === 'working' || state === 'asking' || state === 'held') && (
          <Working chat={chat.current} rows={rows} columns={columns} />
        )}
        {inSetup && <SetupScreen engine={engine} onDone={setupDone} />}
        {asking && (
          <Choice title={asking.title} options={asking.options} onChoose={asking.answer} />
        )}
        {forKey && (
          <KeyInput
            text={forKey.text}
            onKey={forKey.answer}
            onLeave={() => forKey.answer(undefined)}
          />
        )}
        {reviewing && <Review changed={reviewing.changed} onDone={reviewing.answer} />}
        {!asking && !inSetup && state === 'asking' && !instead && now.asks[0] && (
          <Approval
            key={now.asks[0].approvalId}
            ask={now.asks[0]}
            more={now.asks.length - 1}
            draft={draft}
            onReply={reply}
          />
        )}
        {!asking && !inSetup && state === 'held' && (
          <Held
            why={now.why ?? ''}
            onChoose={(go) => {
              const work = go ? chat.current!.carryOn() : chat.current!.stop();
              work.catch(problem);
            }}
          />
        )}
        {typing && state !== 'held' && (
          <Input
            draft={draft}
            isActive
            hint={
              instead
                ? 'What should it do instead?'
                : state === 'working'
                  ? 'Type to change its direction. Esc stops it.'
                  : engine.mode === 'plan' && chat.current.id !== undefined
                    ? 'Ask on, or /go to start the work'
                    : 'What should be done? /help shows the commands.'
            }
            onSend={send}
          />
        )}
        <Text dimColor wrap="truncate">
          {modes[engine.mode].name} mode | {model} | {cost}
          {!now.cost.all && ' and more, as a price is not known'} | {engine.project.name}
        </Text>
      </Box>
    </>
  );
}

const nextMode: Record<Mode, Mode> = { ask: 'plan', plan: 'auto', auto: 'ask' };

const signs = { doing: '…', done: '✓', failed: '✗', said: ' ' } as const;

function StepLine({ line }: { line: Line }) {
  return (
    <Text {...(line.state === 'failed' && { color: 'red' as const })}>
      {signs[line.state]} {line.text}
      {line.problem !== undefined && `: ${line.problem}`}
    </Text>
  );
}

/** Something that is over. */
function Over({ entry, width }: { entry: Entry; width: number }) {
  switch (entry.type) {
    case 'user':
      return (
        <Box marginTop={1} width={width}>
          <Text bold>{'> '}</Text>
          <Text bold>{entry.text}</Text>
        </Box>
      );
    case 'steps':
      return (
        <Box flexDirection="column" marginTop={1} width={width}>
          {entry.lines.map((line, at) => (
            <StepLine key={at} line={line} />
          ))}
        </Box>
      );
    case 'details':
      return (
        <Box flexDirection="column" marginTop={1} width={width}>
          <Text bold>{entry.title}</Text>
          <Box marginLeft={2}>
            <Text>{entry.text}</Text>
          </Box>
        </Box>
      );
    default:
      return (
        <Box marginTop={1} width={width}>
          <Text
            {...(entry.type === 'problem' && { color: 'red' as const })}
            {...(entry.type === 'note' && { dimColor: true })}
          >
            {entry.type === 'problem' && 'Problem: '}
            {entry.text}
          </Text>
        </Box>
      );
  }
}

const mostSteps = 6;

/** What it is doing. Only the end of it, because this part is drawn again and again. */
function Working({ chat, rows, columns }: { chat: Conversation; rows: number; columns: number }) {
  const { now } = chat;
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const count = () => setSeconds(Math.floor((Date.now() - now.since) / 1000));
    count();
    const timer = setInterval(count, 1000);
    return () => clearInterval(timer);
  }, [now.since]);
  const lines = linesOf(now.steps, chat.engine.project.root);
  const more = lines.length - mostSteps;
  const text = now.text.trim();
  const room = Math.max(3, rows - 14);
  const end = text
    .split('\n')
    .flatMap((line) => line.match(new RegExp(`.{1,${Math.max(20, columns - 2)}}`, 'gu')) ?? [''])
    .slice(-room);
  return (
    <Box flexDirection="column" marginBottom={1}>
      {more > 0 && <Text dimColor> {more} steps before this</Text>}
      {lines.slice(-mostSteps).map((line, at) => (
        <Box key={at} height={1} overflow="hidden">
          <Text wrap="truncate">
            {signs[line.state]} {line.text.replaceAll('\n', ' ')}
          </Text>
        </Box>
      ))}
      {text !== '' && <Text>{end.join('\n')}</Text>}
      {now.state === 'working' && <Text dimColor>Working, {seconds} seconds</Text>}
    </Box>
  );
}

function Held({ why, onChoose }: { why: string; onChoose(go: boolean): void }) {
  return (
    <Choice
      title={why}
      options={[
        { label: 'Carry on', value: true },
        { label: 'Stop here', value: false },
      ]}
      onChoose={(go) => onChoose(go === true)}
    />
  );
}
