import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const day = 24 * 60 * 60_000;

export interface Program {
  name: string;
  version: string;
  /** Not on npm, so there is nothing to look for. */
  private?: boolean;
}

export const program = async () =>
  JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')) as Program;

const numbers = (version: string) => version.split('-')[0]!.split('.').map(Number);

export function isNewer(version: string, than: string): boolean {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const [a, b] = [numbers(version), numbers(than)];
  const at = a.findIndex((number, index) => number !== b[index]);
  return at !== -1 && a[at]! > b[at]!;
}

/**
 * Says that there is a newer version. It asks npm for the number at most once a day, sends nothing
 * about the person, and never installs anything.
 */
export async function aboutUpdate(
  home: string,
  { name, version, private: own }: Program,
  registry = 'https://registry.npmjs.org',
): Promise<string | undefined> {
  if (own || process.env['NETRO_CODE_NO_UPDATE_CHECK']) return undefined;
  const path = join(home, 'update.json');
  try {
    let known = JSON.parse(await readFile(path, 'utf8').catch(() => '{}')) as {
      at?: number;
      latest?: string;
    };
    if (!(Date.now() - (known.at ?? 0) < day)) {
      const answer = await fetch(`${registry}/${name}/latest`, {
        signal: AbortSignal.timeout(3000),
      });
      const { version: latest } = (await answer.json()) as { version?: string };
      known = { at: Date.now(), ...(typeof latest === 'string' && { latest }) };
      await writeFile(path, JSON.stringify(known));
    }
    if (known.latest === undefined || !isNewer(known.latest, version)) return undefined;
    return `Version ${known.latest} is ready. To install it: npm install --global ${name}`;
  } catch {
    // Without the internet everything else still works.
    return undefined;
  }
}
