import { formatNew } from './format-new.js';

/** The rows as text. */
export function exportRows(rows, { header = true } = {}) {
  const lines = rows.map(formatNew);
  if (header) lines.unshift('name;age');
  return lines.join('\n');
}
