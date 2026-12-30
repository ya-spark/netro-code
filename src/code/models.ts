import { isPluginError, type ModelInfo } from '@netro-runtime/contracts';
import type { NetroRuntime } from '@netro-runtime/core';
import { Problem } from './problem.js';

export interface ModelChoice {
  pluginId: string;
  model: string;
}

export interface Provider {
  id: string;
  name: string;
  /** Where the key is, on a computer that has it for other programs too. */
  variable?: string;
  /** Where a person makes a key. */
  page?: string;
}

/** Whose models can be used. Ollama's are on the user's own computer, so they need no key. */
export const providers: Provider[] = [
  {
    id: 'claude',
    name: 'Claude',
    variable: 'ANTHROPIC_API_KEY',
    page: 'platform.claude.com/settings/keys',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    variable: 'OPENAI_API_KEY',
    page: 'platform.openai.com/api-keys',
  },
  { id: 'gemini', name: 'Gemini', variable: 'GEMINI_API_KEY', page: 'aistudio.google.com/apikey' },
  {
    id: 'bedrock',
    name: 'AWS Bedrock',
    variable: 'AWS_BEARER_TOKEN_BEDROCK',
    page: 'console.aws.amazon.com/bedrock, under API keys',
  },
  { id: 'ollama', name: 'Ollama' },
];

/** The AWS region that is set for other programs too. */
export const awsRegion = () => process.env['AWS_REGION'] || process.env['AWS_DEFAULT_REGION'];

/** Reads "claude/claude-sonnet-5-6". A model's own name can have a "/" too. */
export function modelChoice(given: string): ModelChoice {
  const [pluginId = '', ...rest] = given.split('/');
  const model = rest.join('/');
  if (!providers.some(({ id }) => id === pluginId) || model === '') {
    throw new Problem(
      `"${given}" is not a model. Write whose it is and its name, such as claude/claude-sonnet-5-6 or ollama/qwen3.5:4b.`,
    );
  }
  return { pluginId, model };
}

export const modelName = ({ pluginId, model }: ModelChoice) => `${pluginId}/${model}`;

export async function modelsOf(runtime: NetroRuntime, pluginId: string): Promise<ModelInfo[]> {
  const models = await runtime.plugins.use('models', pluginId);
  return models.list(runtime.ownerScope());
}

/** The one to start with, from a provider that the user has a key for. */
export async function suggested(runtime: NetroRuntime, pluginId: string): Promise<ModelChoice> {
  let listed: ModelInfo[];
  try {
    listed = (await modelsOf(runtime, pluginId)).filter(({ tools }) => tools);
  } catch (error) {
    if (isPluginError(error)) throw new Problem(error.message);
    throw error;
  }
  const found = listed.find((model) => model.suggested) ?? listed[0];
  if (!found) throw new Problem('There is no model that can use tools. Choose another one.');
  return { pluginId, model: found.id };
}
