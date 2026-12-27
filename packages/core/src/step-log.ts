import { randomUUID } from "node:crypto";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import {
  comparisonSchema,
  editSchema,
  readingSchema,
  sessionSchema,
  stepSchema,
  trialSchema,
  type Comparison,
  type ContextItem,
  type Edit,
  type Reading,
  type Session,
  type Step,
  type StepStatus,
  type Trial,
  type Usage,
  type Verdict,
} from "@mane/shared";
import * as z from "zod";

/**
 * The triggers are what keeps saved steps unchanged: a mistake in the code
 * makes a statement fail instead of rewriting history.
 */
const SCHEMA = `
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    folder TEXT NOT NULL,
    model TEXT NOT NULL,
    params TEXT NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;

  CREATE TABLE steps (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions (id),
    parent_id TEXT,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'done', 'failed', 'cancelled')),
    items TEXT NOT NULL,
    request TEXT NOT NULL,
    response TEXT,
    usage TEXT,
    new_items TEXT,
    files_before TEXT NOT NULL,
    files_after TEXT,
    UNIQUE (id, session_id),
    -- The parent must be a step of the same session.
    FOREIGN KEY (parent_id, session_id) REFERENCES steps (id, session_id)
  ) STRICT;

  CREATE UNIQUE INDEX one_pending_step ON steps (session_id) WHERE status = 'pending';

  CREATE TABLE edits (
    id TEXT PRIMARY KEY,
    step_id TEXT NOT NULL REFERENCES steps (id),
    path TEXT NOT NULL,
    before TEXT,
    after TEXT NOT NULL
  ) STRICT;

  CREATE TRIGGER steps_are_kept BEFORE DELETE ON steps
  BEGIN SELECT RAISE (ABORT, 'Steps cannot be deleted'); END;

  CREATE TRIGGER closed_steps_are_final BEFORE UPDATE ON steps WHEN OLD.status <> 'pending'
  BEGIN SELECT RAISE (ABORT, 'A closed step cannot change'); END;

  CREATE TRIGGER sent_data_is_final
  BEFORE UPDATE OF id, session_id, parent_id, created_at, items, request, files_before ON steps
  BEGIN SELECT RAISE (ABORT, 'What was sent cannot change'); END;

  CREATE TRIGGER edits_are_added_to_open_steps BEFORE INSERT ON edits
  WHEN (SELECT status FROM steps WHERE id = NEW.step_id) <> 'pending'
  BEGIN SELECT RAISE (ABORT, 'A closed step cannot change'); END;

  CREATE TRIGGER edits_are_final BEFORE UPDATE ON edits
  BEGIN SELECT RAISE (ABORT, 'Edits cannot change'); END;

  CREATE TRIGGER edits_are_kept BEFORE DELETE ON edits
  BEGIN SELECT RAISE (ABORT, 'Edits cannot be deleted'); END;
`;

/**
 * The head is the last step that succeeded on the active branch: the
 * conversation goes on from there, and the working copy matches it.
 */
const BRANCHES = `
  ALTER TABLE sessions ADD COLUMN head TEXT REFERENCES steps (id);
  UPDATE sessions SET head = (
    SELECT id FROM steps
    WHERE session_id = sessions.id AND status = 'done'
    ORDER BY rowid DESC LIMIT 1
  );

  ALTER TABLE steps ADD COLUMN restore_to TEXT;
  DROP TRIGGER sent_data_is_final;
  CREATE TRIGGER sent_data_is_final
  BEFORE UPDATE OF id, session_id, parent_id, created_at, items, request, files_before, restore_to ON steps
  BEGIN SELECT RAISE (ABORT, 'What was sent cannot change'); END;

  -- Changes that reached the files of the user, and the head at that moment.
  CREATE TABLE acceptances (
    session_id TEXT NOT NULL REFERENCES sessions (id),
    step_id TEXT REFERENCES steps (id),
    path TEXT NOT NULL
  ) STRICT;
`;

