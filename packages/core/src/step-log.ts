import { randomUUID } from "node:crypto";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import {
  editSchema,
  sessionSchema,
  stepSchema,
  type ContextItem,
  type Edit,
  type Session,
  type Step,
  type StepStatus,
  type Usage,
} from "@mane/shared";

const SCHEMA_VERSION = 1;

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
}

export interface StepResult {
  status: Exclude<StepStatus, "pending">;
  response: unknown;
  usage: Usage | null;
  newItems: ContextItem[];
  filesAfter: string | null;
  edits: Pick<Edit, "path" | "before" | "after">[];
}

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

/** Sessions, steps and edits in SQLite. A step is written once and closed once. */
export class StepLog {
  private constructor(private readonly db: DatabaseSync) {}

  static open(file: string): StepLog {
    const db = new DatabaseSync(file);
    try {
      // Without it, `INSERT OR REPLACE` would delete rows without firing triggers.
      db.exec("PRAGMA recursive_triggers = ON");
      const log = new StepLog(db);
      const version = db.prepare("PRAGMA user_version").get()?.user_version;
      if (version === 0) {
        log.transaction(() => {
          db.exec(SCHEMA);
          db.exec(`PRAGMA user_version = ${String(SCHEMA_VERSION)}`);
        });
      } else if (version !== SCHEMA_VERSION) {
        throw new Error(`Unknown step log version: ${String(version)}`);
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
      .prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?)")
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
           (id, session_id, parent_id, created_at, status, items, request, files_before)
         VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)`,
      )
      .run(
        id,
        input.sessionId,
        input.parentId,
        new Date().toISOString(),
        JSON.stringify(items),
        JSON.stringify(input.request),
        input.filesBefore,
      );
    return this.requireStep(id);
  }

  /** Closes a pending step and saves its edits, all together or not at all. */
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
      return this.requireStep(id);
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

  /** Where the conversation continues from: the newest step that succeeded. */
  lastDoneStep(sessionId: string): Step | null {
    const row = this.db
      .prepare(
        "SELECT * FROM steps WHERE session_id = ? AND status = 'done' ORDER BY rowid DESC LIMIT 1",
      )
      .get(sessionId);
    return row ? toStep(row) : null;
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

  /** Dollars spent by one session, or by every session since a moment. */
  totalCost(filter: { sessionId: string } | { since: Date }): number {
    const [condition, value] =
      "sessionId" in filter
        ? ["session_id = ?", filter.sessionId]
        : ["created_at >= ?", filter.since.toISOString()];
    const row = this.db
      .prepare(
        `SELECT TOTAL(json_extract(usage, '$.costUsd')) AS cost FROM steps WHERE ${condition}`,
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

  /** The edits of one file on the branch that ends with a step, oldest first. */
  listFileEdits(stepId: string, path: string): Edit[] {
    return this.db
      .prepare(
        `WITH RECURSIVE branch (id, parent_id, depth) AS (
           SELECT id, parent_id, 0 FROM steps WHERE id = ?
           UNION ALL
           SELECT steps.id, steps.parent_id, depth + 1
           FROM steps JOIN branch ON steps.id = branch.parent_id
         )
         SELECT edits.* FROM edits JOIN branch ON edits.step_id = branch.id
         WHERE edits.path = ? ORDER BY branch.depth DESC, edits.rowid`,
      )
      .all(stepId, path)
      .map(toEdit);
  }

  private requireStep(id: string): Step {
    const step = this.getStep(id);
    if (!step) throw new Error(`Unknown step: ${id}`);
    return step;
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
