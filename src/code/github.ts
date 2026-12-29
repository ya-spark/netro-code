import {
  GatewayFailure,
  Gateways as Services,
  github,
  keepInMemory,
  type Service,
  SignIns,
} from '@netro-gateway/core';
import {
  type Action,
  type Gateways,
  type Json,
  PluginFailure,
  type ToolInfo,
} from '@netro-runtime/contracts';
import type { NetroRuntime } from '@netro-runtime/core';
import type { Commits } from './commit.js';
import { git, type GitResult } from './git.js';
import { asFailure, runsWith } from './git-tools.js';
import { Problem } from './problem.js';
import type { Project } from './project.js';
import { codeId } from './search.js';

export const pullRequestAction = `${codeId}.open_pull_request`;

const text = (description: string) => ({ type: 'string', description });

const openTool: ToolInfo = {
  name: 'open_pull_request',
  description:
    'Pushes the branch you are on to GitHub and opens a pull request for it. If there is one already, it only pushes the new commits to it. Only when the user asks for it. Commit first, with git_commit, as only commits go along. The user sees all of it first.',
  input: {
    type: 'object',
    properties: {
      title: text('What it does, in one line.'),
      body: text('What changed and why, how it was checked, and what is not done. In Markdown.'),
      base: text('The branch it should go into. Leave out for the main one.'),
      draft: { type: 'boolean', description: 'Open it as a draft.' },
    },
    required: ['title', 'body'],
  },
  effect: 'post',
};

const parts = {
  about: 'the title, the text and the state of an issue or pull request',
  comments: 'the comments on it',
  reviews: 'what reviewers said about lines of a pull request',
  checks: 'the checks of a pull request, with an id for each',
  log: 'the end of the log of a check, with the id of that check as the number',
};
type Part = keyof typeof parts;

const readTool: ToolInfo = {
  name: 'read_github',
  description: `Reads an issue or pull request of this project on GitHub. ${Object.entries(parts)
    .map(([name, about]) => `"${name}" is ${about}`)
    .join(', ')}.`,
  input: {
    type: 'object',
    properties: {
      number: { type: 'integer', description: 'Such as 12, for #12.' },
      part: { type: 'string', enum: Object.keys(parts), description: 'Leave out for "about".' },
    },
    required: ['number'],
  },
  effect: 'read',
  // Anyone may have written it. So a model without tools reads it, and the agent gets its report.
  untrusted: true,
};

/** What each one does, in the words of a rule. */
export const githubWords: Record<string, string> = {
  open_pull_request: 'open pull requests',
  read_github: 'read issues and pull requests',
};

interface Repo {
  owner: string;
  name: string;
}
export interface Place {
  /** What git calls the place that the user pushes to. */
  remote: string;
  own: Repo;
  /** Where pull requests go. Another one than `own` for a fork. */
  into: Repo;
}

/** The repository of an address on GitHub, however git was given it. */
export function repoOf(address: string): Repo | undefined {
  const [, owner, name] =
    /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@(?:ssh\.)?github\.com(?::\d+)?[:/])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(
      address.trim(),
    ) ?? [];
  return owner && name ? { owner, name } : undefined;
}
const nameOf = ({ owner, name }: Repo) => `${owner}/${name}`;

const longest = 30_000;
const mostCommits = 50;
const said = ({ out, error }: GitResult) => `${out.toString('utf8')}\n${error}`.trim();

export interface GitHubOptions {
  /** The token of the user. */
  token: () => Promise<string | undefined>;
  /** Another server, for tests. */
  service?: Service;
}

/** GitHub, for one project, through Netro Gateway. */
export class GitHub {
  private open: { token: string; services: Services; accountId: string } | undefined;

  constructor(
    private readonly project: Project,
    private readonly options: GitHubOptions,
  ) {}

  get root(): string {
    return this.project.root;
  }

  private async line(...words: string[]): Promise<string | undefined> {
    const result = await git(this.project.root, words);
    return result.code === 0 ? result.out.toString('utf8').trim() : undefined;
  }

  /** Nothing if this project is not on GitHub. */
  async place(): Promise<Place | undefined> {
    if (!this.project.git) return undefined;
    const at = async (remote: string, ...more: string[]) => {
      const address = await this.line('remote', 'get-url', ...more, remote);
      return address === undefined ? undefined : repoOf(address);
    };
    const own = await at('origin', '--push');
    if (!own) return undefined;
    // What people call the original, in a fork.
    return { remote: 'origin', own, into: (await at('upstream')) ?? own };
  }

  async hasToken(): Promise<boolean> {
    return (await this.options.token()) !== undefined;
  }

  /** Uses one of GitHub's own tools. */
  async use(tool: string, input: { [name: string]: Json }): Promise<Json> {
    const token = await this.options.token();
    if (token === undefined) {
      throw new Problem('This needs a token for GitHub. The user adds one with /github.');
    }
    return this.with(token, tool, input);
  }