/**
 * What a branch was like when it was left. Unlike a step it changes: it is
 * written again every time the branch is left.
 */
const LEFT_BRANCHES = `
  CREATE TABLE left_branches (
    tip TEXT PRIMARY KEY REFERENCES steps (id),
    files TEXT NOT NULL,
    notices TEXT NOT NULL
  ) STRICT;
`;

/**
 * What the user wrote in the working copy. Not part of a step: it belongs to
 * the head of that moment, and the first step after it has these files.
 */
const USER_EDITS = `
  CREATE TABLE user_edits (
    session_id TEXT NOT NULL REFERENCES sessions (id),
    step_id TEXT REFERENCES steps (id),
    path TEXT NOT NULL,
    before TEXT NOT NULL,
    after TEXT NOT NULL
  ) STRICT;
`;

/**
 * Comparisons have their own tables: they are not steps, so branches, history
 * and origin of the lines never have to leave them out.
 */
const COMPARISONS = `
  CREATE TABLE comparisons (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    step_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    rule TEXT NOT NULL,
    request_with TEXT NOT NULL,
    request_without TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'done', 'failed', 'cancelled')),
    verdict TEXT,
    CHECK ((status = 'done') = (verdict IS NOT NULL)),
    FOREIGN KEY (step_id, session_id) REFERENCES steps (id, session_id)
  ) STRICT;

  CREATE UNIQUE INDEX one_pending_comparison ON comparisons (session_id) WHERE status = 'pending';

  CREATE TABLE trials (
    id TEXT PRIMARY KEY,
    comparison_id TEXT NOT NULL REFERENCES comparisons (id),
    created_at TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('with', 'without')),
    response TEXT NOT NULL,
    usage TEXT NOT NULL,
    outcome TEXT NOT NULL
  ) STRICT;

  CREATE TRIGGER comparisons_are_kept BEFORE DELETE ON comparisons
  BEGIN SELECT RAISE (ABORT, 'Comparisons cannot be deleted'); END;

  CREATE TRIGGER closed_comparisons_are_final BEFORE UPDATE ON comparisons WHEN OLD.status <> 'pending'
  BEGIN SELECT RAISE (ABORT, 'A closed comparison cannot change'); END;

  CREATE TRIGGER compared_data_is_final
  BEFORE UPDATE OF id, session_id, step_id, item_id, created_at, rule, request_with, request_without ON comparisons
  BEGIN SELECT RAISE (ABORT, 'What was compared cannot change'); END;

  CREATE TRIGGER trials_are_added_to_open_comparisons BEFORE INSERT ON trials
  WHEN (SELECT status FROM comparisons WHERE id = NEW.comparison_id) <> 'pending'
  BEGIN SELECT RAISE (ABORT, 'A closed comparison cannot change'); END;

  CREATE TRIGGER trials_are_final BEFORE UPDATE ON trials
  BEGIN SELECT RAISE (ABORT, 'Trials cannot change'); END;

  CREATE TRIGGER trials_are_kept BEFORE DELETE ON trials
  BEGIN SELECT RAISE (ABORT, 'Trials cannot be deleted'); END;
`;

const READINGS = `
  CREATE TABLE readings (
    id TEXT PRIMARY KEY,
    comparison_id TEXT NOT NULL REFERENCES comparisons (id),
    trial_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('with', 'without')),
    position INTEGER NOT NULL,
    response TEXT NOT NULL,
    usage TEXT NOT NULL,
    next_request TEXT,
    UNIQUE (trial_id, position)
  ) STRICT;

  CREATE TRIGGER readings_are_added_to_open_comparisons BEFORE INSERT ON readings
  WHEN (SELECT status FROM comparisons WHERE id = NEW.comparison_id) <> 'pending'
  BEGIN SELECT RAISE (ABORT, 'A closed comparison cannot change'); END;

  CREATE TRIGGER readings_are_final
  BEFORE UPDATE OF id, comparison_id, trial_id, created_at, side, position, response, usage ON readings
  BEGIN SELECT RAISE (ABORT, 'Readings cannot change'); END;

  CREATE TRIGGER next_requests_are_final BEFORE UPDATE ON readings
  WHEN OLD.next_request IS NOT NULL
    OR (SELECT status FROM comparisons WHERE id = OLD.comparison_id) <> 'pending'
  BEGIN SELECT RAISE (ABORT, 'What was sent cannot change'); END;

  CREATE TRIGGER readings_are_kept BEFORE DELETE ON readings
  BEGIN SELECT RAISE (ABORT, 'Readings cannot be deleted'); END;
`;

