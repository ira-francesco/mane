import { EventEmitter } from "node:events";
import type { AgentStatus } from "@mane/shared";
import { describe, expect, it } from "vitest";
import { AgentSupervisor, type AgentChild } from "./agent-supervisor.js";

class FakeChild extends EventEmitter implements AgentChild {
  killed = false;
  kill(): void {
    this.killed = true;
  }
}

function setup() {
  const children: FakeChild[] = [];
  const statuses: AgentStatus[] = [];
  const errors: string[] = [];
  const supervisor = new AgentSupervisor({
    spawn: () => {
      const child = new FakeChild();
      children.push(child);
      return child;
    },
    onStatus: (status) => statuses.push(status),
    logError: (message) => errors.push(message),
  });
  return { supervisor, children, statuses, errors };
}

describe("AgentSupervisor", () => {
  it("is running once the agent says it is ready", () => {
    const { supervisor, children, statuses } = setup();
    supervisor.start();
    children[0]?.emit("message", { type: "ready" });
    expect(statuses).toEqual(["starting", "running"]);
  });

  it("rejects an invalid message from the agent", () => {
    const { supervisor, children, errors } = setup();
    supervisor.start();
    children[0]?.emit("message", { type: "ready", extra: true });
    expect(supervisor.status).toBe("starting");
    expect(errors).toHaveLength(1);
  });

  it("reports a crash and can start the agent again", () => {
    const { supervisor, children, statuses } = setup();
    supervisor.start();
    children[0]?.emit("exit", 1);
    expect(supervisor.status).toBe("crashed");

    supervisor.start();
    children[1]?.emit("message", { type: "ready" });
    expect(statuses).toEqual(["starting", "crashed", "starting", "running"]);
  });

  it("does not start a second process", () => {
    const { supervisor, children } = setup();
    supervisor.start();
    supervisor.start();
    expect(children).toHaveLength(1);
  });

  it("does not report a crash when it stops the agent itself", () => {
    const { supervisor, children, statuses } = setup();
    supervisor.start();
    supervisor.stop();
    children[0]?.emit("exit", 0);
    expect(children[0]?.killed).toBe(true);
    expect(statuses).toEqual(["starting"]);
  });

  it("reports a process that cannot be started", () => {
    const statuses: AgentStatus[] = [];
    const supervisor = new AgentSupervisor({
      spawn: () => {
        throw new Error("no such file");
      },
      onStatus: (status) => statuses.push(status),
      logError: () => undefined,
    });
    supervisor.start();
    expect(statuses).toEqual(["starting", "crashed"]);
  });
});
