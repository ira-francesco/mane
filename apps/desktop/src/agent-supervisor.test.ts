import { EventEmitter } from "node:events";
import { toAgentMessageSchema, type AgentStatus } from "@mane/shared";
import { describe, expect, it } from "vitest";
import { AgentSupervisor, type AgentChild } from "./agent-supervisor.js";

class FakeChild extends EventEmitter implements AgentChild {
  killed = false;
  readonly sent: unknown[] = [];
  postMessage(message: unknown): void {
    this.sent.push(message);
  }
  kill(): void {
    this.killed = true;
  }
}

const ready = { type: "ready", git: true };

function setup() {
  const children: FakeChild[] = [];
  const statuses: AgentStatus[] = [];
  const errors: string[] = [];
  const git: boolean[] = [];
  const supervisor = new AgentSupervisor({
    spawn: () => {
      const child = new FakeChild();
      children.push(child);
      return child;
    },
    onStatus: (status) => statuses.push(status),
    onReady: (found) => git.push(found),
    onEvent: () => undefined,
    logError: (message) => errors.push(message),
  });
  const child = (index = 0): FakeChild => {
    const found = children[index];
    if (!found) throw new Error("No such child.");
    return found;
  };
  return { supervisor, children, child, statuses, errors, git };
}

/** The id of the last request sent to the agent. */
function requestId(child: FakeChild): string {
  const message = toAgentMessageSchema.parse(child.sent.at(-1));
  if (!("requestId" in message)) throw new Error("Not a request.");
  return message.requestId;
}

describe("AgentSupervisor", () => {
  it("is running once the agent says it is ready", () => {
    const { supervisor, child, statuses, git } = setup();
    supervisor.start();
    child().emit("message", ready);
    expect(statuses).toEqual(["starting", "running"]);
    expect(git).toEqual([true]);
  });

  it("rejects an invalid message from the agent", () => {
    const { supervisor, child, errors } = setup();
    supervisor.start();
    child().emit("message", { ...ready, extra: true });
    expect(supervisor.status).toBe("starting");
    expect(errors).toHaveLength(1);
  });

  it("reports a crash and can start the agent again", () => {
    const { supervisor, child, statuses } = setup();
    supervisor.start();
    child().emit("exit", 1);
    expect(supervisor.status).toBe("crashed");

    supervisor.start();
    child(1).emit("message", ready);
    expect(statuses).toEqual(["starting", "crashed", "starting", "running"]);
  });

  it("does not start a second process", () => {
    const { supervisor, children } = setup();
    supervisor.start();
    supervisor.start();
    expect(children).toHaveLength(1);
  });

  it("does not report a crash when it stops the agent itself", () => {
    const { supervisor, child, statuses } = setup();
    supervisor.start();
    supervisor.stop();
    child().emit("exit", 0);
    expect(child().killed).toBe(true);
    expect(statuses).toEqual(["starting"]);
  });

  it("reports a process that cannot be started", () => {
    const statuses: AgentStatus[] = [];
    const supervisor = new AgentSupervisor({
      spawn: () => {
        throw new Error("no such file");
      },
      onStatus: (status) => statuses.push(status),
      onReady: () => undefined,
      onEvent: () => undefined,
      logError: () => undefined,
    });
    supervisor.start();
    expect(statuses).toEqual(["starting", "crashed"]);
  });

  it("returns the answer of the agent to a request", async () => {
    const { supervisor, child } = setup();
    supervisor.start();
    child().emit("message", ready);
    const result = supervisor.request({
      type: "open-folder",
      folder: "/project",
    });
    const reply = {
      type: "files-listed",
      requestId: requestId(child()),
      files: ["a.ts"],
    };
    child().emit("message", reply);
    expect(await result).toEqual(reply);
  });

  it("does not leave a request waiting if the agent stops", async () => {
    const { supervisor, child } = setup();
    supervisor.start();
    child().emit("message", ready);
    const result = supervisor.request({
      type: "open-folder",
      folder: "/project",
    });
    child().emit("exit", 1);
    expect(await result).toEqual({ type: "no-agent" });
  });
});
