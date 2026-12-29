import { counted, type Part } from './diff.js';
import type { Ask } from './engine.js';
import type { Checks } from './git.js';
import { plain } from './words.js';

/** One line of what a person is shown before they say yes. */
export interface Shown {
  text: string;
  color?: 'green' | 'red';
  dim?: boolean;
}

const lineOf = (line: string): Shown =>
  line.startsWith('+')
    ? { text: line, color: 'green' }
    : line.startsWith('-')
      ? { text: line, color: 'red' }
      : { text: line };

export const partLines = (part: Part, at: number, all: number): Shown[] => [
  {
    text: all > 1 ? `Part ${at + 1} of ${all}, line ${part.after}` : `Line ${part.after}`,
    dim: true,
  },
  ...part.lines.flatMap((line) => plain(line).split('\n').map(lineOf)),
];

/** What the project runs by itself then. The person says yes to that too. */
function checkLines(checks: Checks | undefined, when: string): Shown[] {
  if (!checks) return [];
  return [
    {
      text: `${when}, git runs these checks of the project, outside the sandbox: ${plain(checks.names.join(', '))}.`,
      dim: true,
    },
    ...(checks.changed.length > 0
      ? [
          {
            text: 'They are not as in the last commit. Look at them first:',
            color: 'red' as const,
          },
          ...checks.changed.map((path) => ({ text: `  ${plain(path)}` })),
        ]
      : []),
  ];
}

/** All of what will happen, so that nobody allows what they did not see. */
export function contentOf({ action, edit }: Ask): { title: string; lines: Shown[] } {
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
      checks,
    } = action.details as {
      message: string;
      files?: string[];
      left?: string[];
      branch?: string;
      on?: string;
      checks?: Checks;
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
        ...checkLines(checks, 'With the commit'),
      ],
    };
  }
  if (action.name === 'code.open_pull_request') {
    const { repository, from, branch, base, commits, left, title, body, draft, number, checks } =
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
        checks?: Checks;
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
        ...checkLines(checks, 'Before the push'),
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