/** Each one brings a database to the next version. Never change an old one. */
const MIGRATIONS = [
  SCHEMA,
  BRANCHES,
  LEFT_BRANCHES,
  USER_EDITS,
  COMPARISONS,
  READINGS,
];

export interface NewSession {
  folder: string;
  model: string;
  params: Record<string, unknown>;
}

export interface NewStep {
  sessionId: string;
  parentId: string | null;
  items: ContextItem[];
  request: unknown;
  filesBefore: string;
  /** See `restoreTo` of a step. */
  restoreTo?: string;
}

export interface StepResult {
  status: Exclude<StepStatus, "pending">;
  response: unknown;
  usage: Usage | null;
  newItems: ContextItem[];
  filesAfter: string | null;
  edits: Pick<Edit, "path" | "before" | "after">[];
}

export type NewComparison = Pick<
  Comparison,
  "sessionId" | "stepId" | "itemId" | "rule" | "requests"
>;

/** The id is needed only by a trial that has readings. */
export type NewTrial = Omit<Trial, "id" | "createdAt"> &
  Partial<Pick<Trial, "id">>;

export type NewReading = Omit<Reading, "id" | "createdAt" | "nextRequest">;

/** One change to the text of a file, by a step or by the user. */
export interface FileRevision {
  /** `null` if the user wrote it. */
  stepId: string | null;
  before: string | null;
  after: string;
}

const fileRevisionSchema = z.strictObject({
  stepId: z.string().nullable(),
  before: z.string().nullable(),
  after: z.string(),
});

type Row = Record<string, SQLOutputValue>;

function parseJson(value: SQLOutputValue | undefined): unknown {
  if (value === null) return null;
  if (typeof value !== "string")
    throw new Error("Corrupted step log: expected JSON text");
  return JSON.parse(value);
}

function toStep(row: Row): Step {
  return stepSchema.parse({
    id: row.id,
    sessionId: row.session_id,
    parentId: row.parent_id,
    createdAt: row.created_at,
    status: row.status,
    items: parseJson(row.items),
    request: parseJson(row.request),
    response: parseJson(row.response),
    usage: parseJson(row.usage),
    newItems: row.new_items === null ? [] : parseJson(row.new_items),
    filesBefore: row.files_before,
    filesAfter: row.files_after,
    restoreTo: row.restore_to,
  });
}

function toEdit(row: Row): Edit {
  return editSchema.parse({
    id: row.id,
    stepId: row.step_id,
    path: row.path,
    before: row.before,
    after: row.after,
  });
}

function toComparison(row: Row): Comparison {
  return comparisonSchema.parse({
    id: row.id,
    sessionId: row.session_id,
    stepId: row.step_id,
    itemId: row.item_id,
    createdAt: row.created_at,
    rule: parseJson(row.rule),
    requests: {
      with: parseJson(row.request_with),
      without: parseJson(row.request_without),
    },
    status: row.status,
    verdict: row.verdict,
  });
}

function toTrial(row: Row): Trial {
  return trialSchema.parse({
    id: row.id,
    comparisonId: row.comparison_id,
    createdAt: row.created_at,
    group: row.side,
    response: parseJson(row.response),
    usage: parseJson(row.usage),
    outcome: row.outcome,
  });
}

