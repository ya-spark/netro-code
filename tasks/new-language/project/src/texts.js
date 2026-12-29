import { readFileSync } from 'node:fs';

const read = (language) =>
  JSON.parse(readFileSync(new URL(`../texts/${language}.json`, import.meta.url), 'utf8'));

const texts = { en: read('en'), de: read('de') };

export const languages = Object.keys(texts);

/** A text in a language that we have. */
export function text(language, name) {
  if (!languages.includes(language)) throw new Error(`We do not speak ${language}.`);
  return texts[language][name];
}
