import { spawn } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import {
  client,
  type ClientConnection,
  type ContentBlock,
  methods,
  ndJsonStream,
  type RequestPermissionRequest,
  type SessionInfo,
  type SessionUpdate,
} from '@agentclientprotocol/sdk';
import { type Spent, usageMethod } from '../../../src/code/spent.js';

export interface ProgramOptions {
  /** Such as "netro". */
  command: string;
  args?: string[];
  env?: Record<string, string>;
  /** The folder of the project. */
  folder: string;
  onUpdate(sessionId: string, update: SessionUpdate): void;
  onQuestion(asked: RequestPermissionRequest): Promise<string | undefined>;
  onEnd(why: string): void;
}

/** The code of the protocol for "sign in first", which here is having no AI model. */
export const isSetupNeeded = (error: unknown) => (error as { code?: unknown }).code === -32_000;

/** Netro Code as another program, which this talks to. */
export class Program {
  private constructor(
    private readonly connection: ClientConnection,
    private readonly folder: string,
    private readonly end: () => void,
  ) {}

  static async start(options: ProgramOptions): Promise<Program> {
    const { command, args = [], env, folder, onUpdate, onQuestion, onEnd } = options;
    // On Windows, what npm installs is a script, and only the shell can start it.
    const inShell = process.platform === 'win32' && !/\.exe$/i.test(command);
    const words = [...args, 'code', '--acp'];
    const child = spawn(inShell ? `"${command}"` : command, words, {
      ...{ cwd: folder, shell: inShell, windowsHide: true },
      env: { ...process.env, ...env },
    });
    let said = '';
    child.stderr
      .setEncoding('utf8')
      .on('data', (text: string) => (said = (said + text).slice(-4000)));
    let problem: Error | undefined;
    const ended = new Promise<string>((done) => {
      child.once('error', (error) => {
        problem = error;
        done(
          (error as NodeJS.ErrnoException).code === 'ENOENT'
            ? `There is no program "${command}". Install Netro, or give its place in the setting "netro.command".`
            : error.message,
        );
      });
      child.once('close', () => done(said.trim() || 'Netro Code has ended.'));
    });
    child.stdin.on('error', () => undefined);

    const connection = client({ name: 'netro-vscode' })
      .onNotification(methods.client.session.update, ({ params }) =>
        onUpdate(params.sessionId, params.update),
      )
      .onRequest(methods.client.session.requestPermission, async ({ params }) => {
        const optionId = await onQuestion(params);
        return {
          outcome:
            optionId === undefined ? { outcome: 'cancelled' } : { outcome: 'selected', optionId },
        };
      })
      .connect(
        ndJsonStream(
          Writable.toWeb(child.stdin),
          Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
        ),
      );
    const program = new Program(connection, folder, () => {
      // It ends by itself, after it has written what it was doing.
      connection.close();
      child.stdin.end();
    });
    const hello = connection.agent.request(methods.agent.initialize, {
      protocolVersion: 1,
      clientInfo: { name: 'netro-vscode', version: '0.1.0' },
      clientCapabilities: {},
    });
    const first = await Promise.race([
      hello.then(
        () => undefined,
        () => ended,
      ),
      ended,
    ]);
    if (first !== undefined || problem) throw new Error(first ?? problem!.message);
    void ended.then(onEnd);
    return program;
  }

  begin() {
    const cwd = this.folder;
    return this.connection.agent.request(methods.agent.session.new, { cwd, mcpServers: [] });
  }

  load(sessionId: string) {
    return this.connection.agent.request(methods.agent.session.load, {
      ...{ sessionId, cwd: this.folder, mcpServers: [] },
    });
  }

  async earlier(): Promise<SessionInfo[]> {
    const { sessions } = await this.connection.agent.request(methods.agent.session.list, {
      cwd: this.folder,
    });
    return sessions;
  }

  /** Each request to an AI model in this project. */
  async spent(): Promise<Spent[]> {
    const { spent } = await this.connection.agent
      .request<{ spent: Spent[] }>(usageMethod, { cwd: this.folder })
      .catch((error: unknown) => {
        if ((error as { code?: unknown }).code !== -32_601) throw error;
        throw new Error('This needs a newer Netro. Update the program, and then reload VS Code.');
      });
    return spent;
  }

  send(sessionId: string, prompt: ContentBlock[]) {
    return this.connection.agent.request(methods.agent.session.prompt, { sessionId, prompt });
  }

  leave(sessionId: string) {
    return this.connection.agent.request(methods.agent.session.close, { sessionId });
  }

  cancel(sessionId: string): Promise<void> {
    return this.connection.agent.notify(methods.agent.session.cancel, { sessionId });
  }

  async choose(sessionId: string, configId: string, value: string) {
    const { configOptions } = await this.connection.agent.request(
      methods.agent.session.setConfigOption,
      { sessionId, configId, value },
    );
    return configOptions;
  }

  close(): void {
    this.end();
  }
}
