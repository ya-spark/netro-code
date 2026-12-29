import { Box, Text } from 'ink';
import { useState } from 'react';
import { counted } from '../diff.js';
import type { Ask } from '../engine.js';
import { plain } from '../words.js';
import { Choice, type Option } from './choice.js';
import type { Draft } from './input.js';
import { Lines, partLines, Parts, type Shown } from './lines.js';

export type Reply =
  | { type: 'answer'; answer: 'allow' | 'deny'; always: boolean }
  | { type: 'parts'; chosen: boolean[] }
  | { type: 'instead' };

/** All of what will happen, so that nobody allows what they did not see. */
function contentOf({ action, edit }: Ask): { title: string; lines: Shown[] } {
  if (edit) {
    const { added, removed } = counted(edit.before ?? '', edit.after);
    const verb = edit.before === undefined ? 'Make' : 'Change';
    return {
      title: `${verb} ${plain(edit.path)}? (+${added} -${removed})`,
      lines: edit.parts.flatMap((part, at) => partLines(part, at, edit.parts.length)),
    };
  }
  const { command, path, seconds, outside } = action.details as Record<string, unknown>;
  if (action.name === 'folders.run_command') {
    return {
      title: 'Run this command?',
      lines: [
        ...plain(String(command))
          .split('\n')
          .map((text) => ({ text: `  ${text}` })),
        { text: `In ${plain(String(path))}, for at most ${String(seconds)} seconds.`, dim: true },
        outside === false
          ? { text: 'In the sandbox: it can change files only in the project.', dim: true }
          : {
              text: 'Outside the sandbox: it can do all that you can, also to other files.',
              color: 'red' as const,
            },
      ],
    };
  }
  if (action.name === 'code.git_commit') {
    const {
      message,
      files = [],
      left = [],
      branch,
      on,
    } = action.details as {
      message: string;
      files?: string[];
      left?: string[];
      branch?: string;
      on?: string;
    };
    return {
      title: branch
        ? `Make the branch ${plain(branch)}, and commit there?`
        : `Commit on ${plain(on ?? '')}?`,
      lines: [
        ...plain(message)
          .split('\n')
          .map((text) => ({ text: `  ${text}` })),
        { text: 'With the changes of this chat in:', dim: true },
        ...files.map((file) => ({ text: `  ${plain(file)}` })),
        ...(left.length > 0
          ? [
              { text: 'These changes stay out of it:', dim: true },
              ...left.map((line) => ({ text: `  ${plain(line)}` })),
            ]
          : []),
      ],
    };
  }
  if (action.name === 'code.open_pull_request') {
    const { repository, from, branch, base, commits, left, title, body, draft, number } =
      action.details as {
        repository: string;
        from?: string;
        branch: string;
        base: string;
        commits: string[];
        left: string[];
        title?: string;
        body?: string;
        draft?: boolean;
        number?: number;
      };
    return {
      title:
        number === undefined
          ? `Push ${plain(branch)}, and open a ${draft ? 'draft ' : ''}pull request?`
          : `Push ${plain(branch)} to pull request #${number}?`,
      lines: [
        ...(title === undefined ? [] : [{ text: plain(title) }, { text: '' }]),
        ...(body
          ? [
              ...plain(body)
                .split('\n')
                .map((text) => ({ text })),
              { text: '' },
            ]
          : []),
        {
          text: `On ${plain(repository)}${from === undefined ? '' : `, from ${plain(from)}`}, into ${plain(base)}. Everyone who can see it there sees this.`,
          dim: true,
        },
        { text: 'With these commits:', dim: true },
        ...commits.map((line) => ({ text: `  ${plain(line)}` })),
        ...(left.length > 0
          ? [
              { text: 'These changes are not in a commit, and stay out of it:', dim: true },
              ...left.map((path) => ({ text: `  ${plain(path)}` })),
            ]
          : []),
      ],
    };
  }
  const lines = action.targets['secret']
    ? [{ text: 'This file usually holds passwords or keys. The AI model would read it.' }]
    : action.name === 'folders.folder_read' || action.name.startsWith('folders.')
      ? []
      : plain(JSON.stringify(action.details, null, 2))
          .split('\n')
          .map((text) => ({ text }));
  return { title: `${plain(action.summary)}?`, lines };
}

/** Shows what will happen, and asks. */
export function Approval({
  ask,
  more,
  draft,
  onReply,
}: {
  ask: Ask;
  more: number;
  draft: { current: Draft };
  onReply(reply: Reply): void;
}) {
  const [choosing, setChoosing] = useState(false);
  const { title, lines } = contentOf(ask);
  const { edit, suggested } = ask;
  if (choosing && edit) {
    return (
      <Parts
        parts={edit.parts}
        yes="Take this part"
        no="Leave it out"
        onDone={(chosen) => (chosen ? onReply({ type: 'parts', chosen }) : setChoosing(false))}
      />
    );
  }
  const [rule] = suggested;
  const options: Option<Reply | 'parts'>[] = [
    { label: 'Allow once', value: { type: 'answer', answer: 'allow', always: false } },
  ];
  if (rule)
    options.push({
      label: 'Allow always',
      value: { type: 'answer', answer: 'allow', always: true },
    });
  if (edit && edit.parts.length > 1) options.push({ label: 'Choose parts', value: 'parts' });
  options.push({ label: 'Deny once', value: { type: 'answer', answer: 'deny', always: false } });
  if (rule)
    options.push({ label: 'Deny always', value: { type: 'answer', answer: 'deny', always: true } });
  options.push({ label: 'Say what to do instead', value: { type: 'instead' } });

  return (
    <Box flexDirection="column">
      <Text bold>{title}</Text>
      <Lines lines={lines} />
      {rule && <Text dimColor>&quot;Always&quot; means: {plain(rule.text)}.</Text>}
      {more > 0 && <Text dimColor>{more} more to answer after this.</Text>}
      <Choice
        options={options}
        draft={draft}
        onChoose={(value) => {
          if (value === 'parts') setChoosing(true);
          else if (value) onReply(value);
        }}
      />
    </Box>
  );
}
