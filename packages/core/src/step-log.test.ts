import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ContextItem } from "@mane/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recoverInterruptedSteps } from "./recovery.js";
import { SnapshotRepository } from "./snapshot-repo.js";
import { StepLog, type NewStep, type StepResult } from "./step-log.js";
import { makeTempDir, removeDir, writeFiles } from "./test-helpers.js";

let base: string;
let file: string;
let log: StepLog;
let sessionId: string;

beforeEach(async () => {
  base = await makeTempDir();
  file = join(base, "steps.db");
  log = StepLog.open(file);
  sessionId = log.createSession({
    folder: base,
    model: "model",
    params: { max_tokens: 10 },
  }).id;
});

afterEach(async () => {
  log.close();
  await removeDir(base);
});

const item: ContextItem = {
  id: "item-1",
  kind: "user",
  source: "message",
  enteredAtStep: null,
  content: "Fix the bug",
  state: "on",
};

const request = {
  model: "model",
  messages: [{ role: "user", content: "è\r\n\u2028 😀" }],
};

const newStep = (overrides: Partial<NewStep> = {}): NewStep => ({
  sessionId,
  parentId: null,
  items: [item],
  request,
  filesBefore: "a".repeat(40),
  ...overrides,
});

const done: StepResult = {
  status: "done",
  response: { stop_reason: "end_turn" },
  usage: { inputTokens: 10, outputTokens: 2, costUsd: 0.001 },
  newItems: [{ ...item, id: "item-2", kind: "assistant", content: [] }],
  filesAfter: "b".repeat(40),
  edits: [
    { path: "new.ts", before: null, after: "new" },
    { path: "a.ts", before: "old", after: "changed" },
  ],
};

/** Runs SQL on the database from outside, as buggy code would. */
function sql(statement: string): void {
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA recursive_triggers = ON");
    db.exec(statement);
  } finally {
    db.close();
  }
}

