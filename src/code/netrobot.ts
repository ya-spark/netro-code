import { createDecipheriv } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { providers } from './models.js';

interface Row {
  workspaceId: string;
  pluginId: string;
  name: string;
  value: Uint8Array;
}

const folder = () => process.env['NETROBOT_DATA'] || join(homedir(), '.netrobot');

/** The saved keys, still encrypted. The data of NetroBot is only read, never changed. */
async function rows(at: string): Promise<Row[]> {
  const path = join(at, 'netrobot.db');
  if (!(await stat(path).catch(() => undefined))) return [];
  try {
    const database = new DatabaseSync(path, { readOnly: true });
    try {
      const all = database
        .prepare("select workspaceId, pluginId, name, value from secrets where name = 'apiKey'")
        .all() as unknown as Row[];
      return all.filter(({ pluginId }) =>
        providers.some(({ id, variable }) => id === pluginId && variable),
      );
    } finally {
      database.close();
    }
  } catch {
    // Another version of it, or it is busy. Then there is nothing to offer.
    return [];
  }
}

/** Whose keys NetroBot has on this computer. Opens none of them. */
export async function keysInNetroBot(at = folder()): Promise<string[]> {
  return [...new Set((await rows(at)).map(({ pluginId }) => pluginId))];
}

/** Where NetroBot uses AWS Bedrock, if that was set. */
export function regionInNetroBot(at = folder()): string | undefined {
  try {
    const database = new DatabaseSync(join(at, 'netrobot.db'), { readOnly: true });
    try {
      const found = database.prepare("select value from settings where pluginId = 'bedrock'").get();
      return (JSON.parse(String(found?.['value'])) as { region?: string }).region;
    } finally {
      database.close();
    }
  } catch {
    return undefined;
  }
}

/** The keys of NetroBot. Only after the person said yes to copying them. */
export async function copyFromNetroBot(at = folder()): Promise<Record<string, string>> {
  const main = Buffer.from(
    (await readFile(join(at, 'key'), 'utf8').catch(() => '')).trim(),
    'base64',
  );
  const found: Record<string, string> = {};
  for (const { workspaceId, pluginId, name, value } of await rows(at)) {
    try {
      // The runtime writes them this way: a version, 12 bytes, a tag of 16 bytes, and the text.
      if (value[0] !== 1) continue;
      const open = createDecipheriv('aes-256-gcm', main, value.subarray(1, 13), {
        authTagLength: 16,
      });
      open.setAAD(Buffer.from(JSON.stringify([workspaceId, pluginId, name])));
      open.setAuthTag(value.subarray(13, 29));
      found[pluginId] ??= Buffer.concat([open.update(value.subarray(29)), open.final()]).toString();
    } catch {
      // One that cannot be opened is left out.
    }
  }
  return found;
}
