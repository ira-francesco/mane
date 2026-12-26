import type { AgentStatus, CommandError } from "@mane/shared";

/** Every text of the interface. */
export const STRINGS = {
  agentStatus: {
    starting: "Starting the agent…",
    running: "The agent is running.",
    crashed: "The agent stopped unexpectedly.",
  } satisfies Record<AgentStatus, string>,
  restartAgent: "Restart agent",
  gitMissing:
    "Git was not found. Install it from https://git-scm.com, then close the app and open it again.",
  apiKeyLabel: "Anthropic API key",
  saveApiKey: "Save key",
  replaceApiKey: "Replace key",
  cancel: "Cancel",
  invalidApiKey: "This does not look like an API key.",
  apiKeySaved: "The API key is saved, encrypted, on this computer.",
  apiKeyInMemory:
    "The API key is not saved: you will have to enter it again at the next start.",
  openFolder: "Open folder",
  opening: "Opening…",
  openedFolder: "Folder",
  copiedFiles: "Files copied",
  skippedItems: "Files and folders skipped",
  errors: {
    "agent-not-running": "The agent is not running. Restart it and try again.",
    "git-missing": "Git was not found, so no folder can be opened.",
    "folder-overlaps":
      "This folder contains the data of the app. Choose a project folder.",
    "folder-failed": "The folder could not be opened.",
    "key-not-saved":
      "The API key could not be saved. You can use it until you close the app.",
    "no-project": "Open a folder first.",
    "files-failed": "The list of files could not be read.",
    "file-failed": "The file could not be read.",
  } satisfies Record<CommandError, string>,
  files: "Files",
  steps: "Steps",
  noSteps: "The steps of the agent will appear here.",
  context: "Context",
  noContext: "What the model was given will appear here.",
  chooseFile: "Choose a file to read it.",
  binaryFile: "This is a binary file and cannot be shown.",
  messageLabel: "Message to the agent",
  messagePlaceholder: "Ask the agent for a change (not available yet)",
  send: "Send",
  bridgeError: "Something went wrong. Close the app and open it again.",
  noBridge: "This page must be opened inside the app.",
};
