// Agent loop, tools and step log live here (tasks 1.2-1.7).
// This package must never import Electron or Angular.
export { resolveInside, UnsafePathError } from "./safe-path.js";
export {
  createWorkingCopy,
  MAX_FILE_BYTES,
  OverlappingFoldersError,
  type SkipReason,
  type WorkingCopyReport,
} from "./working-copy.js";
export {
  findGit,
  GitNotFoundError,
  SnapshotRepository,
  type SnapshotRepositoryOptions,
} from "./snapshot-repo.js";
export {
  executeTool,
  toolDefinitions,
  type FileEdit,
  type ToolDefinition,
  type ToolResult,
} from "./tools/index.js";
export {
  applyChanges,
  describeContext,
  previewRequest,
  type ItemPart,
  type RequestParts,
} from "./context.js";
export {
  estimateComparison,
  MOST_REQUESTS,
  noCounts,
  REPEATS,
  RuleNotMetError,
  runComparison,
  SpendingLimitError,
  wroteCode,
  type ComparisonOptions,
  type ComparisonResult,
  type Counts,
} from "./comparison.js";
export {
  compareBranch,
  listBranches,
  switchBranch,
  type Branch,
  type BranchDifference,
} from "./branches.js";
export { lineOrigins } from "./line-origins.js";
export { recoverInterruptedSteps } from "./recovery.js";
export {
  StepLog,
  type NewComparison,
  type NewReading,
  type NewSession,
  type NewStep,
  type NewTrial,
  type StepResult,
} from "./step-log.js";
export {
  buildRequest,
  type RequestParams,
  type RequestPath,
} from "./model/build-request.js";
export { MAX_TOKENS, MODEL } from "./model/config.js";
export { FakeModelClient } from "./model/fake-model-client.js";
export {
  contentBlockSchema,
  parseModelResponse,
  type ContentBlock,
  type MessageRequest,
  type ModelClient,
  type ModelResponse,
} from "./model/model-client.js";
export { messagesKey } from "./record-test.js";
export {
  createAgentSession,
  MAX_STEPS,
  restartTurn,
  runTurn,
  type RestartOptions,
  type TurnOptions,
  type TurnResult,
} from "./agent/run-turn.js";
export { SPENDING_LIMITS, type SpendingLimits } from "./model/config.js";
export {
  AnthropicModelClient,
  ModelError,
  type AnthropicClientOptions,
  type KeyCheck,
} from "./model/anthropic-client.js";
export {
  FileChangedError,
  listFiles,
  readProjectFile,
  writeProjectFile,
  type FileContent,
} from "./project-files.js";
export {
  acceptBlock,
  acceptFile,
  BlockNotFoundError,
  ConflictError,
  listChanges,
  rejectBlock,
  useOriginal,
  type ChangeBlock,
  type Decision,
  type FileChange,
  type ReviewFolders,
} from "./review.js";
