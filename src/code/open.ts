import { Engine } from './engine.js';
import { modelChoice, providers, suggested } from './models.js';
import { Problem } from './problem.js';
import type { Project } from './project.js';

/** Until there is a first setup, the key and the model come from the environment. */
export async function openWith(
  project: Project,
  given = process.env['NETRO_CODE_MODEL'],
  help = '',
): Promise<Engine> {
  const chosen = given ? modelChoice(given) : undefined;
  const engine = await Engine.open(project);
  try {
    let first: string | undefined;
    for (const { id, variable } of providers) {
      const key = variable && process.env[variable];
      if (!key) continue;
      await engine.set(id, { apiKey: key });
      first ??= id;
    }
    const address = process.env['OLLAMA_HOST'];
    if (address) {
      const whole = address.includes('://') ? address : `http://${address}`;
      await engine.set('ollama', { address: whole });
    }
    const model = chosen ?? (first && (await suggested(engine.runtime, first)));
    if (!model) throw new Problem(`Netro Code needs an AI model.\n\n${help}`.trim());
    await engine.useModel(model);
    return engine;
  } catch (error) {
    await engine.close();
    throw error;
  }
}
