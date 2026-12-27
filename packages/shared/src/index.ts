/** Display name of the app. Use this constant instead of hard-coding the name. */
export const APP_NAME = "Mane";

export {
  contextItemSchema,
  editSchema,
  isBlank,
  ITEM_CONTROLS,
  itemChangeSchema,
  lineOriginSchema,
  sessionSchema,
  stepSchema,
  stepStatusSchema,
  usageSchema,
  type ContextItem,
  type Edit,
  type ItemChange,
  type LineOrigin,
  type Session,
  type Step,
  type StepStatus,
  type Usage,
} from "./step.js";
export * from "./bridge.js";
export * from "./agent-messages.js";
export * from "./recording.js";