describe("StepLog", () => {
  it("saves a pending step and closes it with its edits", () => {
    const pending = log.createStep(newStep());

    expect(pending).toMatchObject({
      ...newStep(),
      // Sent for the first time here.
      items: [{ ...item, enteredAtStep: pending.id }],
      status: "pending",
      response: null,
    });

    const closed = log.completeStep(pending.id, done);

    const { edits, ...result } = done;
    expect(closed).toEqual({ ...pending, ...result });
    expect(log.listEdits(pending.id)).toMatchObject(edits);
  });

  // Invariant 1: the saved request is identical to the one sent.
  it("gives back the request with exactly the saved text", () => {
    const step = log.createStep(newStep());

    const db = new DatabaseSync(file);
    const saved = db.prepare("SELECT request FROM steps").get()?.request;
    db.close();

    expect(saved).toBe(JSON.stringify(request));
    expect(JSON.stringify(step.request)).toBe(saved);
  });

  it("keeps everything after closing and reopening", () => {
    const step = log.createStep(newStep());
    log.completeStep(step.id, done);
    log.close();
    log = StepLog.open(file);

    expect(log.listSteps(sessionId)).toHaveLength(1);
    expect(log.listEdits(step.id)).toHaveLength(2);
  });

  // Invariant 2: saved steps are never changed or deleted.
  it("lists the sessions with a step left open", () => {
    expect(log.pendingSessionIds()).toEqual([]);
    const step = log.createStep(newStep());
    expect(log.pendingSessionIds()).toEqual([sessionId]);
    log.completeStep(step.id, done);
    expect(log.pendingSessionIds()).toEqual([]);
  });

  describe("saved steps", () => {
    it.each(["done", "failed", "cancelled"] as const)(
      "cannot close a %s step again",
      (status) => {
        const step = log.createStep(newStep());
        const closed = log.completeStep(step.id, {
          ...done,
          status,
          edits: [],
        });

        expect(() => log.completeStep(step.id, done)).toThrow("closed step");
        expect(log.getStep(step.id)).toEqual(closed);
        expect(log.listEdits(step.id)).toEqual([]);
      },
    );

    it.each([
      "UPDATE steps SET status = 'pending'",
      "UPDATE steps SET response = '{}'",
      "DELETE FROM steps",
      "INSERT OR REPLACE INTO steps SELECT * FROM steps",
      "UPDATE edits SET after = 'x'",
      "DELETE FROM edits",
      "INSERT INTO edits SELECT 'x', step_id, path, before, after FROM edits LIMIT 1",
      "DELETE FROM sessions",
    ])("are protected by the database: %s", (statement) => {
      log.completeStep(log.createStep(newStep()).id, done);

      expect(() => {
        sql(statement);
      }).toThrow();
      expect(log.listSteps(sessionId)).toMatchObject([{ status: "done" }]);
      expect(log.listEdits(log.listSteps(sessionId)[0]?.id ?? "")).toHaveLength(
        2,
      );
    });

    it.each([
      "request = '{}'",
      "items = '[]'",
      "files_before = 'x'",
      "parent_id = id",
    ])("cannot change what was sent, even while pending: %s", (assignment) => {
      const step = log.createStep(newStep());

      expect(() => {
        sql(`UPDATE steps SET ${assignment}`);
      }).toThrow("What was sent");
      expect(log.getStep(step.id)).toEqual(step);
    });
  });

  it("saves nothing if closing fails half way", () => {
    const step = log.createStep(newStep());
    const invalid = {
      ...done,
      edits: [...done.edits, { path: "x", before: null, after: null }],
    };

    expect(() =>
      log.completeStep(step.id, invalid as unknown as StepResult),
    ).toThrow();
    expect(log.getStep(step.id)).toEqual(step);
    expect(log.listEdits(step.id)).toEqual([]);
  });

  it("allows one pending step per session", () => {
    log.createStep(newStep());
    const other = log.createSession({
      folder: base,
      model: "model",
      params: {},
    });

    expect(() => log.createStep(newStep())).toThrow("UNIQUE");
    expect(log.createStep(newStep({ sessionId: other.id })).status).toBe(
      "pending",
    );
  });

  it("accepts as parent only a step of the same session", () => {
    const parent = log.completeStep(log.createStep(newStep()).id, done);
    const other = log.createSession({
      folder: base,
      model: "model",
      params: {},
    });

    expect(() => log.createStep(newStep({ parentId: "missing" }))).toThrow(
      "FOREIGN KEY",
    );
    expect(() =>
      log.createStep(newStep({ sessionId: other.id, parentId: parent.id })),
    ).toThrow("FOREIGN KEY");
    expect(log.createStep(newStep({ parentId: parent.id })).parentId).toBe(
      parent.id,
    );
  });

  it("goes on from the last step that succeeded on the active branch", () => {
    expect(log.headStep(sessionId)).toBeNull();
    const first = log.completeStep(log.createStep(newStep()).id, done);
    const failed = log.createStep(newStep({ parentId: first.id }));
    log.completeStep(failed.id, { ...done, status: "failed", edits: [] });
    expect(log.headStep(sessionId)).toEqual(first);
    // A sibling of the first step: a new branch.
    const other = log.completeStep(log.createStep(newStep()).id, done);
    expect(log.headStep(sessionId)).toEqual(other);
  });

  it("knows what was accepted after a step, on any branch", () => {
    const add = (parentId: string | null) =>
      log.completeStep(log.createStep(newStep({ parentId })).id, done);
    const first = add(null);
    const second = add(first.id);
    expect(log.hasAcceptedAfter(first.id)).toBe(false);
    log.addAcceptance(sessionId, "a.ts");
    const third = add(second.id);
    expect(log.hasAcceptedAfter(first.id)).toBe(true);
    expect(log.hasAcceptedAfter(second.id)).toBe(true);
    // Its files already had it.
    expect(log.hasAcceptedAfter(third.id)).toBe(false);
    const sibling = add(first.id);
    expect(log.hasAcceptedAfter(sibling.id)).toBe(true);
  });

  it("brings an older database up to date without losing steps", () => {
    const step = log.completeStep(log.createStep(newStep()).id, done);
    log.close();
    sql(`
      DROP TABLE readings;
      DROP TABLE trials;
      DROP TABLE comparisons;
      DROP TABLE user_edits;
      DROP TABLE left_branches;
      DROP TABLE acceptances;
      DROP TRIGGER sent_data_is_final;
      ALTER TABLE steps DROP COLUMN restore_to;
      ALTER TABLE sessions DROP COLUMN head;
      CREATE TRIGGER sent_data_is_final BEFORE UPDATE OF items ON steps
      BEGIN SELECT RAISE (ABORT, 'What was sent cannot change'); END;
      PRAGMA user_version = 1;
    `);
    log = StepLog.open(file);
    expect(log.headStep(sessionId)).toEqual(step);
    expect(log.listComparisons(sessionId)).toEqual([]);
  });

  it("adds comparisons to a database that lacks only them", () => {
    const step = log.completeStep(log.createStep(newStep()).id, done);
    log.addUserEdit(sessionId, "a.ts", "x", "y");
    const revisions = log.listFileRevisions(sessionId, step.id, "a.ts");
    log.close();
    sql(`
      DROP TABLE readings;
      DROP TABLE trials;
      DROP TABLE comparisons;
      PRAGMA user_version = 4;
    `);
    log = StepLog.open(file);
    expect(log.listSteps(sessionId)).toEqual([step]);
    expect(log.listFileRevisions(sessionId, step.id, "a.ts")).toEqual(
      revisions,
    );
    expect(log.totalCost({ sessionId })).toBeCloseTo(0.001, 10);
  });

  describe("saved comparisons", () => {
    const start = () => {
      const step = log.completeStep(log.createStep(newStep()).id, done);
      const { id } = log.createComparison({
        sessionId,
        stepId: step.id,
        itemId: "item-1",
        rule: { text: "x", mistakeIf: "present" },
        requests: { with: request, without: request },
      });
      const trial = {
        comparisonId: id,
        group: "with",
        response: {},
        usage: { inputTokens: 1, outputTokens: 1, costUsd: 1 },
        outcome: "mistake",
      } as const;
      log.addTrial(trial);
      const reading = {
        comparisonId: id,
        trialId: "trial-2",
        group: "without",
        position: 1,
        response: { b: 1, a: 2 },
        usage: { inputTokens: 1, outputTokens: 1, costUsd: 2 },
      } as const;
      return { id, trial, reading };
    };

    it("are kept when readings are added to the database", () => {
      const { id } = start();
      const before = [log.listComparisons(sessionId), log.listTrials(id)];
      log.close();
      sql("DROP TABLE readings; PRAGMA user_version = 5;");
      log = StepLog.open(file);
      expect([log.listComparisons(sessionId), log.listTrials(id)]).toEqual(
        before,
      );
      expect(log.listReadings(id)).toEqual([]);
    });

    it("have the readings of a trial, with what was sent after each", () => {
      const { id, reading } = start();
      const spent = log.totalCost({ sessionId });
      const first = log.addReading(reading);
      expect(first).toMatchObject({ ...reading, nextRequest: null });
      expect(log.totalCost({ sessionId })).toBeCloseTo(spent + 2, 10);
      expect(log.totalCost({ since: new Date(0) })).toBeCloseTo(spent + 2, 10);
      // The same text, whatever the order of the keys.
      const next = { z: 1, a: [{ y: 1, b: 2 }] };
      expect(JSON.stringify(log.addNextRequest(first.id, next))).toBe(
        JSON.stringify(next),
      );
      expect(log.listReadings(id)).toEqual([{ ...first, nextRequest: next }]);
      expect(() => log.addNextRequest(first.id, {})).toThrow("cannot change");
      expect(() => log.addNextRequest("missing", {})).toThrow("Unknown");
      expect(() => log.addReading(reading)).toThrow("UNIQUE");

      const second = log.addReading({ ...reading, position: 2 });
      log.completeComparison(id, { status: "cancelled" });
      expect(() => log.addNextRequest(second.id, {})).toThrow("cannot change");
      expect(() => log.addReading({ ...reading, position: 3 })).toThrow(
        "closed comparison",
      );
    });

    it("cannot change once closed", () => {
      const { id, trial } = start();
      log.completeComparison(id, { status: "failed" });
      const closed = "closed comparison";
      expect(() => log.addTrial(trial)).toThrow(closed);
      expect(() =>
        log.completeComparison(id, { status: "done", verdict: "inconclusive" }),
      ).toThrow(closed);
      expect(() =>
        log.completeComparison("missing", { status: "failed" }),
      ).toThrow("Unknown comparison");
    });

    it.each([
      "UPDATE comparisons SET request_with = '{}'",
      "UPDATE comparisons SET rule = '{}'",
      "UPDATE comparisons SET status = 'done'",
      "DELETE FROM trials",
      "UPDATE trials SET outcome = 'no-mistake'",
      "INSERT OR REPLACE INTO trials SELECT * FROM trials",
      "DELETE FROM readings",
      "UPDATE readings SET response = '{}'",
      "UPDATE readings SET next_request = '{}'",
      "INSERT OR REPLACE INTO readings SELECT * FROM readings",
      "DELETE FROM trials; DELETE FROM comparisons",
      "INSERT OR REPLACE INTO comparisons SELECT * FROM comparisons",
    ])("are protected by the database, even while open: %s", (statement) => {
      const { id, reading } = start();
      log.addNextRequest(log.addReading(reading).id, { sent: true });
      const all = () => [
        log.listComparisons(sessionId),
        log.listTrials(id),
        log.listReadings(id),
      ];
      const before = all();
      expect(() => {
        sql(statement);
      }).toThrow();
      expect(all()).toEqual(before);
    });
  });

  it("rejects an unknown step or database version", () => {
    expect(() => log.completeStep("missing", { ...done, edits: [] })).toThrow(
      "Unknown step",
    );
    expect(log.getStep("missing")).toBeNull();

    sql("PRAGMA user_version = 99");
    expect(() => StepLog.open(file)).toThrow("version");
  });
});

