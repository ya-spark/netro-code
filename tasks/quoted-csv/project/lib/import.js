import { columns } from './csv.js';

/** Reads the parts from a CSV file with a header line. */
export function readParts(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const names = columns(header);
  return lines.map((line) => {
    const values = columns(line);
    return Object.fromEntries(names.map((name, at) => [name, values[at] ?? '']));
  });
}
