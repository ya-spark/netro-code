import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lstat, mkdir, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, isAbsolute, join, resolve } from 'node:path';
import type { CommandSandbox } from '@netro-runtime/core';
import { rgPath } from '@vscode/ripgrep';
import { guarded } from './git.js';
import { Problem } from './problem.js';
import { inside, type Project } from './project.js';
import { ripgrep } from './search.js';

/** Where libraries come from. Nothing of the project can be kept there by whoever reads them. */
export const usualSites = [
  ...['registry.npmjs.org', 'registry.yarnpkg.com', 'pypi.org', 'files.pythonhosted.org'],
  ...['index.crates.io', 'static.crates.io', 'proxy.golang.org', 'sum.golang.org'],
  ...['rubygems.org', 'index.rubygems.org', 'repo.maven.apache.org', 'repo1.maven.org'],
  ...['plugins.gradle.org', 'services.gradle.org', 'api.nuget.org', 'repo.packagist.org'],
];

/** Keys, passwords and what was typed before, in the home folder. No command of a project needs it. */
const closed = [
  // For other computers, and for signing.
  ...['.ssh', '.gnupg', '.netrc', '_netrc', '.pgpass', '.my.cnf', '.mylogin.cnf', '.age'],
  ...['.password-store', '.vault-token', '.config/sops', '.local/share/keyrings', '.electrum'],
  ...['.local/share/kwalletd', '.config/solana', '.ethereum', '.bitcoin', '.putty'],
  // Git, and where code is.
  ...['.git-credentials', '.config/git/credentials', '.config/gh', '.config/hub'],
  ...['.config/glab-cli', '.config/tea', '.subversion/auth'],
  // Where libraries come from. The public ones need no password.
  ...['.npmrc', '.config/npm', '.yarnrc', '.yarnrc.yml', '.config/pnpm', '.bunfig.toml'],
  ...['.pypirc', '.pip', '.config/pip', '.config/pypoetry', '.local/share/uv/credentials'],
  ...['.config/uv', '.condarc', '.cargo/credentials', '.cargo/credentials.toml'],
  ...['.gem/credentials', '.local/share/gem/credentials', '.bundle/config'],
  ...['.m2/settings.xml', '.m2/settings-security.xml', '.gradle/gradle.properties'],
  ...['.nuget/NuGet', '.config/NuGet', '.composer/auth.json', '.config/composer/auth.json'],
  // Clouds and containers.
  ...['.aws', '.azure', '.kube', '.oci', '.aliyun', '.bluemix', '.config/gcloud', '.boto'],
  ...['.docker/config.json', '.config/containers', '.config/helm', '.config/doctl', '.fly'],
  ...['.terraform.d', '.terraformrc', '.pulumi/credentials.json', '.s3cfg', '.config/rclone'],
  ...['.vercel', '.local/share/com.vercel.cli', '.config/netlify', '.config/configstore'],
  ...['.config/stripe', '.config/.wrangler', '.wrangler', '.databrickscfg', '.snowsql'],
  ...['.config/heroku', '.config/op', '.config/firebase', '.sentryclirc'],
  // AI.
  ...['.claude/.credentials.json', '.claude.json', '.codex/auth.json', '.gemini', '.kaggle'],
  ...['.config/github-copilot', '.huggingface', '.cache/huggingface/token', '.netrobot'],
  ...['.local/share/opencode/auth.json'],
  // Browsers, mail and password managers.
  ...['.mozilla', '.config/mozilla', '.config/google-chrome', '.config/chromium'],
  ...['.config/BraveSoftware', '.config/microsoft-edge', '.thunderbird', '.var/app', 'snap'],
  ...['.config/1Password', '.config/Bitwarden', '.config/Bitwarden CLI', '.config/Slack'],
  ...['Library/Keychains', 'Library/Application Support', 'Library/Cookies', 'Library/Mail'],
  ...['Library/Preferences/pnpm', 'Library/Preferences/netlify', 'Library/Containers'],
  ...['Library/Safari', 'Library/Messages', 'Library/Group Containers'],
  // Passwords are often typed into a command.
  ...['.bash_history', '.zsh_history', '.zsh_sessions', '.local/share/fish/fish_history'],
  ...['.python_history', '.node_repl_history', '.psql_history', '.mysql_history'],
  ...['.sqlite_history', '.rediscli_history', '.lesshst', '.viminfo'],
];

