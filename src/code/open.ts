import { Engine } from './engine.js';
import { awsRegion, type ModelChoice, modelChoice, providers, suggested } from './models.js';
import type { Project } from './project.js';
import { homeOf, Setup } from './setup.js';

const wholeAddress = (address: string) => (address.includes('://') ? address : `http://${address}`);

export interface Opened {
  engine: Engine;
  /** There is no AI model to use yet. */
  needsSetup: boolean;
}

/**
 * Opens a project with the keys that the person saved, or that are in the environment. */
export async function openWith(project: Project, given?: string): Promise<Opened> {
  const wanted = given ?? process.env['NETRO_CODE_MODEL'];
  const chosen = wanted ? modelChoice(wanted) : undefined;
  const engine = await Engine.open(project);
  try {
    const setup = await Setup.read(homeOf(project));
    const withKey: string[] = [];
    for (const { id, variable } of providers) {
      if (id === 'bedrock' && setup.usesAwsEnvironment) {
        await engine.set(id, { fromEnvironment: true, region: setup.region ?? '' });
        withKey.push(id);
        continue;
      }
      const outside = variable && process.env[variable];
      const key = outside || setup.keyOf(id);
      if (!key) continue;
      // A key of AWS can be for one region only, so the two stay together.
      const region = outside ? awsRegion() : (setup.region ?? awsRegion());
      const aws = id === 'bedrock' && { fromEnvironment: false, ...(region && { region }) };
      await engine.set(id, { apiKey: key, ...aws });
      withKey.push(id);
    }
    const address = process.env['OLLAMA_HOST'] || setup.ollama;
    if (address) await engine.set('ollama', { address: wholeAddress(address) });

    const isUsable = (model?: ModelChoice) =>
      model !== undefined && (model.pluginId === 'ollama' || withKey.includes(model.pluginId));
    const model =
      chosen ??
      // What was chosen for this project before.
      [await engine.model(), setup.model].find(isUsable) ??
      (withKey[0] && (await suggested(engine.runtime, withKey[0])));
    if (model) await engine.useModel(model);
    return { engine, needsSetup: !model };
  } catch (error) {
    await engine.close();
    throw error;
  }
}