  private async with(token: string, tool: string, input: { [name: string]: Json }): Promise<Json> {
    if (this.open?.token !== token) {
      await this.close();
      const service = this.options.service ?? github;
      const signIns = new SignIns({ keep: keepInMemory(), services: () => [service] });
      const services = new Services({ services: () => [service], signIns });
      this.open = { token, services, accountId: await signIns.addKey(service.id, token) };
    }
    const { services, accountId } = this.open!;
    try {
      const result = await services.call({ serviceId: 'github', accountId, tool }, input);
      if (typeof result !== 'string') return result;
      try {
        return JSON.parse(result) as Json;
      } catch {
        return result;
      }
    } catch (error) {
      if (!(error instanceof GatewayFailure)) throw error;
      throw new Problem(
        error.code === 'not_allowed'
          ? `GitHub does not allow this with the token there is. It may be too old, or not be for this repository. The user can add another one with /github. ${error.message}`
          : `GitHub: ${error.message}`,
      );
    }
  }

  /** Whose token it is. Throws if GitHub does not take it. */
  async whose(token: string): Promise<string> {
    const { login } = ((await this.with(token, 'get_me', {})) ?? {}) as { login?: string };
    return login ?? 'someone';
  }

  async close(): Promise<void> {
    await this.open?.services.close();
    this.open = undefined;
  }

  /** What a pull request would be made of, with everything that is wrong said now. */
  async plan(commits: Commits, chatId: string, given: { base?: string | undefined }) {
    const place = await this.needPlace();
    const { on, isMain } = await commits.branch();
    if (on === undefined) throw new Problem('No branch is checked out.');
    const base = given.base ?? (await this.mainOf(place));
    if (isMain || on === base) {
      throw new Problem(
        `"${on}" is the main branch. A pull request needs a branch of its own. Commit on a new one with git_commit.`,
      );
    }
    const { owner, name: repo } = place.into;
    const found = await this.use('list_pull_requests', {
      ...{ owner, repo, state: 'open', head: `${place.own.owner}:${on}` },
    });
    const [there] = listIn(found);
    const into = there?.base ?? base;
    const remote = place.into === place.own ? place.remote : 'upstream';
    const from = (await this.line('rev-parse', '--verify', '--quiet', `${remote}/${into}`))
      ? `${remote}/${into}`
      : undefined;
    const log = await this.line(
      ...['log', '--format=%s', `--max-count=${mostCommits}`, 'HEAD'],
      ...(from ? ['--not', from] : []),
    );
    const messages = (log ?? '').split('\n').filter(Boolean);
    const changes = await commits.plan(chatId).catch(() => undefined);
    if (messages.length === 0) {
      throw new Problem(
        `There are no commits here that are not in ${into} already.${changes?.files.length ? ' Commit your changes first, with git_commit.' : ''}`,
      );
    }
    return {
      place,
      branch: on,
      base: into,
      commits: messages,
      head: (await this.line('rev-parse', 'HEAD'))!,
      /** Of this chat, and not in a commit. */
      left: changes?.files ?? [],
      ...(there && { number: there.number, url: there.url }),
    };
  }

  /** Never with force, so nothing of anyone else is lost. */
  async push({ remote }: Place, branch: string, head: string): Promise<void> {
    if ((await this.line('rev-parse', `refs/heads/${branch}`)) !== head) {
      throw new Problem('The branch has changed since the user looked. Try again.');
    }
    const ref = `refs/heads/${branch}`;
    const result = await git(
      this.project.root,
      ['push', '--set-upstream', remote, `${ref}:${ref}`],
      // The checks of a project can run before it.
      { patience: 15 * 60_000, checks: true },
    );
    if (result.code === 0) return;
    const why = said(result);
    if (/could not read Username|Permission denied|Authentication failed|403/i.test(why)) {
      throw new Problem(
        `Git could not sign in to GitHub to push. The user can run "git push" in a terminal of their own to see why. Git says: ${why}`,
      );
    }
    if (/\[rejected\]|non-fast-forward|fetch first/i.test(why)) {
      throw new Problem(
        `There are commits on GitHub that are not here, so nothing was pushed. Tell the user, and never use force. Git says: ${why}`,
      );
    }
    throw new Problem(`Nothing was pushed. Git says: ${why}`);
  }

  async create(
    { own, into }: Place,
    {
      branch,
      ...given
    }: { branch: string; base: string; title: string; body: string; draft: boolean },
  ): Promise<{ url: string }> {
    const head = own.owner === into.owner ? branch : `${own.owner}:${branch}`;
    const made = await this.use('create_pull_request', {
      ...{ owner: into.owner, repo: into.name, head },
      ...given,
    });
    return { url: String((made as { url?: string }).url ?? made) };
  }

  async read(number: number, part: Part): Promise<Json> {
    const { into } = await this.needPlace();
    const at = { owner: into.owner, repo: into.name };
    const request = (method: string) =>
      this.use('pull_request_read', { ...at, method, pullNumber: number, perPage: 50 });
    const issue = (method: string) =>
      this.use('issue_read', { ...at, method, issue_number: number });
    const asked = {
      about: () => issue('get'),
      comments: () => issue('get_comments'),
      reviews: () => request('get_review_comments'),
      checks: () => request('get_check_runs'),
      log: () =>
        this.use('get_job_logs', { ...at, job_id: number, return_content: true, tail_lines: 200 }),
    };
    const result = await asked[part]();
    const whole = typeof result === 'string' ? result : JSON.stringify(result);
    if (whole.length <= longest) return result;
    // The end of a log says what went wrong.
    return part === 'log'
      ? { note: 'This is only the end of it.', text: whole.slice(-longest) }
      : { note: 'This is only the start of it.', text: whole.slice(0, longest) };
  }