/** Where the person can have put these instead. */
const moved = [
  ...['NPM_CONFIG_USERCONFIG', 'npm_config_userconfig', 'PIP_CONFIG_FILE', 'GH_CONFIG_DIR'],
  ...['DOCKER_CONFIG', 'KUBECONFIG', 'GNUPGHOME', 'CLOUDSDK_CONFIG', 'AZURE_CONFIG_DIR', 'NETRC'],
  ...['AWS_SHARED_CREDENTIALS_FILE', 'AWS_CONFIG_FILE', 'GOOGLE_APPLICATION_CREDENTIALS'],
  ...['PGPASSFILE', 'VAULT_TOKEN_PATH', 'HISTFILE', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME'],
];

/** Every place with keys that a command may not read. */
export function keyPlaces(env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] {
  const base = (name: string, usual: string) => {
    const given = env[name];
    return given && isAbsolute(given) && given !== join(home, usual) ? given : undefined;
  };
  const bases = {
    '.config/': base('XDG_CONFIG_HOME', '.config'),
    '.local/share/': base('XDG_DATA_HOME', '.local/share'),
    '.cache/': base('XDG_CACHE_HOME', '.cache'),
  };
  const places = closed.map((path) => join(home, path));
  for (const [start, folder] of Object.entries(bases)) {
    if (folder === undefined) continue;
    for (const path of closed)
      if (path.startsWith(start)) places.push(join(folder, path.slice(start.length)));
  }
  // One can name more than one file.
  for (const name of moved) {
    const given = (env[name] ?? '').split(delimiter);
    // Never all of the home folder or of the computer.
    places.push(...given.filter((path) => isAbsolute(path) && !inside(resolve(path), home)));
  }
  return places;
}

type Manager = (typeof import('@anthropic-ai/sandbox-runtime'))['SandboxManager'];

/** One for the whole program. The settings of a project are given with each command. */
let shared: Promise<Manager | string> | undefined;

async function start(): Promise<Manager | string> {
  if (process.platform === 'win32') return 'There is no sandbox on Windows yet.';
  try {
    const { SandboxManager: manager } = await import('@anthropic-ai/sandbox-runtime');
    if (!manager.isSupportedPlatform()) return 'The sandbox does not work on this system.';
    const { errors } = await manager.checkDependenciesAsync({ command: rgPath });
    if (errors.length > 0) {
      return process.platform === 'linux'
        ? 'The sandbox needs two programs. On Ubuntu and Debian: sudo apt-get install bubblewrap socat'
        : `The sandbox does not work: ${errors.join(', ')}`;
    }
    await manager.initialize({
      network: { allowedDomains: usualSites, deniedDomains: [] },
      filesystem: { denyRead: [], allowWrite: [], denyWrite: [] },
      ripgrep: { command: rgPath },
    });
    // Some systems have it all, and still do not let it run.
    const problem = await trial(await manager.wrapWithSandbox('echo it-works', 'sh'));
    manager.cleanupAfterCommand();
    if (problem === undefined) return manager;
    await manager.reset();
    const help = /uid map|userns|Operation not permitted|Permission denied/i.test(problem)
      ? await helpFor()
      : '';
    return `The sandbox does not start: ${problem.trim().split('\n')[0]}.${help}`;
  } catch (error) {
    return `The sandbox does not start: ${(error as Error).message}`;
  }
}

/** Ubuntu keeps programs from making a sandbox, and newer ones have a rule for this one too. */
async function helpFor(): Promise<string> {
  const rule = '/etc/apparmor.d/bwrap-userns-restrict';
  const lines = ['sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0'];
  if (await stat(rule).catch(() => undefined)) lines.push(`sudo apparmor_parser -R ${rule}`);
  return ` This system does not let programs make one. On Ubuntu this allows it until the next restart, for every program:\n${lines.map((line) => `  ${line}`).join('\n')}`;
}

const trial = (command: string) =>
  new Promise<string | undefined>((done) => {
    const child = spawn(command, {
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 10_000,
    });
    let out = '';
    for (const stream of [child.stdout, child.stderr])
      stream.setEncoding('utf8').on('data', (text: string) => (out += text));
    child.once('error', (error) => done(error.message));
    child.once('close', () => done(out.includes('it-works') ? undefined : out || 'no reason'));
  });

/** Ends what the sandbox runs beside the commands. */
export async function closeSandbox(): Promise<void> {
  const manager = await shared;
  shared = undefined;
  if (manager && typeof manager !== 'string') await manager.reset();
}

/** Whether a site can be allowed: "example.com", "*.example.com", with a port or without. */
export function siteOf(given: string): string {
  const site = given
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  if (!/^(\*\.)?([a-z0-9-]+\.)+[a-z][a-z0-9-]*(:\d{1,5})?$/.test(site)) {
    throw new Problem(`"${given}" is not a site. Write it such as example.com or *.example.com.`);
  }
  return site;
}

/** Runs commands so that they change files only in the project, and reach only some sites. */
export class Sandbox implements CommandSandbox {
  constructor(
    private readonly project: Project,
    /** Sites that the person allowed for this project. */
    private readonly sites: () => Promise<string[]>,
  ) {}

  private async manager(): Promise<Manager | string> {
    shared ??= start();
    return shared;
  }

  /** Why there is none, for the person. Nothing if it works. */
  async problem(): Promise<string | undefined> {
    const manager = await this.manager();
    return typeof manager === 'string' ? manager : undefined;
  }

  async about(): Promise<string | undefined> {
    if ((await this.problem()) !== undefined) return undefined;
    const sites = await this.sites();
    return `There a command can change files only in the project and in $TMPDIR, can read the git repo but not change it, such as with "git add", cannot reach servers that run outside of it, and gets to only the usual places for libraries${sites.length > 0 ? ` and ${sites.join(', ')}` : ''}.`;
  }

  /** For what programs keep between commands, such as libraries they downloaded. */
  private async place(): Promise<string> {
    const place = join(tmpdir(), `netro-${basename(this.project.data)}`);
    await mkdir(place, { recursive: true, mode: 0o700 });
    return place;
  }

  /** Git and editors run what is in there later, outside of the sandbox. */
  private async closedToWrites(): Promise<string[]> {
    const { root } = this.project;
    const editors: string[] = [];
    for (const name of ['.vscode', '.idea']) {
      if (await lstat(join(root, name)).catch(() => undefined)) editors.push(join(root, name));
    }
    this.repos ??= reposIn(root);
    return [...(await guarded(root)), ...(await this.repos), ...editors];
  }
  private repos: Promise<string[]> | undefined;

  async wrap({ command }: { command: string }) {
    const manager = await this.manager();
    if (typeof manager === 'string') throw new Problem(manager);
    const place = await this.place();
    const { root, data } = this.project;
    // Nobody may guess it, as it decides which sites the command gets to.
    const commandId = randomBytes(24).toString('base64url');
    const env: Record<string, string> = {
      TMPDIR: place,
      XDG_CACHE_HOME: join(place, 'cache'),
      npm_config_cache: join(place, 'npm'),
      GOCACHE: join(place, 'go-build'),
      GOMODCACHE: join(place, 'go-mod'),
      CARGO_HOME: join(place, 'cargo'),
    };
    const words = Object.entries(env).map(([name, value]) => `${name}=${quoted(value)}`);
    const wrapped = await manager.wrapWithSandbox(
      `export ${words.join(' ')}\n${command}`,
      'sh',
      {
        filesystem: {
          allowWrite: [root, place],
          denyWrite: await this.closedToWrites(),
          // The keys and chats of Netro Code itself are not for a command either.
          denyRead: [...keyPlaces(), join(data, '..', '..')],
          // Such as a project in one of those folders.
          allowRead: [root],
        },
      },
      undefined,
      { commandId, commandText: command },
    );
    manager.registerCommandNetworkLists(commandId, { allowedDomains: await this.sites() });
    return {
      command: wrapped,
      end: async (output: string) => {
        manager.unregisterCommandNetworkLists(commandId);
        // What it put in the way of files that nobody may make.
        manager.cleanupAfterCommand();
        const marked = manager.annotateStderrWithSandboxFailures(commandId, '');
        return keptFrom(marked, output);
      },
    };
  }
}

/**
 * The git folders of the submodules and other repos in a project, as they are at the start. Those
 * that a command makes later are left to it.
 */
async function reposIn(root: string): Promise<string[]> {
  const found = new Set<string>();
  // In a submodule, ".git" is a file that says where the rest is.
  const only = ['--no-ignore', '--glob', '**/.git', '--glob', '**/.git/HEAD'];
  await ripgrep(root, ['--files', ...only, '--glob', '!**/node_modules/**'], (line) => {
    const path = line.replace(/\r$/, '').replace(/([\\/]\.git)[\\/]HEAD$/, '$1');
    const full = resolve(root, path);
    if (full !== join(root, '.git')) found.add(full);
  });
  return [...found];
}

const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** What the sandbox did not let a command do, for the agent to act on. */
export function keptFrom(marked: string, output: string): string | undefined {
  const lines = marked
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('deny '));
  const sites = new Set(
    lines.flatMap((line) => /network-outbound (\S+?)(?::443|:80)?(?=\s|$)/.exec(line)?.[1] ?? []),
  );
  const parts: string[] = [];
  if (sites.size > 0) {
    parts.push(
      `The sandbox did not let it reach ${[...sites].join(', ')}. The user can allow a site for this project with /sites add <site>.`,
    );
  }
  const files = lines.filter((line) => line.includes('file-'));
  if (files.length > 0 || /Read-only file system|Operation not permitted/i.test(output)) {
    parts.push(
      'The sandbox lets it change files only in the project and in $TMPDIR, and there not the folder ".git" or the checks that git runs.',
    );
  }
  if (parts.length === 0) return undefined;
  return `${parts.join(' ')} If it cannot work inside, say why, and run it with "outside".`;
}
