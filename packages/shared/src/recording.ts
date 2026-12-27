import * as z from "zod";
import {
  appStateSchema,
  branchDifferenceSchema,
  changeListSchema,
  itemChangesSchema,
  itemTestSchema,
  readableFileSchema,
  stepContextSchema,
  stepIdSchema,
} from "./bridge.js";

/** What the window can be shown at one moment of a recorded session. */
export const recordedViewSchema = z.strictObject({
  state: appStateSchema,
  /** The whole working copy, by path. */
  files: z.record(z.string(), readableFileSchema),
  changes: changeListSchema,
});
export type RecordedView = z.infer<typeof recordedViewSchema>;

/**
 * A session made by the real app, with a branch that the user can start again
 * by themselves. Written by `scripts/record-session.mjs`, never by hand.
 */
export const recordingSchema = z.strictObject({
  /** At the beginning: one branch, its turn ended. */
  first: recordedViewSchema,
  /** The only way of starting again that was recorded. */
  restart: z.strictObject({
    stepId: stepIdSchema,
    changes: itemChangesSchema.min(1),
    /** The request it would send. */
    preview: z.unknown(),
  }),
  /** The second branch as it grows. The last one is the branch at its end. */
  growing: z.array(recordedViewSchema).min(1),
  /** The first branch again, once the second is there. */
  firstAgain: recordedViewSchema,
  /** What the model was given, by step. */
  contexts: z.record(z.string(), stepContextSchema),
  /** From the other branch to the one with this id. */
  comparisons: z.record(z.string(), z.array(branchDifferenceSchema)),
  /**
   * The item left out by `restart`, put to the test: one entry for each change
   * of its counts, the last one with the outcome. Empty if it was not recorded.
   */
  testing: z.array(itemTestSchema),
});
export type Recording = z.infer<typeof recordingSchema>;
