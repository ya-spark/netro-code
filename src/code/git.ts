import { spawn } from 'node:child_process';

export interface GitResult {
  code: number;
  out: Buffer;
  error: string;
}

/** Runs the git that the user has. */
export function git(
  root: string,
  words: string[],
  {
    input,
    env,
    patience,
  }: { input?: Buffer; env?: Record<string, string>; patience?: number } = {},
): Promise<GitResult> {
  return new Promise((done, failed) => {
    // A repo can name a program there that git would start by itself.
    const child = spawn('git', ['-c', 'core.fsmonitor=false', ...words], {
      cwd: root,
      windowsHide: true,
      ...(patience !== undefined && { timeout: patience }),
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
    });
    const out: Buffer[] = [];
    let error = '';
    child.stdout.on('data', (part: Buffer) => out.push(part));
    child.stderr.setEncoding('utf8').on('data', (part: string) => (error += part));
    // It may end before it has read everything.
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
    child.once('error', failed);
    child.once('close', (code) => done({ code: code ?? 1, out: Buffer.concat(out), error }));
  });
}
