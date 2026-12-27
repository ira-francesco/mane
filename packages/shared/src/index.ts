/** Display name of the app. Use this constant instead of hard-coding the name. */
export const APP_NAME = "Mane";

export {
  comparisonSchema,
  contextItemSchema,
  editSchema,
  groupSchema,
  isBlank,
  ITEM_CONTROLS,
  itemChangeSchema,
  lineOriginSchema,
  mistakeRuleSchema,
  outcomeSchema,
  readingSchema,
  sessionSchema,
  stepSchema,
  stepStatusSchema,
  trialSchema,
  usageSchema,
  verdictSchema,
  type Comparison,
  type ContextItem,
  type Edit,
  type Group,
  type ItemChange,
  type LineOrigin,
  type MistakeRule,
  type Outcome,
  type Reading,
  type Session,
  type Step,
  type StepStatus,
  type Trial,
  type Usage,
  type Verdict,
} from "./step.js";
export * from "./bridge.js";
export * from "./agent-messages.js";
export * from "./recording.js";
