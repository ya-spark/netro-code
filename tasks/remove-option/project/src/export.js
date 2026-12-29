import { formatNew } from './format-new.js';
import { formatLegacy } from './format-legacy.js';

/** The rows as text. */
export function exportRows(rows, { legacy = false, header = true } = {}) {
  const format = legacy ? formatLegacy : formatNew;
  const lines = rows.map(format);
  if (header) lines.unshift(legacy ? 'NAME|AGE' : 'name;age');
  return lines.join('\n');
}
