// Shapes of the step log, shared by the agent and the window.
// See docs/architettura.md.
import * as z from "zod";

export const contextItemSchema = z.strictObject({
  /** Stable across steps. Reading a file again makes a new item. */
  id: z.string().min(1),
  kind: z.enum([
    "instruction",
    "user",
    "assistant",
    "file",
    "search",
    "edit",
    "tool-error",
  ]),
  /** Path, query or name of the instruction. */
  source: z.string(),
  /** The first step whose request holds it; `null` if not sent yet. */
  enteredAtStep: z.string().nullable(),
  /** Text, or the original blocks for assistant messages. */
  content: z.unknown(),
  /** Links a tool result to its call. */
  toolUseId: z.string().optional(),
  state: z.enum(["on", "off", "edited"]),
  editedText: z.string().optional(),
});

/**
 * What the user may do to an item before starting again from a step. A tool
 * call must keep its answer and the words of the model stay its own.
 */
export const ITEM_CONTROLS: Readonly<
  Record<
    z.output<typeof contextItemSchema>["kind"],
    { canTurnOff: boolean; canEdit: boolean }
  >
> = {
  instruction: { canTurnOff: true, canEdit: true },
  user: { canTurnOff: false, canEdit: true },
  // Not edited: the agent could read the real file again and find another text.
  file: { canTurnOff: true, canEdit: false },
  search: { canTurnOff: true, canEdit: false },
  assistant: { canTurnOff: false, canEdit: false },
  edit: { canTurnOff: false, canEdit: false },
  "tool-error": { canTurnOff: false, canEdit: false },
};

/** The API refuses an empty text. */
export const isBlank = (text: string): boolean => text.trim() === "";

export const itemChangeSchema = z.discriminatedUnion("state", [
  z.strictObject({
    itemId: z.string().min(1).max(64),
    /** `on` gives back the original text of an item sent without it. */
    state: z.enum(["on", "off"]),
  }),
  z.strictObject({
    itemId: z.string().min(1).max(64),
    state: z.literal("edited"),
    text: z
      .string()
      .max(100_000)
      .refine((text) => !isBlank(text)),
  }),
]);

export const stepStatusSchema = z.enum([
  "pending",
  "done",
  "failed",
  "cancelled",
]);

export const usageSchema = z.strictObject({
  inputTokens: z.int().nonnegative(),
  outputTokens: z.int().nonnegative(),
  costUsd: z.number().nonnegative(),
});

export const sessionSchema = z.strictObject({
  id: z.string().min(1),
  folder: z.string().min(1),
  model: z.string().min(1),
  params: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});

export const stepSchema = z.strictObject({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  parentId: z.string().nullable(),
  createdAt: z.string(),
  status: stepStatusSchema,
  items: z.array(contextItemSchema),
  /** Exact JSON body sent to the model, without headers. */
  request: z.unknown(),
  response: z.unknown(),
  usage: usageSchema.nullable(),
  /** What the step produced: the answer of the model and the tool results. */
  newItems: z.array(contextItemSchema),
  /** Snapshot of the files before the step ran. */
  filesBefore: z.string().min(1),
  /**
   * Only for a step that starts again from an earlier one: the files as they
   * were until then. They come back if the step does not succeed.
   */
  restoreTo: z.string().min(1).nullable(),
  filesAfter: z.string().nullable(),
});

export const editSchema = z.strictObject({
  id: z.string().min(1),
  stepId: z.string().min(1),
  path: z.string().min(1),
  /** `null` for a new file. */
  before: z.string().nullable(),
  after: z.string(),
});

/** Who wrote a line of a file. Computed from the edits, never saved. */
export const lineOriginSchema = z.strictObject({
  /** The step that wrote the line, or `null` if the agent never did. */
  stepId: z.string().nullable(),
  /** The last step that moved the line without changing it. */
  movedAtStep: z.string().nullable(),
  /** True if the user changed the line after that, or added it. */
  editedByUser: z.boolean(),
});

/** What the user calls a mistake: code that has, or has not, a text. */
export const mistakeRuleSchema = z.strictObject({
  text: z
    .string()
    .max(10_000)
    .refine((text) => !isBlank(text), "The rule has no text"),
  mistakeIf: z.enum(["present", "missing"]),
});

export const outcomeSchema = z.enum([
  "mistake",
  "no-mistake",
  /** The answer holds no code to look at, or it was cut off. */
  "unusable",
]);

/** `with` is the request of the step as it was, `without` has the item off. */
export const groupSchema = z.enum(["with", "without"]);

export const verdictSchema = z.enum([
  "probable-cause",
  /** Too few mistakes even with the item: there is nothing to explain. */
  "not-repeated",
  "inconclusive",
]);

/** One item put to the test. It is not a step: nothing goes on from it. */
export const comparisonSchema = z.strictObject({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  stepId: z.string().min(1),
  itemId: z.string().min(1),
  createdAt: z.string(),
  rule: mistakeRuleSchema,
  /** Exact JSON bodies: every trial of a group sends the same one. */
  requests: z.strictObject({ with: z.unknown(), without: z.unknown() }),
  status: stepStatusSchema,
  /** Only if `done`. */
  verdict: verdictSchema.nullable(),
});

/**
 * An answer that only asked to read, before the one that counts. What it asked
 * for is given to the model, and the trial goes on.
 */
export const readingSchema = z.strictObject({
  id: z.string().min(1),
  comparisonId: z.string().min(1),
  /** The trial it belongs to, saved later or never if the comparison stops. */
  trialId: z.string().min(1),
  createdAt: z.string(),
  group: groupSchema,
  /** From 1, in the order of the trial. */
  position: z.int().positive(),
  response: z.unknown(),
  usage: usageSchema,
  /** Exact JSON body sent after it; `null` if nothing was. */
  nextRequest: z.unknown(),
});

/** One repetition of a comparison, with the answer that counts. */
export const trialSchema = z.strictObject({
  id: z.string().min(1),
  comparisonId: z.string().min(1),
  createdAt: z.string(),
  group: groupSchema,
  response: z.unknown(),
  usage: usageSchema,
  outcome: outcomeSchema,
});

export type MistakeRule = z.output<typeof mistakeRuleSchema>;
export type Outcome = z.output<typeof outcomeSchema>;
export type Group = z.output<typeof groupSchema>;
export type Verdict = z.output<typeof verdictSchema>;
export type Comparison = z.output<typeof comparisonSchema>;
export type Trial = z.output<typeof trialSchema>;
export type Reading = z.output<typeof readingSchema>;
export type LineOrigin = z.output<typeof lineOriginSchema>;
export type ItemChange = z.output<typeof itemChangeSchema>;
export type ContextItem = z.output<typeof contextItemSchema>;
export type StepStatus = z.output<typeof stepStatusSchema>;
export type Usage = z.output<typeof usageSchema>;
export type Session = z.output<typeof sessionSchema>;
export type Step = z.output<typeof stepSchema>;
export type Edit = z.output<typeof editSchema>;
