import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ModelInfo } from '@netro-runtime/contracts';
import type { Engine } from './engine.js';
import {
  type ModelChoice,
  modelChoice,
  modelName,
  modelsOf,
  providers,
  suggested,
} from './models.js';
import { Problem } from './problem.js';
import type { Project } from './project.js';

/** An MCP server that the person added, with the tools it had then. */
export type Server = { name: string; tools: string[] } & (
  { url: string } | { command: string; args: string[] }
);

/** What the person chose once, for all of their projects. Keys are encrypted. */
interface Saved {
  model?: string;
  /** Where Ollama is, if not in the usual place. */
  ollama?: string;
  /** Where AWS Bedrock is used, if a key for it is saved. */
  region?: string;
  /** AWS Bedrock uses the AWS keys in the environment variables. They are never saved. */
  awsEnvironment?: boolean;
  keys: Record<string, string>;
  servers?: Server[];
}

/** The folder that all projects are in, with what is for all of them. */
export const homeOf = ({ data }: Pick<Project, 'data'>) => dirname(dirname(data));

/** Keys and the usual AI model, for every project. A key never gets into a project's folder. */
export class Setup {
  private constructor(
    private readonly home: string,
    private saved: Saved,
    private readonly key: Buffer | undefined,
  ) {}

  static async read(home: string): Promise<Setup> {
    const text = await readFile(join(home, 'setup.json'), 'utf8').catch(missing);
    const key = await readFile(join(home, 'key'), 'utf8').catch(missing);
    let saved: Saved = { keys: {} };
    try {
      if (text !== undefined) saved = { ...saved, ...(JSON.parse(text) as Partial<Saved>) };
    } catch {
      // Damaged. The person is asked again.
    }
    return new Setup(
      home,
      saved,
      key === undefined ? undefined : Buffer.from(key.trim(), 'base64'),
    );
  }

  get model(): ModelChoice | undefined {
    try {
      return this.saved.model === undefined ? undefined : modelChoice(this.saved.model);
    } catch {
      return undefined;
    }
  }

  get ollama(): string | undefined {
    return this.saved.ollama;
  }

  get region(): string | undefined {
    return this.saved.region;
  }

  get usesAwsEnvironment(): boolean {
    return this.saved.awsEnvironment === true;
  }

  get servers(): Server[] {
    return this.saved.servers ?? [];
  }

  /** Nothing if there is none, or it cannot be opened any more. */
  keyOf(id: string): string | undefined {
    const value = this.saved.keys[id];
    if (value === undefined || this.key?.length !== 32) return undefined;
    try {
      const bytes = Buffer.from(value, 'base64');
      const [nonce, tag, text] = [
        bytes.subarray(0, 12),
        bytes.subarray(12, 28),
        bytes.subarray(28),
      ];
      const open = createDecipheriv('aes-256-gcm', this.key, nonce, { authTagLength: 16 });
      open.setAAD(Buffer.from(id)).setAuthTag(tag);
      return Buffer.concat([open.update(text), open.final()]).toString('utf8');
    } catch {
      return undefined;
    }
  }

  async save(change: {
    model?: ModelChoice;
    ollama?: string;
    region?: string;
    awsEnvironment?: boolean;
    keys?: Record<string, string>;
    /** Keys to forget. */
    forget?: string[];
    servers?: Server[];
  }): Promise<Setup> {
    await mkdir(this.home, { recursive: true, mode: 0o700 });
    let { key } = this;
    if (key?.length !== 32) {
      key = randomBytes(32);
      await write(join(this.home, 'key'), `${key.toString('base64')}\n`);
    }
    const keys = { ...this.saved.keys };
    for (const [id, value] of Object.entries(change.keys ?? {})) {
      const nonce = randomBytes(12);
      const lock = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(id));
      const text = Buffer.concat([lock.update(value, 'utf8'), lock.final()]);
      keys[id] = Buffer.concat([nonce, lock.getAuthTag(), text]).toString('base64');
    }
    for (const id of change.forget ?? []) delete keys[id];
    const saved: Saved = {
      ...this.saved,
      ...(change.model && { model: modelName(change.model) }),
      ...(change.ollama !== undefined && { ollama: change.ollama }),
      ...(change.region !== undefined && { region: change.region }),
      ...(change.awsEnvironment !== undefined && { awsEnvironment: change.awsEnvironment }),
      ...(change.servers && { servers: change.servers }),
      keys,
    };
    await write(join(this.home, 'setup.json'), `${JSON.stringify(saved, null, 2)}\n`);
    return new Setup(this.home, saved, key);
  }
}

function missing(error: NodeJS.ErrnoException): undefined {
  if (error.code !== 'ENOENT') throw error;
}

/** All of it or nothing, for only this account on the computer to read. */
async function write(path: string, text: string): Promise<void> {
  const unfinished = `${path}.${randomUUID()}`;
  try {
    await writeFile(unfinished, text, { mode: 0o600, flag: 'wx' });
    await rename(unfinished, path);
  } finally {
    await rm(unfinished, { force: true });
  }
}

/** Tries keys, and keeps those that work with a model to start with. Throws if none does. */
export async function useKeys(
  engine: Engine,
  keys: Record<string, string>,
  region?: string,
): Promise<ModelChoice> {
  const working: Record<string, string> = {};
  let model: ModelChoice | undefined;
  let problem: unknown;
  for (const { id } of providers) {
    const key = keys[id]?.trim();
    if (!key) continue;
    try {
      const aws = id === 'bedrock' && { fromEnvironment: false, ...(region && { region }) };
      await engine.set(id, { apiKey: key, ...aws });
      const found = await suggested(engine.runtime, id);
      model ??= found;
      working[id] = key;
    } catch (error) {
      if (!(error instanceof Problem)) throw error;
      problem ??= error;
    }
  }
  if (!model) throw problem ?? new Problem('There is no key.');
  await engine.useModel(model);
  await (
    await Setup.read(homeOf(engine.project))
  ).save({
    ...{ model, keys: working },
    ...(working['bedrock'] && { awsEnvironment: false, ...(region && { region }) }),
  });
  return model;
}

/** Uses the AWS keys of the environment, each time as they are then. Without a region, that too. */
export async function useAwsEnvironment(engine: Engine, region = ''): Promise<ModelChoice> {
  await engine.set('bedrock', { fromEnvironment: true, region });
  const model = await suggested(engine.runtime, 'bedrock');
  await engine.useModel(model);
  await (
    await Setup.read(homeOf(engine.project))
  ).save({ model, region, awsEnvironment: true, forget: ['bedrock'] });
  return model;
}

/** From now on, and for new projects too. */
export async function useLocal(engine: Engine, model: string): Promise<ModelChoice> {
  const choice = { pluginId: 'ollama', model };
  await engine.useModel(choice);
  await (await Setup.read(homeOf(engine.project))).save({ model: choice });
  return choice;
}

/** The models of Ollama that can do the work, with the one to start with first. */
export async function localModels(engine: Engine): Promise<ModelInfo[]> {
  const listed = (await modelsOf(engine.runtime, 'ollama')).filter(({ tools }) => tools);
  return listed.sort((a, b) => Number(b.suggested ?? false) - Number(a.suggested ?? false));
}

/** Every model that can be used now. A provider that does not answer has none. */
export async function usableModels(engine: Engine): Promise<ModelChoice[]> {
  const found = await Promise.all(
    providers.map(async ({ id }) => {
      const listed = await modelsOf(engine.runtime, id).catch(() => []);
      return listed
        .filter(({ tools }) => tools)
        .map((model) => ({ pluginId: id, model: model.id }));
    }),
  );
  return found.flat();
}
