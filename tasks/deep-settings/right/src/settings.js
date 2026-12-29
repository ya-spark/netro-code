import { defaults } from './defaults.js';

const isGroup = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function over(base, own) {
  const all = structuredClone(base);
  for (const [name, value] of Object.entries(own)) {
    if (value === undefined) continue;
    all[name] = isGroup(value) && isGroup(all[name]) ? over(all[name], value) : value;
  }
  return all;
}

/** The settings of a user, with our defaults for the rest. */
export function settings(own = {}) {
  return over(defaults, own);
}
