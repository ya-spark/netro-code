import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { type Action, type Id, type Json, PluginFailure } from '@netro-runtime/contracts';
import type { Database } from '@netro-runtime/core';
import { type Part, partsOf, patch, textOf, withParts } from './diff.js';
import { inside, type Project } from './project.js';

type Given = Record<string, unknown>;

/** The tools that change files, with the names of the paths they are given. */
export const changing: Record<string, string[]> = {
  folder_write: ['path'],
  folder_edit: ['path'],
  folder_move: ['path', 'to'],
  folder_delete: ['path'],
};

/** Where a path leads, from the root of the project. */
export async function pathIn({ root }: Project, given: unknown): Promise<string | undefined> {
  if (typeof given !== 'string' || given === '') return undefined;
  const full = resolve(root, given);
  const path = await realpath(full).catch(() => full);
  if (!inside(root, path)) return undefined;
  return relative(root, path).split(sep).join('/');
}

/** Where a path really is, also if there is nothing yet. */
export async function realPlace(path: string): Promise<string> {
  const real = await realpath(path).catch(() => undefined);
  if (real !== undefined || dirname(path) === path) return real ?? path;
  return join(await realPlace(dirname(path)), basename(path));
}

const bytesAt = ({ root }: Project, path: string) =>
  readFile(resolve(root, path)).catch(() => undefined);

const problem = (message: string) => new PluginFailure('invalid', message);

/** The text that a file would have, or why the change does not fit it. */
function changed(tool: string, given: Given, before: string | undefined): string | PluginFailure {
  if (tool === 'folder_write') return String(given['text'] ?? '').replaceAll('\r\n', '\n');
  if (before === undefined) return problem('There is no text file at that path.');
  const old = String(given['old'] ?? '');
  if (old === '') return problem('Give "old".');
  const found = before.split(before.includes('\r\n') ? old : old.replaceAll('\r\n', '\n'));
  if (found.length === 1) {
    return problem('The old passage is not in the file exactly like that. Read it again.');
  }
  if (found.length > 2 && given['all'] !== true) {
    return problem(
      `The old passage is there ${found.length - 1} times. Take more of what is around it.`,
    );
  }
  return found.join(String(given['new'] ?? ''));
}

/** A change to one file, before it is made. */
export interface Edit {
  path: string;
  /** Nothing for a new file. */
  before: string | undefined;
  after: string;
  parts: Part[];
}

/** What an action that waits would do to a file, or nothing if it is something else. */
export async function editOf(
  project: Project,
  { name, details }: Action,
): Promise<Edit | undefined> {
  const tool = name.replace(/^folders\./, '');
  if (tool !== 'folder_edit' && tool !== 'folder_write') return undefined;
  const given = details as Given;
  const path = await pathIn(project, given['path']);
  if (path === undefined) return undefined;
  const bytes = await bytesAt(project, path);
  const before = bytes && textOf(bytes);
  const after = changed(tool, given, before);
  if (typeof after !== 'string') return undefined;
  return { path, before, after, parts: partsOf(before ?? '', after) };
}

/** The details of the same action with only some parts of the change. */
export function chosenParts({ details }: Action, edit: Edit, chosen: boolean[]): Json {
  const { path } = details as { path: string };
  const text = withParts(edit.before ?? '', edit.after, chosen);
  // All of the file as it is now, so that it fits only that.
  return (details as Given)['old'] === undefined
    ? { path, text }
    : { path, old: edit.before!, new: text, all: false };
}

/**
 * Refuses a change that cannot be made anyway, before a person is asked about it. The runtime
 * checks the same again when it makes the change.
 */
export async function checkFits(
  db: Database,
  project: Project,
  jobId: Id,
  tool: string,
  given: Given,
): Promise<void> {
  if (tool !== 'folder_edit' && tool !== 'folder_write') return;
  const path = await pathIn(project, given['path']);
  if (path === undefined) return;
  const bytes = await bytesAt(project, path);
  if (tool === 'folder_edit') {
    const after = changed(tool, given, bytes && textOf(bytes));
    if (typeof after !== 'string') throw after;
    return;
  }
  if (!bytes) return;
  const read = await db
    .selectFrom('folderReads')
    .select('hash')
    .where((is) => is.and({ jobId, path: resolve(project.root, path) }))
    .executeTakeFirst();
  if (read?.hash !== createHash('sha256').update(bytes).digest('hex')) {
    throw problem('That file is there already, and is not as you last read it. Read it first.');
  }
}

/** What a tool was to make of a file, and what it is after a person took only part of it. */
export function leftOut(
  tool: string,
  given: Given,
  before: Buffer | undefined,
  now: Buffer | undefined,
): string | undefined {
  const wanted = changed(tool, given, before && textOf(before));
  const is = now && textOf(now);
  if (typeof wanted !== 'string' || is === undefined || is === wanted) return undefined;
  return patch(is, wanted);
}
