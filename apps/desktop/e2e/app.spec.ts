import { join } from "node:path";
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";

let app: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  app = await electron.launch({
    args: [join(import.meta.dirname, "..")],
  });
  page = await app.firstWindow();
  await expect(page.getByRole("status")).toHaveText("The agent is running.");
});

test.afterEach(async () => {
  await app.close();
});

test("the window has no access to Node", async () => {
  expect(page.url()).toBe("app://bundle/");
  const globals = await page.evaluate(() => [
    typeof (globalThis as { require?: unknown }).require,
    typeof (globalThis as { process?: unknown }).process,
    typeof (globalThis as { module?: unknown }).module,
  ]);
  expect(globals).toEqual(["undefined", "undefined", "undefined"]);
});

test("the window can only call the named functions", async () => {
  const names = await page.evaluate(() =>
    Object.keys((globalThis as { agentApi?: object }).agentApi ?? {}).sort(),
  );
  expect(names).toEqual(["getAgentStatus", "onAgentStatus", "restartAgent"]);
});

test("a stopped agent is reported and can be started again", async () => {
  await app.evaluate(({ app: electronApp }) => {
    const agent = electronApp
      .getAppMetrics()
      .find((metric) => metric.name === "mane-agent");
    if (!agent) throw new Error("No agent process.");
    process.kill(agent.pid);
  });
  await expect(page.getByRole("status")).toHaveText(
    "The agent stopped unexpectedly.",
  );
  await page.getByRole("button", { name: "Restart agent" }).click();
  await expect(page.getByRole("status")).toHaveText("The agent is running.");
});
