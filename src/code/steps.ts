import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Id } from '@netro-runtime/contracts';
import type { Database, Steps as DatabaseSteps } from '@netro-runtime/core';
import type { Kysely } from 'kysely';
import { Copies, type Files, sameState, type State } from './copies.js';
import { Problem } from './problem.js';
import type { Project } from './project.js';
import { Turns } from './turns.js';

export type Change = { before: State | null; after: State | null };

/** Something the assistant did that changed files, or an undo of it. */
export interface Step {
  id: Id;
  jobId: Id;
  chatId: Id;
  /** Such as "Change src/date.ts". */
  title: string;
  at: string;
  changes: Record<string, Change>;
  /** A review is a person who put back some of it. */
  kind: 'step' | 'undo' | 'review';
  undone: boolean;
  /** Put in a commit. */
  committed: boolean;
}

interface Row extends Omit<Step, 'changes' | 'undone' | 'committed'> {
  seq: number;
  changes: string;
  undone: number;
  committed: number;
}
type OwnTables = { codeSteps: Row };

/** The tables that only Netro Code has. */
export const databaseSteps: DatabaseSteps = {
  'code-0001-steps': {
    async up(db: Kysely<never>) {
      await db.schema
        .createTable('codeSteps')
        .addColumn('seq', 'integer', (column) => column.primaryKey().autoIncrement())
        .addColumn('id', 'text', (column) => column.notNull().unique())
        .addColumn('jobId', 'text', (column) => column.notNull())
        .addColumn('chatId', 'text', (column) => column.notNull())
        .addColumn('title', 'text', (column) => column.notNull())
        .addColumn('at', 'text', (column) => column.notNull())
        .addColumn('changes', 'text', (column) => column.notNull())
        .addColumn('kind', 'text', (column) => column.notNull())
        .addColumn('undone', 'integer', (column) => column.notNull())
        .addColumn('committed', 'integer', (column) => column.notNull())
        .execute();
    },
    async down(db: Kysely<never>) {
      await db.schema.dropTable('codeSteps').execute();
    },
  },
};

const keepFor = 30 * 24 * 60 * 60_000;

export type About = Pick<Step, 'title' | 'jobId' | 'chatId'>;

/** What was being done, kept until it is done, in case the program ends in the middle. */
interface Unfinished extends About {
  paths: string[] | null;
  before: [string, State | null][];
}

/** What going back would do to one file. */
export interface Return {
  path: string;
  to: State | null;
  now: State | null;
  /** Someone else changed it since, and that would be lost. */
  edited: boolean;
}

export interface UndoPlan {
  /** The newest first. */
  steps: Step[];
  files: Return[];
}

/** Every step that changed files, with copies from before and after, so that each can be undone. */
export class Steps {
  readonly copies: Copies;
  private readonly db: Kysely<OwnTables>;
  private readonly turns = new Turns();
  private readonly open: string;

  constructor(
    db: Database,
    private readonly project: Project,
  ) {
    this.db = db as unknown as Kysely<OwnTables>;
    this.copies = new Copies(project);
    this.open = join(project.data, 'step.json');
  }

  /**
   * Does something, and keeps how the files were before and after. With no paths, all files are
   * looked at, as for a command. One at a time, so that each change belongs to one step.
   */
  around<T>(about: About, paths: string[] | undefined, run: () => Promise<T>): Promise<T> {
    return this.turns.take(async () => {
      const before = await this.copies.take(paths);
      const unfinished: Unfinished = { ...about, paths: paths ?? null, before: [...before] };
      await mkdir(this.project.data, { recursive: true });
      await writeFile(this.open, JSON.stringify(unfinished), { mode: 0o600 });
      try {
        return await run();
      } finally {
        // Also when it failed, because it may have done something first.
        await this.end(unfinished);
      }
    });
  }

  private async end({ paths, before, ...about }: Unfinished): Promise<void> {
    const earlier: Files = new Map(before);
    const now = await this.copies.take(paths ?? undefined);
    const changes: Record<string, Change> = {};
    for (const path of new Set([...earlier.keys(), ...now.keys()])) {
      // One that is not listed now is gone, or git ignores it from now on.
      const after = now.has(path) ? now.get(path)! : await this.copies.state(path);
      const was = earlier.get(path) ?? null;
      if (after !== undefined && !sameState(was, after)) changes[path] = { before: was, after };
    }
    if (Object.keys(changes).length > 0) await this.add({ ...about, changes, kind: 'step' });
    await rm(this.open, { force: true });
  }

  /** Called at the start: finishes a step that was cut off, and throws away what is old. */
  async begin(): Promise<void> {
    const cut = await readFile(this.open, 'utf8').catch(() => undefined);
    if (cut !== undefined) {
      try {
        await this.end(JSON.parse(cut) as Unfinished);
      } catch (error) {
        // Half of a file, from a power cut.
        if (!(error instanceof SyntaxError)) throw error;
        await rm(this.open, { force: true });
      }
    }
    const old = new Date(Date.now() - keepFor).toISOString();
    const { numDeletedRows } = await this.db
      .deleteFrom('codeSteps')
      .where('at', '<', old)
      .executeTakeFirst();
    if (numDeletedRows === 0n) return;
    const needed = new Set<string>();
    for (const { changes } of await this.all()) {
      for (const change of Object.values(changes)) {
        for (const state of [change.before, change.after]) {
          if (state && 'hash' in state) needed.add(state.hash);
        }
      }
    }
    await this.copies.tidy(needed);
  }

