// Entry point of the agent process (an Electron utilityProcess). The first
// argument is the app data folder.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  AnthropicModelClient,
  findGit,
  listFiles,
  readProjectFile,
  OverlappingFoldersError,
  StepLog,
  type ModelClient,
} from "@mane/core";
import {
  toAgentMessageSchema,
  type FromAgentMessage,
  type ToAgentMessage,
} from "@mane/shared";
import { openProject, workingCopyDir } from "./projects.js";

const dataDir = process.argv[2];
if (!dataDir) throw new Error("The app data folder is missing.");
await mkdir(dataDir, { recursive: true });
const log = StepLog.open(join(dataDir, "steps.db"));

// The turns of task 1.12 will use it. The key stays in memory only.
const agent: { model: ModelClient | null } = { model: null };

function send(message: FromAgentMessage): void {
  process.parentPort.postMessage(message);
}

type Request = Exclude<ToAgentMessage, { type: "set-api-key" }>;

async function answer(
  request: Request,
  data: string,
): Promise<FromAgentMessage> {
  const { requestId } = request;
  switch (request.type) {
    case "open-folder": {
      const project = await openProject(data, request.folder, log);
      return { type: "folder-opened", requestId, project };
    }
    case "list-files": {
      const files = await listFiles(workingCopyDir(data, request.sessionId));
      return { type: "files-listed", requestId, files };
    }
    case "read-file": {
      const root = workingCopyDir(data, request.sessionId);
      const file = await readProjectFile(root, request.path);
      return { type: "file-read", requestId, file };
    }
  }
}

const FAILURES = {
  "open-folder": "folder-failed",
  "list-files": "files-failed",
  "read-file": "file-failed",
} as const;

async function reply(request: Request, data: string): Promise<void> {
  try {
    send(await answer(request, data));
  } catch (error) {
    console.error(`The request ${request.type} failed: ${String(error)}`);
    send({
      type: "request-failed",
      requestId: request.requestId,
      error:
        error instanceof OverlappingFoldersError
          ? "folder-overlaps"
          : FAILURES[request.type],
    });
  }
}

process.parentPort.on("message", ({ data }: { data: unknown }) => {
  const message = toAgentMessageSchema.safeParse(data);
  if (!message.success) {
    // The content is not logged: it could hold the API key.
    console.error("Rejected an invalid message from the app.");
    return;
  }
  if (message.data.type === "set-api-key") {
    agent.model = new AnthropicModelClient(message.data.apiKey);
  } else {
    void reply(message.data, dataDir);
  }
});

send({ type: "ready", git: await findGit(dataDir) });
