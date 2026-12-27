import type { Step } from "@mane/shared";
import type { SnapshotRepository } from "./snapshot-repo.js";
import type { StepLog } from "./step-log.js";

/**
 * Closes the steps left `pending` by a sudden stop: the files go back to how
 * they were before the step, or before starting again from an earlier one, then the step becomes `failed`. In this order, a
 * second stop half way leaves the step pending and it is all done again.
 * `snapshots` must be the repository of the same session.
 */
export async function recoverInterruptedSteps(
  log: StepLog,
  sessionId: string,
  snapshots: Pick<SnapshotRepository, "restore">,
): Promise<Step[]> {
  const recovered: Step[] = [];
  for (const step of log.listSteps(sessionId)) {
    if (step.status !== "pending") continue;
    await snapshots.restore(step.restoreTo ?? step.filesBefore);
    recovered.push(
      log.completeStep(step.id, {
        status: "failed",
        response: null,
        usage: null,
        newItems: [],
        filesAfter: null,
        edits: [],
      }),
    );
  }
  return recovered;
}
