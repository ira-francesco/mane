/** Display name of the app. Use this constant instead of hard-coding the name. */
export const APP_NAME = "Mane";

export {
  contextItemSchema,
  editSchema,
  sessionSchema,
  stepSchema,
  stepStatusSchema,
  usageSchema,
  type ContextItem,
  type Edit,
  type Session,
  type Step,
  type StepStatus,
  type Usage,
} from "./step.js";
export {
  agentMessageSchema,
  agentStatusSchema,
  IPC,
  noArgumentsSchema,
  type AgentMessage,
  type AgentStatus,
  type AppBridge,
  type PreloadApi,
} from "./bridge.js";