  private async add(step: Omit<Step, 'id' | 'at' | 'undone' | 'committed'>): Promise<void> {
    await this.db
      .insertInto('codeSteps')
      .values({
        ...step,
        id: randomUUID(),
        at: new Date().toISOString(),
        changes: JSON.stringify(step.changes),
        undone: 0,
        committed: 0,
      } as Row)
      .execute();
  }

  /** The oldest first, with every undo. */
  async all(): Promise<Step[]> {
    const rows = await this.db.selectFrom('codeSteps').selectAll().orderBy('seq').execute();
    return rows.map(({ seq: _, changes, undone, committed, ...row }) => ({
      ...row,
      changes: JSON.parse(changes) as Step['changes'],
      undone: undone === 1,
      committed: committed === 1,
    }));
  }

  /** The steps of a chat that can be undone, the newest first. */
  async list(chatId?: Id): Promise<Step[]> {
    return (await this.all())
      .filter(
        (step) => step.kind !== 'undo' && !step.undone && Object.keys(step.changes).length > 0,
      )
      .filter((step) => chatId === undefined || step.chatId === chatId)
      .reverse();
  }

  async mark(ids: Id[], as: 'undone' | 'committed' | 'not committed'): Promise<void> {
    if (ids.length === 0) return;
    await this.db
      .updateTable('codeSteps')
      .set(as === 'not committed' ? { committed: 0 } : { [as]: 1 })
      .where('id', 'in', ids)
      .execute();
  }

  /**
   * What it takes to go back to before a step. That undoes it and all that came after, in every
   * chat, because later steps build on earlier ones.
   */
  async plan(stepId: Id): Promise<UndoPlan> {
    const all = await this.all();
    const from = all.findIndex(({ id }) => id === stepId);
    if (from === -1 || all[from]!.undone) return { steps: [], files: [] };
    const since = all.slice(from);
    const steps = since.filter((step) => step.kind !== 'undo' && !step.undone).reverse();
    const files: Return[] = [];
    for (const path of new Set(steps.flatMap(({ changes }) => Object.keys(changes)))) {
      const own = since.flatMap(({ changes }) => changes[path] ?? []);
      const now = await this.copies.state(path);
      const to = own[0]!.before;
      if (sameState(now, to)) continue;
      const between = own.some(
        (change, at) => at > 0 && !sameState(own[at - 1]!.after, change.before),
      );
      const edited = now === undefined || between || !sameState(own.at(-1)!.after, now);
      files.push({ path, to, now: now ?? null, edited });
    }
    return { steps, files: files.sort((a, b) => (a.path < b.path ? -1 : 1)) };
  }

  /** What this chat changed since the person last looked at it, the oldest first. */
  async toReview(chatId: Id): Promise<Step[]> {
    const own = (await this.all()).filter((step) => step.chatId === chatId && !step.undone);
    const last = own.findLastIndex(({ kind }) => kind === 'review');
    return own.slice(last + 1).filter(({ kind }) => kind === 'step');
  }

  /** Puts back what the person did not want to keep. They looked at the rest too. */
  review(
    about: Omit<About, 'title'>,
    wanted: { path: string; now: State | null; to: State | null | Buffer }[],
  ): Promise<void> {
    return this.turns.take(async () => {
      for (const { path, now } of wanted) {
        if (!sameState(await this.copies.state(path), now))
          throw new Problem(`${path} was changed while you looked. Nothing was put back.`);
      }
      const changes: Record<string, Change> = {};
      try {
        for (const { path, now, to } of wanted) {
          const state = Buffer.isBuffer(to)
            ? await this.copies.add(to, now && 'mode' in now ? now.mode : 0o644)
            : to;
          await this.copies.putBack(path, state);
          changes[path] = { before: now, after: state };
        }
      } finally {
        const paths = Object.keys(changes);
        const title = `Put back what you did not keep of ${paths.length === 1 ? paths[0] : `${paths.length} files`}`;
        await this.add({ ...about, title, changes, kind: 'review' });
      }
    });
  }

  /**
   * Goes back. Files that someone else changed since stay as they are, unless the person said to
   * put those back too. Says which files are as they were, and which were left.
   */
  undo(
    stepId: Id,
    also: 'keep edited' | 'edited too' = 'keep edited',
  ): Promise<{ back: string[]; left: string[] }> {
    return this.turns.take(async () => {
      const { steps, files } = await this.plan(stepId);
      const last = steps[0];
      if (!last) return { back: [], left: [] };
      const wanted = files.filter(({ edited }) => also === 'edited too' || !edited);
      const changes: Record<string, Change> = {};
      for (const { path, to, now } of wanted) {
        try {
          await this.copies.putBack(path, to);
          changes[path] = { before: now, after: to };
        } catch (error) {
          // Such as one that another program holds open. The others still go back.
          if (!(error instanceof Problem) && !(error as NodeJS.ErrnoException).code) throw error;
        }
      }
      const { chatId, jobId } = last;
      const title = steps.length === 1 ? `Undo: ${last.title}` : `Undo ${steps.length} steps`;
      await this.add({ jobId, chatId, title, changes, kind: 'undo' });
      await this.mark(
        steps.map(({ id }) => id),
        'undone',
      );
      const back = Object.keys(changes);
      return { back, left: files.flatMap(({ path }) => (back.includes(path) ? [] : path)) };
    });
  }
}
