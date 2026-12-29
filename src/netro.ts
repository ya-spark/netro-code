import { code } from './code/main.js';

/** One part of Netro, such as `netro code`. */
export interface Part {
  about: string;
  /** Gives back the exit code. */
  run(words: string[]): Promise<number>;
}

const parts: Record<string, Part> = {
  code: { about: 'A coding assistant that works in the project you are in', run: code },
};

const list = () =>
  Object.entries(parts)
    .map(([name, { about }]) => `  netro ${name}   ${about}`)
    .join('\n');

/** `netro` only finds the part that was asked for, and starts it. */
export async function main([name, ...words]: string[]): Promise<number> {
  if (name === undefined || ['help', '--help', '-h'].includes(name)) {
    console.log(`Netro has these parts:\n\n${list()}\n`);
    return 0;
  }
  if (!Object.hasOwn(parts, name)) {
    console.error(`Netro has no part called "${name}". It has these:\n\n${list()}\n`);
    return 1;
  }
  return parts[name]!.run(words);
}
