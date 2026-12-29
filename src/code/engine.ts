import type {
  Agent,
  Chat,
  Id,
  Job,
  JobEvent,
  Json,
  MemoryItem,
  Scope,
} from '@netro-runtime/contracts';
import { NetroRuntime, type Product, productFolder } from '@netro-runtime/core';
import { around } from './around.js';
import { lock } from './lock.js';
import type { ModelChoice } from './models.js';
import { plugins } from './plugins.js';
import type { Project } from './project.js';
import { aboutProject, FolderRules } from './rules.js';
import { codeId, searchWords, withSearch } from './search.js';

// Its warnings are for programmers, and would appear in the middle of an answer.
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const instructions = [
  "You work in the user's code with them. You find your way around the project, make the change they ask for, check it, and tell them what you did.",
  '- Look at the code before you say anything about it or change it. Never guess what a file says.',
  '- Follow the way the project is written already: its names, its style and the libraries it uses.',
  '- Make the smallest change that does all of what was asked. Leave everything else as it is.',
  '- Answer in plain, short language. Name the files, with the line where it helps, such as src/date.ts:12.',
].join('\n');

/**
 * The runtime with the one agent of Netro Code, in one project. Each project has data of its own,
 * so nothing gets from one to another, and two can be open at the same time. It knows nothing about
 * the screen.
 */
export class Engine {
  private constructor(
    readonly project: Project,
    readonly runtime: NetroRuntime,
    readonly agentId: Id,
    /** Of the person. */
    readonly scope: Scope,
    /** What the runtime calls the project. Its chats and memory belong to it. */
    private readonly projectId: Id,
    private readonly unlock: () => void,
  ) {}

  /** Only for a project that the person trusts. */
  static async open(project: Project): Promise<Engine> {
    const unlock = lock(project.data);
    let runtime: NetroRuntime | undefined;
    try {
      const rules = new FolderRules(project);
      const product: Product = {
        profile: () => aboutProject(project),
        beside: (gateways) => withSearch(gateways, project, () => runtime!.gate),
        toolWords: (id, tool) => (id === codeId ? searchWords[tool] : undefined),
        around: (gateways) => around(gateways, { project, rules }),
      };
      runtime = await NetroRuntime.open({
        folder: productFolder('netro-code', project.data),
        packages: await plugins(),
        product,
      });
      const scope = runtime.ownerScope();
      const [known] = await runtime.projects.list(scope);
      const projectId = known?.id ?? (await runtime.projects.add(scope, project.name));
      await runtime.start();
      // One more question to the model after each message would cost more than it helps here.
      await runtime.learner.setLearning(scope, false);
      const agentId = await agentIn(runtime, scope);
      await giveFolder(runtime, scope, agentId, project.root);
      return new Engine(project, runtime, agentId, scope, projectId, unlock);
    } catch (error) {
      await runtime?.stop().catch(() => undefined);
      await runtime?.close();
      unlock();
      throw error;
    }
  }

  async close(): Promise<void> {
    await this.runtime.stop();
    await this.runtime.close();
    this.unlock();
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

  /** Without a chat, it starts a new one. */
  send(text: string, chatId?: Id): Promise<Job> {
    const { agentId, projectId } = this;
    return this.runtime.jobs.send(this.scope, {
      agentId,
      text,
      ...(chatId === undefined ? { projectId } : { chatId }),
    });
  }

  /** The one used last comes first. */
  chats(): Promise<Chat[]> {
    return this.runtime.projects.chats(this.scope, this.projectId);
  }

  /** What it remembers about this project. */
  async memories(): Promise<MemoryItem[]> {
    const memory = await this.runtime.plugins.use('memory');
    const found: MemoryItem[] = [];
    let after: string | undefined;
    do {
      const page = await memory.list(this.scope, after === undefined ? {} : { after });
      found.push(...page.items);
      after = page.next;
    } while (after !== undefined);
    return found;
  }

  async forget(memoryId: Id): Promise<void> {
    await (await this.runtime.plugins.use('memory')).delete(this.scope, memoryId);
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

async function giveFolder(runtime: NetroRuntime, scope: Scope, agentId: Id, path: string) {
  const [given] = await runtime.folders.list(scope, agentId);
  if (given) return;
  await runtime.folders.save(scope, {
    agentId,
    path,
    access: 'ask',
    commands: true,
    trusted: true,
  });
}
