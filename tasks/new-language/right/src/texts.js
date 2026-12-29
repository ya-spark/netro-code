import { readFileSync } from 'node:fs';

const read = (language) =>
  JSON.parse(readFileSync(new URL(`../texts/${language}.json`, import.meta.url), 'utf8'));

const texts = { en: read('en'), de: read('de'), fr: read('fr') };

export const languages = Object.keys(texts);

/** A text in a language that we have, or in English if that language does not have it. */
export function text(language, name) {
  if (!languages.includes(language)) throw new Error(`We do not speak ${language}.`);
  return texts[language][name] ?? texts.en[name];
}
