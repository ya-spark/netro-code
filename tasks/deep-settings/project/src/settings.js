import { defaults } from './defaults.js';

/** The settings of a user, with our defaults for the rest. */
export function settings(own = {}) {
  return { ...defaults, ...own };
}
