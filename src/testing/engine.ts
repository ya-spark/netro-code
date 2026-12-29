import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Id, JobEvent, JobStatus } from '@netro-runtime/contracts';
import { Engine } from '../code/engine.js';
import { type Project, projectAt, trust } from '../code/project.js';
import { fakeOllama, type FakeReply, type FakeRequest } from './fake-ollama.js';

type Reply = (request: FakeRequest) => FakeReply | Promise<FakeReply>;

/** Projects of their own for one test, with an AI that does what the test says. */
export async function workshop() {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'netro-code-')));
  let reply: Reply = () => ({ text: 'Done.' });
  const ai = await fakeOllama((request) => reply(request));
  const open = new Set<Engine>();

  async function start(
    project: Project,
    options?: Parameters<typeof Engine.open>[1],
  ): Promise<Engine> {
    const engine = await Engine.open(project, options);
    open.add(engine);
    await engine.set('ollama', { address: ai.address });
    await engine.useModel({ pluginId: 'ollama', model: 'fake' });
    return engine;
  }
  return {
    root,
    ai,
    start,
    async stop(engine: Engine) {
      open.delete(engine);
      await engine.close();
    },
    /** What the AI says from now on. */
    says: (next: Reply) => void (reply = next),
    /** The AI uses these tools, one after another, and then answers. */
    does(...calls: [name: string, input: object][]) {
      let next = 0;
      reply = () => {
        const call = calls[next++];
        return call ? { use: [{ name: call[0], input: call[1] }] } : { text: 'Done.' };
      };
    },
    async project(name: string, files: Record<string, string> = {}): Promise<Project> {
      await mkdir(join(root, name), { recursive: true });
      for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(root, name, path)), { recursive: true });
        await writeFile(join(root, name, path), text);
      }
      const project = await projectAt(join(root, name), join(root, 'home'));
      await trust(project);
      return project;
    },
    async end() {
      for (const engine of open) await engine.close();
      await ai.close();
      await rm(root, { recursive: true, maxRetries: 10 });
    },
  };
}
export type Workshop = Awaited<ReturnType<typeof workshop>>;

/** Waits until a task ends or needs the person. */
export async function rest(
  engine: Engine,
  jobId: Id,
): Promise<{ status: JobStatus; events: JobEvent[] }> {
  const events: JobEvent[] = [];
  for (;;) {
    for await (const event of await engine.watch(jobId)) events.push(event);
    const status = await engine.runtime.jobs.status(engine.scope, jobId);
    if (status !== 'running' && status !== 'queued') return { status, events };
    await new Promise((done) => setTimeout(done, 20));
  }
}

export async function say(engine: Engine, text: string, chatId?: Id) {
  const job = await engine.send(text, chatId);
  return { job, ...(await rest(engine, job.id)) };
}

export const read = (project: Project, path: string) => readFile(join(project.root, path), 'utf8');