  private async needPlace(): Promise<Place> {
    const place = await this.place();
    if (!place) throw new Problem('This project is not on GitHub.');
    return place;
  }

  private async mainOf({ remote, own, into }: Place): Promise<string> {
    const at = own === into ? remote : 'upstream';
    const main = await this.line('symbolic-ref', '--quiet', '--short', `refs/remotes/${at}/HEAD`);
    if (main) return main.slice(at.length + 1);
    for (const name of ['main', 'master', 'trunk']) {
      if (await this.line('rev-parse', '--verify', '--quiet', `refs/remotes/${at}/${name}`))
        return name;
    }
    throw new Problem('Give "base", because it is not known which branch is the main one.');
  }
}

/** The answer can be a list, or have it inside. */
function listIn(found: Json): { number: number; url: string; base: string | undefined }[] {
  const list = Array.isArray(found)
    ? found
    : (Object.values((found ?? {}) as object).find(Array.isArray) as Json[] | undefined);
  return ((list ?? []) as { number?: number; html_url?: string; base?: { ref?: string } }[])
    .filter(({ number }) => number !== undefined)
    .map(({ number, html_url = '', base }) => ({
      number: number!,
      url: html_url,
      base: typeof base === 'string' ? base : base?.ref,
    }));
}

export interface GitHubToolOptions {
  runtime: () => NetroRuntime;
  commits: () => Commits;
  hub: GitHub;
}

/** Puts the tools for GitHub beside the others, in a project that is there. */
export function withGitHub(gateways: Gateways, options: GitHubToolOptions): Gateways {
  const { runtime, commits, hub } = options;
  return {
    ...gateways,
    toolsFor: async (scope) => {
      const others = await gateways.toolsFor(scope);
      if (!(await hub.place())) return others;
      return [openTool, ...((await hub.hasToken()) ? [readTool] : []), ...others];
    },
    call: async (scope, call) => {
      if (call.tool !== openTool.name && call.tool !== readTool.name)
        return gateways.call(scope, call);
      const given = (call.input ?? {}) as Record<string, unknown>;
      const act = (action: Action, run: () => Promise<Json>) =>
        runtime().gate.act(codeId, scope, call.id, action, () => asFailure(run));

      if (call.tool === readTool.name) {
        const number = Number(given['number']);
        const part = (given['part'] ?? 'about') as Part;
        if (!Number.isSafeInteger(number) || number < 1)
          throw new PluginFailure('invalid', 'Give "number".');
        if (!Object.hasOwn(parts, part))
          throw new PluginFailure('invalid', `"part" is one of ${Object.keys(parts).join(', ')}.`);
        const action: Action = {
          name: `${codeId}.${readTool.name}`,
          effect: 'read',
          summary: part === 'log' ? `Read the log of a check` : `Read #${number} on GitHub`,
          details: { number, part },
          targets: {},
        };
        return act(action, () => hub.read(number, part));
      }

      const { chatId } = await runtime().projects.around(scope);
      if (chatId === undefined) throw new PluginFailure('invalid', 'This needs a chat.');
      const string = (name: string) =>
        typeof given[name] === 'string' ? given[name].trim() : undefined;
      const [title, body] = [string('title'), string('body') ?? ''];
      if (!title) throw new PluginFailure('invalid', 'Give "title".');
      const draft = given['draft'] === true;
      const plan = await asFailure(() =>
        hub.plan(commits(), chatId, { base: string('base') || undefined }),
      );
      const { place, branch, base, head, number, url } = plan;
      const details = {
        repository: nameOf(place.into),
        ...(place.into !== place.own && { from: nameOf(place.own) }),
        ...{ branch, base, head, commits: plan.commits, left: plan.left },
        ...(number === undefined ? { title, body, draft } : { number }),
        ...(await runsWith(hub.root, 'push')),
      };
      const summary =
        number === undefined
          ? `Open a pull request "${title.slice(0, 100)}"`
          : `Push to #${number}`;
      const action: Action = {
        name: pullRequestAction,
        effect: 'post',
        summary,
        details,
        // For exactly these commits, so no rule can allow it in general.
        targets: { command: [`git push ${head}`] },
      };
      return act(action, async () => {
        await hub.push(place, branch, head);
        if (number !== undefined) return { pushed: branch, pullRequest: url || `#${number}` };
        const made = await hub
          .create(place, { branch, base, title, body, draft })
          .catch((error) => {
            if (!(error instanceof Problem)) throw error;
            throw new Problem(
              `"${branch}" was pushed, but no pull request was opened. ${error.message}`,
            );
          });
        return { pushed: branch, pullRequest: made.url };
      });
    },
  };
}
