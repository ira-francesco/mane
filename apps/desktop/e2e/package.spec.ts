import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";

const RELEASE = join(import.meta.dirname, "../../../release");
const UNPACKED: Partial<Record<NodeJS.Platform, string>> = {
  win32: "win-unpacked/Mane.exe",
  darwin: "mac-arm64/Mane.app/Contents/MacOS/Mane",
  linux: "linux-unpacked/mane",
};
/** The program to try: the installed one, when its path is given. */
const program =
  process.env.MANE_PROGRAM ??
  join(RELEASE, UNPACKED[process.platform] ?? "unknown-system");

test.beforeAll(() => {
  if (!existsSync(program)) {
    throw new Error(`${program} is missing: run npm run package first.`);
  }
});

/**
 * The switches that Electron keeps inside the program, in their order: see
 * https://www.electronjs.org/docs/latest/tutorial/fuses
 */
async function readFuses(): Promise<string> {
  const file =
    process.platform === "darwin"
      ? join(
          program,
          "../../Frameworks/Electron Framework.framework/Electron Framework",
        )
      : program;
  const bytes = await readFile(file);
  const mark = "dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX";
  const at = bytes.indexOf(mark);
  expect(at).toBeGreaterThan(-1);
  // After the mark: the version, how many switches, then one digit for each.
  const start = at + mark.length + 2;
  const count = bytes[start - 1] ?? 0;
  return bytes.toString("latin1", start, start + count);
}

test("nothing can run other code inside the app", async () => {
  const fuses = await readFuses();
  expect({
    runAsNode: fuses[0],
    nodeOptions: fuses[2],
    nodeCliInspect: fuses[3],
  }).toEqual({ runAsNode: "0", nodeOptions: "0", nodeCliInspect: "0" });
});

// Playwright cannot drive the main process of this app, because the switches
// above are off: it only sees the window, as a page of Chromium.
test("the app starts and plays the recorded session", async () => {
  test.setTimeout(90_000);
  const data = await mkdtemp(join(tmpdir(), "mane-package-"));
  let app: ChildProcess | undefined;
  try {
    app = spawn(
      program,
      [`--user-data-dir=${data}`, "--remote-debugging-port=0"],
      { stdio: "inherit" },
    );
    const portFile = join(data, "DevToolsActivePort");
    await expect
      .poll(() => existsSync(portFile), { timeout: 45_000 })
      .toBe(true);
    const [port = ""] = (await readFile(portFile, "utf8")).split("\n");
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    let page: Page | undefined;
    await expect
      .poll(() => {
        page = browser
          .contexts()
          .flatMap((context) => context.pages())
          .find((one) => one.url().startsWith("app://"));
        return page !== undefined;
      })
      .toBe(true);
    if (!page) return;
    await followRecordedSession(page);
  } finally {
    const exited =
      app?.exitCode === null
        ? new Promise((done) => app?.once("exit", done))
        : null;
    app?.kill();
    await exited;
    // Windows frees the files a moment after the end of the process.
    await rm(data, { recursive: true, force: true, maxRetries: 20 });
  }
});

async function followRecordedSession(page: Page): Promise<void> {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  // The process of the agent opened its database and found Git.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { agentApi } = globalThis as unknown as {
          agentApi: { getState(): Promise<{ agent: string; git: unknown }> };
        };
        const { agent, git } = await agentApi.getState();
        return { agent, git: Boolean(git) };
      }),
    )
    .toEqual({ agent: "running", git: true });

  await page.getByRole("button", { name: "Try a recorded session" }).click();
  await page
    .locator("app-file-tree")
    .getByRole("button", { name: "invoices.service.ts" })
    .click();
  await page
    .locator("app-code-editor .view-line")
    .filter({ hasText: "return null" })
    .click();
  const context = page.getByRole("complementary", { name: "Context" });
  await expect(context).toContainText("Given to the model at step 3");
  const culprit = context
    .getByRole("listitem")
    .filter({ hasText: "orders-old.service.ts" });
  await culprit.getByRole("switch").click();
  await culprit.getByRole("button", { name: "Test this item" }).click();
  await culprit.getByRole("button", { name: "Run test" }).click();
  await expect(culprit).toContainText("Probable cause", { timeout: 15_000 });
  await context.getByRole("button", { name: "Restart from here" }).click();
  await expect(page.locator("app-branch-list li")).toHaveCount(2, {
    timeout: 15_000,
  });
  await page.screenshot({ path: test.info().outputPath("recorded.png") });
  expect(errors).toEqual([]);
}
