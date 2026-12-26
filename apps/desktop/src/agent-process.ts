// Entry point of the agent process (an Electron utilityProcess). The first
// argument is the app data folder.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  AnthropicModelClient,
  findGit,
  OverlappingFoldersError,
  StepLog,
  type ModelClient,
} from "@mane/core";
import { toAgentMessageSchema, type FromAgentMessage } from "@mane/shared";
import { openProject } from "./projects.js";

const dataDir = process.argv[2];
if (!dataDir) throw new Error("The app data folder is missing.");
await mkdir(dataDir, { recursive: true });
const log = StepLog.open(join(dataDir, "steps.db"));

// The turns of task 1.12 will use it. The key stays in memory only.
const agent: { model: ModelClient | null } = { model: null };

function send(message: FromAgentMessage): void {
  process.parentPort.postMessage(message);
}

async function open(requestId: string, folder: string, data: string) {
  try {
    const { project } = await openProject(data, folder, log);
    send({ type: "folder-opened", requestId, project });
  } catch (error) {
    console.error(`Cannot open the folder: ${String(error)}`);
    send({
      type: "folder-failed",
      requestId,
      error:
        error instanceof OverlappingFoldersError
          ? "folder-overlaps"
          : "folder-failed",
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
  switch (message.data.type) {
    case "set-api-key":
      agent.model = new AnthropicModelClient(message.data.apiKey);
      break;
    case "open-folder":
      void open(message.data.requestId, message.data.folder, dataDir);
      break;
  }
});

send({ type: "ready", git: await findGit(dataDir) });