describe("recoverInterruptedSteps", { timeout: 30_000 }, () => {
  it("restores the files and fails the pending step after a restart", async () => {
    const workTree = join(base, "copy");
    await mkdir(workTree);
    await writeFiles(workTree, { "a.ts": "before\r\n" });
    const options = { dataDir: join(base, "data"), workTree };
    const filesBefore = await (await SnapshotRepository.open(options)).save();
    const step = log.createStep(newStep({ filesBefore }));

    // The app stops while the tools are changing files.
    await writeFiles(workTree, { "a.ts": "half done", "new.ts": "new" });
    log.close();
    log = StepLog.open(file);
    const snapshots = await SnapshotRepository.open(options);
    const recovered = await recoverInterruptedSteps(log, sessionId, snapshots);

    expect(recovered).toMatchObject([
      { id: step.id, status: "failed", request },
    ]);
    expect(await readFile(join(workTree, "a.ts"), "utf8")).toBe("before\r\n");
    await expect(rm(join(workTree, "new.ts"))).rejects.toThrow("ENOENT");
    await expect(
      recoverInterruptedSteps(log, sessionId, snapshots),
    ).resolves.toEqual([]);
  });

  it("leaves the step pending if the files cannot be restored", async () => {
    log.createStep(newStep());
    const snapshots = {
      restore: () => Promise.reject(new Error("disk error")),
    };

    await expect(
      recoverInterruptedSteps(log, sessionId, snapshots),
    ).rejects.toThrow("disk error");
    expect(log.listSteps(sessionId)).toMatchObject([{ status: "pending" }]);
  });
});
