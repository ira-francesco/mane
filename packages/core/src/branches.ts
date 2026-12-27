import type { Step } from "@mane/shared";
import type { SnapshotRepository } from "./snapshot-repo.js";
import type { StepLog } from "./step-log.js";
import { decodeText } from "./tools/tool.js";

/** A path in the tree of the steps, from a first step to a last one. */
export interface Branch {
  tip: Step;
  /** The steps that succeeded, from the root to the tip. */
  path: Step[];
  /** Where it was started again from an earlier step, or its first step. */
  origin: Step;
}

/**
 * The branches of a session, in the order they were born: one for each step
 * that succeeded and that nothing that succeeded goes on from.
 */
export function listBranches(
  log: Pick<StepLog, "listSteps">,
  sessionId: string,
): Branch[] {
  const steps = log.listSteps(sessionId);
  const byId = new Map(steps.map((step) => [step.id, step]));
  const done = steps.filter((step) => step.status === "done");
  const parents = new Set(done.map((step) => step.parentId));
  const born = (branch: Branch) => steps.indexOf(branch.origin);

  return done
    .filter((tip) => !parents.has(tip.id))
    .map((tip) => {
      const path: Step[] = [];
      let step: Step | undefined = tip;
      while (step) {
        path.unshift(step);
        step = step.parentId === null ? undefined : byId.get(step.parentId);
      }
      const origin = path.findLast((one) => one.restoreTo !== null) ?? path[0];
      return { tip, path, origin: origin ?? tip };
    })
    .sort((a, b) => born(a) - born(b));
}

interface OfBranch {
  log: StepLog;
  snapshots: Pick<
    SnapshotRepository,
    "save" | "restore" | "changes" | "readAt"
  >;
  sessionId: string;
  /** The last step of the other branch. */
  tipId: string;
}

/** The other branch, and its files as they were left. */
function otherBranch({ log, sessionId, tipId }: OfBranch) {
  const head = log.headStep(sessionId);
  const branch = listBranches(log, sessionId).find(
    ({ tip }) => tip.id === tipId,
  );
  if (!head || !branch || head.id === tipId) throw new Error("Unknown branch");
  const saved = log.savedBranch(tipId);
  const files = saved?.files ?? branch.tip.filesAfter;
  if (files === null) throw new Error("The branch has no files");
  return { head, files, notices: saved?.notices ?? [] };
}

/**
 * Makes another branch the active one: its files come back as they were left,
 * and the conversation goes on from its tip. What is left is saved first.
 * `notices` are those still to tell on the active branch; the ones of the other
 * are returned.
 */
export async function switchBranch(
  options: OfBranch & { notices: readonly string[] },
): Promise<string[]> {
  const { log, snapshots, sessionId, tipId, notices } = options;
  const { head, files, notices: theirs } = otherBranch(options);
  const current = await snapshots.save();
  log.saveBranch(head.id, current, notices);
  try {
    await snapshots.restore(files);
    log.setHead(sessionId, tipId);
  } catch (error) {
    await snapshots.restore(current);
    throw error;
  }
  return theirs;
}

export interface BranchDifference {
  path: string;
  /** `null` if the branch does not have the file. */
  current: string | null;
  other: string | null;
  /** Not text: the contents are not given. */
  binary: boolean;
}

/** The files that are not the same on the active branch and on another one. */
export async function compareBranch(
  options: OfBranch,
): Promise<BranchDifference[]> {
  const { snapshots } = options;
  const { files } = otherBranch(options);
  const current = await snapshots.save();
  const differences: BranchDifference[] = [];
  for (const { path, inFrom, inTo } of await snapshots.changes(
    current,
    files,
  )) {
    const [left, right] = await Promise.all(
      [inFrom ? current : null, inTo ? files : null].map(async (hash) =>
        hash === null ? null : decodeText(await snapshots.readAt(hash, path)),
      ),
    );
    const binary = (inFrom && left === null) || (inTo && right === null);
    differences.push({
      path,
      current: binary ? null : (left ?? null),
      other: binary ? null : (right ?? null),
      binary,
    });
  }
  return differences;
}
