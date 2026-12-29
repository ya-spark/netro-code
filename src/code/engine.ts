import type { Agent, Id, Job, JobEvent, Json, Scope } from '@netro-runtime/contracts';
import { NetroRuntime, type Product, productFolder } from '@netro-runtime/core';
import type { ModelChoice } from './models.js';
import { plugins } from './plugins.js';

// Its warnings are for programmers, and would appear in the middle of an answer.
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const instructions = [
  "You work in the user's code with them. You find your way around the project, make the change they ask for, check it, and tell them what you did.",
  '- Look at the code before you say anything about it or change it. Never guess what a file says.',
  '- Follow the way the project is written already: its names, its style and the libraries it uses.',
  '- Make the smallest change that does all of what was asked. Leave everything else as it is.',
  '- Answer in plain, short language. Name the files, with the line where it helps, such as src/date.ts:12.',
].join('\n');

export interface EngineOptions {
  /** Where its data is kept. */
  folder: string;
  product?: Product;
}

/** The runtime with the one agent of Netro Code. It knows nothing about the screen. */
export class Engine {
  private constructor(
    readonly runtime: NetroRuntime,
    readonly agentId: Id,
    readonly scope: Scope,
  ) {}

  static async open({ folder, product }: EngineOptions): Promise<Engine> {
    const runtime = await NetroRuntime.open({
      folder: productFolder('netro-code', folder),
      packages: await plugins(),
      ...(product && { product }),
    });
    try {
      await runtime.start();
      const scope = runtime.ownerScope();
      // One more question to the model after each message would cost more than it helps here.
      await runtime.learner.setLearning(scope, false);
      return new Engine(runtime, await agentIn(runtime, scope), scope);
    } catch (error) {
      await runtime.stop().catch(() => undefined);
      await runtime.close();
      throw error;
    }
  }

  async close(): Promise<void> {
    await this.runtime.stop();
    await this.runtime.close();
  }

  async useModel(model: ModelChoice): Promise<void> {
    await (await this.runtime.plugins.use('agents')).update(this.scope, this.agentId, { model });
  }

  async model(): Promise<ModelChoice | undefined> {
    const agents = await this.runtime.plugins.use('agents');
    return (await agents.get(this.scope, this.agentId))?.model;
  }

  /** Changes some settings of a plugin, such as a key, and keeps the others. */
  async set(pluginId: string, changed: { [name: string]: Json }): Promise<void> {
    const forms = await this.runtime.pluginForms(this.scope);
    const values = forms.find(({ id }) => id === pluginId)?.settings?.values ?? {};
    await this.runtime.saveSettings(this.scope, pluginId, { ...values, ...changed });
  }

  send(text: string, chatId?: Id): Promise<Job> {
    const { agentId } = this;
    return this.runtime.jobs.send(this.scope, { agentId, text, ...(chatId && { chatId }) });
  }

  watch(jobId: Id): Promise<AsyncIterable<JobEvent>> {
    return this.runtime.jobs.watch(this.scope, jobId);
  }
}

async function agentIn(runtime: NetroRuntime, scope: Scope): Promise<Id> {
  const agents = await runtime.plugins.use('agents');
  const [found] = await agents.list(scope);
  const now: Omit<Agent, 'id' | 'model'> = {
    name: 'Netro Code',
    role: 'Coding assistant',
    instructions,
    gatewayIds: [],
    skillIds: [],
    memoryIds: [],
  };
  if (!found) return (await agents.create(scope, now)).id;
  // A new version may say it better.
  await agents.update(scope, found.id, now);
  return found.id;
}
