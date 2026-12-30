import { mkdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Problem } from './problem.js';

/**
 * Keeps a second Netro Code out of the same project, because both would carry on with the same
 * tasks. The computer itself lets go of it when the program ends, however it ends.
 */
export function lock(folder: string): () => void {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(folder, 'open.db'), { timeout: 0 });
  try {
    db.exec('begin exclusive');
  } catch (error) {
    db.close();
    // 5 is SQLite's "busy".
    if ((error as { errcode?: number }).errcode !== 5) throw error;
    throw new Problem('Netro Code is already open in this project, in another window.');
  }
  // The time says when the project was used last.
  utimesSync(join(folder, 'open.db'), new Date(), new Date());
  return () => db.close();
}