function toReading(row: Row): Reading {
  return readingSchema.parse({
    id: row.id,
    comparisonId: row.comparison_id,
    trialId: row.trial_id,
    createdAt: row.created_at,
    group: row.side,
    position: row.position,
    response: parseJson(row.response),
    usage: parseJson(row.usage),
    nextRequest: parseJson(row.next_request),
  });
}

/** Sessions, steps and edits in SQLite. A step is written once and closed once. */
export class StepLog {
  private constructor(private readonly db: DatabaseSync) {}

  static open(file: string): StepLog {
    const db = new DatabaseSync(file);
    try {
      // Without it, `INSERT OR REPLACE` would delete rows without firing triggers.
      db.exec("PRAGMA recursive_triggers = ON");
      const log = new StepLog(db);
      const version = Number(
        db.prepare("PRAGMA user_version").get()?.user_version,
      );
      if (version > MIGRATIONS.length) {
        throw new Error(`Unknown step log version: ${String(version)}`);
      }
      if (version < MIGRATIONS.length) {
        log.transaction(() => {
          for (const migration of MIGRATIONS.slice(version)) db.exec(migration);
          db.exec(`PRAGMA user_version = ${String(MIGRATIONS.length)}`);
        });
      }
      return log;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  createSession(input: NewSession): Session {
    const session = sessionSchema.parse({
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
    });
    this.db
      .prepare(
        `INSERT INTO sessions (id, folder, model, params, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        session.id,
        session.folder,
        session.model,
        JSON.stringify(session.params),
        session.createdAt,
      );
    return session;
  }

  /**
   * Saves a `pending` step. Send the `request` of the returned step, not the
   * input: it is what was actually saved. Items never sent before enter here.
   */
  createStep(input: NewStep): Step {
    const id = randomUUID();
    const items = input.items.map((item) => ({
      ...item,
      enteredAtStep: item.enteredAtStep ?? id,
    }));
    this.db
      .prepare(
        `INSERT INTO steps
           (id, session_id, parent_id, created_at, status, items, request, files_before, restore_to)
         VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sessionId,
        input.parentId,
        new Date().toISOString(),
        JSON.stringify(items),
        JSON.stringify(input.request),
        input.filesBefore,
        input.restoreTo ?? null,
      );
    return this.requireStep(id);
  }

  /**
   * Closes a pending step and saves its edits, all together or not at all. One
   * that succeeded becomes the head.
   */
  completeStep(id: string, result: StepResult): Step {
    return this.transaction(() => {
      const insert = this.db.prepare(
        "INSERT INTO edits VALUES (?, ?, ?, ?, ?)",
      );
      for (const edit of result.edits) {
        insert.run(randomUUID(), id, edit.path, edit.before, edit.after);
      }
      const { changes } = this.db
        .prepare(
          `UPDATE steps SET status = ?, response = ?, usage = ?, new_items = ?, files_after = ?
           WHERE id = ?`,
        )
        .run(
          result.status,
          result.response === null ? null : JSON.stringify(result.response),
          result.usage === null ? null : JSON.stringify(result.usage),
          JSON.stringify(result.newItems),
          result.filesAfter,
          id,
        );
      if (changes === 0) throw new Error(`Unknown step: ${id}`);
      const step = this.requireStep(id);
      if (step.status === "done") {
        this.db
          .prepare("UPDATE sessions SET head = ? WHERE id = ?")
          .run(id, step.sessionId);
      }
      return step;
    });
  }

  getStep(id: string): Step | null {
    const row = this.db.prepare("SELECT * FROM steps WHERE id = ?").get(id);
    return row ? toStep(row) : null;
  }

  /** All the steps of a session, every branch, oldest first. */
  listSteps(sessionId: string): Step[] {
    return this.db
      .prepare("SELECT * FROM steps WHERE session_id = ? ORDER BY rowid")
      .all(sessionId)
      .map(toStep);
  }

  /** Sessions with a step left open, to be recovered. */
  pendingSessionIds(): string[] {
    return this.db
      .prepare("SELECT session_id FROM steps WHERE status = 'pending'")
      .all()
      .map((row) => String(row.session_id));
  }

  /**
   * Where the conversation continues from: the last step that succeeded on the
   * active branch.
   */
  headStep(sessionId: string): Step | null {
    const row = this.db
      .prepare(
        "SELECT steps.* FROM steps JOIN sessions ON steps.id = sessions.head WHERE sessions.id = ?",
      )
      .get(sessionId);
    return row ? toStep(row) : null;
  }

  /** Makes a branch the active one: see `switchBranch`. */
  setHead(sessionId: string, stepId: string): void {
    const { changes } = this.db
      .prepare(
        `UPDATE sessions SET head = ?1 WHERE id = ?2 AND EXISTS
           (SELECT 1 FROM steps WHERE id = ?1 AND session_id = ?2 AND status = 'done')`,
      )
      .run(stepId, sessionId);
    if (changes === 0) throw new Error(`Not a step to go on from: ${stepId}`);
  }

  /** Keeps the files and the notices of a branch that is being left. */
  saveBranch(tip: string, files: string, notices: readonly string[]): void {
    this.db
      .prepare(
        `INSERT INTO left_branches VALUES (?, ?, ?)
         ON CONFLICT (tip) DO UPDATE SET files = excluded.files, notices = excluded.notices`,
      )
      .run(tip, files, JSON.stringify(notices));
  }

  savedBranch(tip: string): { files: string; notices: string[] } | null {
    const row = this.db
      .prepare("SELECT * FROM left_branches WHERE tip = ?")
      .get(tip);
    if (!row) return null;
    return {
      files: String(row.files),
      notices: z.array(z.string()).parse(parseJson(row.notices)),
    };
  }

  /** Notes that changes to a file reached the user's one, at the current head. */
  addAcceptance(sessionId: string, path: string): void {
    this.db
      .prepare(
        "INSERT INTO acceptances SELECT id, head, ? FROM sessions WHERE id = ?",
      )
      .run(path, sessionId);
  }

  /** True if the user's files got something the files before a step lack. */
  hasAcceptedAfter(stepId: string): boolean {
    return this.hasAcceptedBeyond(stepId, "parent_id");
  }

  /** True if the user's files got something the branch up to a step lacks. */
  hasAcceptedOutside(tipId: string): boolean {
    return this.hasAcceptedBeyond(tipId, "id");
  }

  /** Decisions taken away from the steps that lead to one, or to its parent. */
  private hasAcceptedBeyond(stepId: string, from: "id" | "parent_id"): boolean {
    const row = this.db
      .prepare(
        `WITH RECURSIVE earlier (id) AS (
           SELECT ${from} FROM steps WHERE id = ?1
           UNION ALL
           SELECT steps.parent_id FROM steps JOIN earlier ON steps.id = earlier.id
         )
         SELECT 1 FROM acceptances
         WHERE session_id = (SELECT session_id FROM steps WHERE id = ?1)
           AND step_id IS NOT NULL
           AND step_id NOT IN (SELECT id FROM earlier WHERE id IS NOT NULL)
         LIMIT 1`,
      )
      .get(stepId);
    return row !== undefined;
  }

  getSession(id: string): Session | null {
    const row = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
    if (!row) return null;
    return sessionSchema.parse({
      id: row.id,
      folder: row.folder,
      model: row.model,
      params: parseJson(row.params),
      createdAt: row.created_at,
    });
  }

  /**
   * Saves a `pending` comparison. Send the requests of the returned one, not
   * the input: they are what was actually saved.
   */
  createComparison(input: NewComparison): Comparison {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO comparisons
           (id, session_id, step_id, item_id, created_at, rule, request_with, request_without, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      )
      .run(
        id,
        input.sessionId,
        input.stepId,
        input.itemId,
        new Date().toISOString(),
        JSON.stringify(input.rule),
        JSON.stringify(input.requests.with),
        JSON.stringify(input.requests.without),
      );
    return this.requireComparison(id);
  }

  /** Saves an answer as soon as it arrives: it was paid for. */
  addTrial(input: NewTrial): Trial {
    const trial = trialSchema.parse({
      ...input,
      id: input.id ?? randomUUID(),
      createdAt: new Date().toISOString(),
    });
    this.db
      .prepare(
        `INSERT INTO trials
           (id, comparison_id, created_at, side, response, usage, outcome)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        trial.id,
        trial.comparisonId,
        trial.createdAt,
        trial.group,
        JSON.stringify(trial.response),
        JSON.stringify(trial.usage),
        trial.outcome,
      );
    return trial;
  }

  /** Like `addTrial`, for an answer that only asked to read. */
  addReading(input: NewReading): Reading {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO readings
           (id, comparison_id, trial_id, created_at, side, position, response, usage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.comparisonId,
        input.trialId,
        new Date().toISOString(),
        input.group,
        input.position,
        JSON.stringify(input.response),
        JSON.stringify(input.usage),
      );
    return this.requireReading(id);
  }

  /**
   * Saves what is about to be sent after a reading. Send the request it gives
   * back, not the input: it is what was actually saved.
   */
  addNextRequest(readingId: string, request: unknown): unknown {
    const { changes } = this.db
      .prepare("UPDATE readings SET next_request = ? WHERE id = ?")
      .run(JSON.stringify(request), readingId);
    if (changes === 0) throw new Error(`Unknown reading: ${readingId}`);
    return this.requireReading(readingId).nextRequest;
  }

  /** Closes a pending comparison. Only one that got to the end has a verdict. */
  completeComparison(
    id: string,
    result:
      { status: "done"; verdict: Verdict } | { status: "failed" | "cancelled" },
  ): Comparison {
    const { changes } = this.db
      .prepare("UPDATE comparisons SET status = ?, verdict = ? WHERE id = ?")
      .run(result.status, result.status === "done" ? result.verdict : null, id);
    if (changes === 0) throw new Error(`Unknown comparison: ${id}`);
    return this.requireComparison(id);
  }

  /**
   * Closes the comparisons left `pending` by a sudden stop. Only for the start
   * of the app: there are no files to restore, and the answers stay.
   */
  failInterruptedComparisons(): void {
    this.db.exec(
      "UPDATE comparisons SET status = 'failed' WHERE status = 'pending'",
    );
  }

  /** The comparisons of a session, oldest first. */
  listComparisons(sessionId: string): Comparison[] {
    return this.db
      .prepare("SELECT * FROM comparisons WHERE session_id = ? ORDER BY rowid")
      .all(sessionId)
      .map(toComparison);
  }

  /** The answers of a comparison, in the order they arrived. */
  listTrials(comparisonId: string): Trial[] {
    return this.db
      .prepare("SELECT * FROM trials WHERE comparison_id = ? ORDER BY rowid")
      .all(comparisonId)
      .map(toTrial);
  }

  /** The readings of a comparison, in the order they arrived. */
  listReadings(comparisonId: string): Reading[] {
    return this.db
      .prepare("SELECT * FROM readings WHERE comparison_id = ? ORDER BY rowid")
      .all(comparisonId)
      .map(toReading);
  }

  /**
   * Dollars spent by one session, or by every session since a moment: steps
   * and comparisons together.
   */
  totalCost(filter: { sessionId: string } | { since: Date }): number {
    const [condition, value] =
      "sessionId" in filter
        ? ["session_id = ?", filter.sessionId]
        : ["created_at >= ?", filter.since.toISOString()];
    const row = this.db
      .prepare(
        `SELECT TOTAL(json_extract(usage, '$.costUsd')) AS cost FROM (
           SELECT session_id, created_at, usage FROM steps
           UNION ALL
           SELECT session_id, trials.created_at, usage
           FROM trials JOIN comparisons ON comparisons.id = comparison_id
           UNION ALL
           SELECT session_id, readings.created_at, usage
           FROM readings JOIN comparisons ON comparisons.id = comparison_id
         ) WHERE ${condition}`,
      )
      .get(value);
    return Number(row?.cost);
  }

  /** The edits of a step, in the order they were made. */
  listEdits(stepId: string): Edit[] {
    return this.db
      .prepare("SELECT * FROM edits WHERE step_id = ? ORDER BY rowid")
      .all(stepId)
      .map(toEdit);
  }

  /**
   * Keeps what the user wrote in a file, at the current head. The text is saved
   * again and again while typing: that stays one edit.
   */
  addUserEdit(
    sessionId: string,
    path: string,
    before: string,
    after: string,
  ): void {
    this.transaction(() => {
      const last = this.db
        .prepare(
          `SELECT user_edits.rowid AS id, after FROM user_edits
           JOIN sessions ON sessions.id = session_id
           WHERE session_id = ? AND path = ? AND step_id IS head
           ORDER BY user_edits.rowid DESC LIMIT 1`,
        )
        .get(sessionId, path);
      // Something else changed the file in between: it is another edit.
      if (last?.after === before) {
        this.db
          .prepare("UPDATE user_edits SET after = ? WHERE rowid = ?")
          .run(after, Number(last.id));
        return;
      }
      this.db
        .prepare(
          "INSERT INTO user_edits SELECT id, head, ?, ?, ? FROM sessions WHERE id = ?",
        )
        .run(path, before, after, sessionId);
    });
  }

  /**
   * Every change to one file on the branch that ends with a step, oldest first.
   * Without a step, what the user wrote before the first one.
   */
  listFileRevisions(
    sessionId: string,
    stepId: string | null,
    path: string,
  ): FileRevision[] {
    // The user writes after the step that is the head, and before the next.
    return this.db
      .prepare(
        `WITH RECURSIVE branch (id, parent_id, depth) AS (
           SELECT id, parent_id, 0 FROM steps WHERE id = ?1
           UNION ALL
           SELECT steps.id, steps.parent_id, depth + 1
           FROM steps JOIN branch ON steps.id = branch.parent_id
         ),
         revisions AS (
           SELECT step_id AS author, before, after, depth, 0 AS by_user, edits.rowid AS place
           FROM edits JOIN branch ON step_id = branch.id WHERE path = ?2
           UNION ALL
           SELECT NULL, before, after, depth, 1, user_edits.rowid
           FROM user_edits JOIN branch ON step_id = branch.id WHERE path = ?2
           UNION ALL
           SELECT NULL, before, after, (SELECT COUNT(*) FROM branch), 1, rowid
           FROM user_edits WHERE step_id IS NULL AND session_id = ?3 AND path = ?2
         )
         SELECT author, before, after FROM revisions
         ORDER BY depth DESC, by_user, place`,
      )
      .all(stepId, path, sessionId)
      .map((row) =>
        fileRevisionSchema.parse({
          stepId: row.author,
          before: row.before,
          after: row.after,
        }),
      );
  }

  private requireStep(id: string): Step {
    const step = this.getStep(id);
    if (!step) throw new Error(`Unknown step: ${id}`);
    return step;
  }

  private requireReading(id: string): Reading {
    const row = this.db.prepare("SELECT * FROM readings WHERE id = ?").get(id);
    if (!row) throw new Error(`Unknown reading: ${id}`);
    return toReading(row);
  }

  private requireComparison(id: string): Comparison {
    const row = this.db
      .prepare("SELECT * FROM comparisons WHERE id = ?")
      .get(id);
    if (!row) throw new Error(`Unknown comparison: ${id}`);
    return toComparison(row);
  }

  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      // SQLite may already have rolled back by itself.
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }
}
