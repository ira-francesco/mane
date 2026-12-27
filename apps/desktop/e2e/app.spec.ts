import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Recording } from "@mane/shared";
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  edit,
  FIRST_BRANCH,
  INDEX,
  INDEX_AFTER,
  MESSAGE,
  OLD_SERVICE,
  RIGHT_SERVICE,
  says,
  SECOND_BRANCH,
  usage,
  use,
  WRONG_SERVICE,
} from "./guide-example.js";

const KEY = "sk-test-FAKE-0123456789";
const RECORDED_SESSION = join(
  import.meta.dirname,
  "../../ui/src/recorded/session.json",
);

let base: string;
let userData: string;
let app: ElectronApplication;
let page: Page;
/** Everything the app writes to its console. */
let output: string;

/** Starts the app with a data folder of its own, never the real one. */
async function launch(env: Record<string, string> = {}): Promise<void> {
  // Without a script the app would ask the network about the key.
  const script = join(base, "no-answers.json");
  await writeFile(script, JSON.stringify({ delayMs: 0, responses: [] }));
  app = await electron.launch({
    args: [join(import.meta.dirname, ".."), `--user-data-dir=${userData}`],
    env: {
      ...(process.env as Record<string, string>),
      MANE_FAKE_MODEL: script,
      ...env,
    },
  });
  app.process().stdout?.on("data", (data) => (output += String(data)));
  app.process().stderr?.on("data", (data) => (output += String(data)));
  expect(await app.evaluate(({ app: a }) => a.getPath("userData"))).toBe(
    userData,
  );
  page = await app.firstWindow();
  await agentReady();
}

/** The first screen says nothing about the agent, unless it stops. */
async function agentReady(): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { agentApi } = globalThis as unknown as {
          agentApi: { getState(): Promise<{ agent: string }> };
        };
        return (await agentApi.getState()).agent;
      }),
    )
    .toBe("running");
}

async function saveKey(): Promise<void> {
  await page.getByLabel("Anthropic API key").fill(KEY);
  await page.getByRole("button", { name: "Save key" }).click();
  await expect(page.getByLabel("Anthropic API key")).toHaveCount(0);
}

/** Makes the system window answer with this folder. */
async function chooseFolder(folder: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [chosen] });
  }, folder);
}

test.beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "mane-e2e-"));
  userData = join(base, "data");
  output = "";
});

test.afterEach(async () => {
  // Without asking: a test may leave changes to decide, or have closed the app.
  await app
    .evaluate(({ app: a }) => {
      a.exit(0);
    })
    .catch(() => undefined);
  await app.close().catch(() => undefined);
  await rm(base, { recursive: true, force: true });
});

test("the window has no access to Node", async () => {
  await launch();
  expect(page.url()).toBe("app://bundle/");
  const globals = await page.evaluate(() => [
    typeof (globalThis as { require?: unknown }).require,
    typeof (globalThis as { process?: unknown }).process,
    typeof (globalThis as { module?: unknown }).module,
  ]);
  expect(globals).toEqual(["undefined", "undefined", "undefined"]);
});

test("the window can only call the named functions", async () => {
  await launch();
  const names = await page.evaluate(() =>
    Object.keys((globalThis as { agentApi?: object }).agentApi ?? {}).sort(),
  );
  expect(names).toEqual([
    "acceptFile",
    "answerClose",
    "cancelTest",
    "cancelTurn",
    "compareBranch",
    "decideBlock",
    "getState",
    "listChanges",
    "listFiles",
    "onState",
    "openFolder",
    "previewStep",
    "readFile",
    "readStep",
    "restartAgent",
    "restartFrom",
    "sendMessage",
    "setApiKey",
    "startTest",
    "switchBranch",
    "useDiskFile",
    "writeFile",
  ]);
});

test("a stopped agent is reported and can be started again", async () => {
  await launch();
  await app.evaluate(({ app: electronApp }) => {
    const agent = electronApp
      .getAppMetrics()
      .find((metric) => metric.name === "mane-agent");
    if (!agent) throw new Error("No agent process.");
    process.kill(agent.pid);
  });
  await expect(page.getByRole("alert")).toContainText(
    "The agent stopped unexpectedly.",
  );
  await page.getByRole("button", { name: "Restart agent" }).click();
  await agentReady();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("first start: the key is kept secret and a folder is opened", async () => {
  const project = join(base, "my-project");
  await mkdir(project);
  await writeFile(join(project, "a.ts"), "export {};\n");
  await writeFile(join(project, ".env"), "SECRET=1\n");

  await launch();
  // Records every message the main process sends to the window.
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    if (!contents) throw new Error("No window.");
    const send = contents.send.bind(contents);
    const sent: unknown[] = [];
    (globalThis as { sent?: unknown[] }).sent = sent;
    contents.send = (channel, ...args: unknown[]) => {
      sent.push(args);
      send(channel, ...args);
    };
  });

  // The key comes first: one thing to do at a time.
  // Found again each time: the window is another after a restart.
  const openButton = () => page.getByRole("button", { name: "Open folder" });
  const settings = () =>
    page.getByRole("button", { name: "Settings", exact: true });
  await expect(page.getByText("less than a cent")).toBeVisible();
  await expect(openButton()).toHaveCount(0);
  await expect(settings()).toHaveCount(0);
  await page.getByLabel("Anthropic API key").fill("short");
  await page.getByRole("button", { name: "Save key" }).click();
  await expect(page.getByRole("alert")).toContainText("does not look like");
  await saveKey();
  await expect(openButton()).toBeFocused();
  await chooseFolder(project);
  await openButton().click();
  await settings().click();
  await expect(page.locator("dd")).toHaveText(["1", "1"]);

  const sent = await app.evaluate(() =>
    JSON.stringify((globalThis as { sent?: unknown[] }).sent),
  );
  expect(sent).toContain("my-project");
  expect(sent).not.toContain(KEY);
  expect(await page.content()).not.toContain(KEY);

  // Still there after a restart, without typing it again.
  await app.close();
  await launch();
  await expect(openButton()).toBeEnabled();
  const saved = page.getByText("The API key is saved");
  await expect(saved).toBeHidden();
  await settings().click();
  await expect(saved).toBeVisible();
  await page.getByRole("button", { name: "Replace key" }).click();
  await saveKey();
  await expect(saved).toBeVisible();
  await app.close();

  expect(output).not.toContain(KEY);
  const entries = await readdir(userData, {
    recursive: true,
    withFileTypes: true,
  });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  expect(files.map((file) => file.slice(userData.length + 1))).toEqual(
    expect.arrayContaining(["api-key.bin", "steps.db"]),
  );
  for (const file of files) {
    const content = await readFile(file);
    for (const encoding of ["utf8", "utf16le"] as const) {
      expect(content.includes(Buffer.from(KEY, encoding)), file).toBe(false);
    }
  }
});

test("without a key, it is asked at the first message", async () => {
  const project = join(base, "my-project");
  await mkdir(project);
  await writeFile(join(project, "a.ts"), "export {};\n");
  await launch();
  await chooseFolder(project);
  // The first screen asks for the key before: here the window is opened
  // without it, as when a saved key can no longer be read.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const { agentApi } = globalThis as unknown as {
          agentApi: {
            openFolder(discard: boolean): Promise<{ error: string | null }>;
          };
        };
        return (await agentApi.openFolder(false)).error;
      }),
    )
    .toBeNull();
  await page.getByRole("button", { name: "a.ts" }).click();
  await expect(editorLine()).toContainText("export");

  await ask("Change the value");
  // Monaco has alerts of its own, always empty.
  await expect(
    page.getByRole("region", { name: "Conversation" }).getByRole("alert"),
  ).toContainText("add your Anthropic API key");
  await page.getByRole("button", { name: "Add key" }).click();
  await expect(page.getByLabel("Anthropic API key")).toBeFocused();
  await saveKey();
  await page.keyboard.press("Escape");
  // The message was kept.
  await expect(page.getByLabel("Message to the agent")).toHaveValue(
    "Change the value",
  );
  await page.getByRole("button", { name: "Send" }).click();
  await expect(steps()).toHaveCount(1);
});

test("the brand is shown in light and dark", async () => {
  const project = join(base, "my-project");
  await mkdir(project);
  await launch();
  /** The address of an image, once it is really drawn. */
  const drawn = (image: Locator) =>
    image.evaluate((element) => {
      const { currentSrc, naturalWidth } = element as unknown as {
        currentSrc: string;
        naturalWidth: number;
      };
      return naturalWidth > 0 ? currentSrc : "";
    });
  const logo = page
    .getByRole("heading", { name: "Mane", exact: true })
    .getByRole("img");
  for (const [colorScheme, file] of [
    ["light", /\/logo-(?!dark)[^/]*\.svg$/],
    ["dark", /\/logo-dark[^/]*\.svg$/],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    await expect.poll(() => drawn(logo)).toMatch(file);
    await page.screenshot({
      path: test.info().outputPath(`start-no-key-${colorScheme}.png`),
    });
  }
  await saveKey();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({
      path: test.info().outputPath(`start-${colorScheme}.png`),
    });
    await page.getByRole("button", { name: "Settings" }).click();
    await page.screenshot({
      path: test.info().outputPath(`start-settings-${colorScheme}.png`),
    });
    await page.keyboard.press("Escape");
  }
  const icon = await page.evaluate(async () => {
    const { document } = globalThis as unknown as {
      document: { querySelector(selector: string): { href: string } };
    };
    const { href } = document.querySelector("link[rel=icon]");
    return (await fetch(href)).headers.get("Content-Type");
  });
  expect(icon).toBe("image/svg+xml");

  await chooseFolder(project);
  await page.getByRole("button", { name: "Open folder" }).click();
  const mark = page.locator("app-workspace header img");
  await expect.poll(() => drawn(mark)).toMatch(/\/favicon[^/]*\.svg$/);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({
      path: test.info().outputPath(`open-${colorScheme}.png`),
    });
    await page.getByRole("button", { name: "Settings" }).click();
    await page.screenshot({
      path: test.info().outputPath(`settings-${colorScheme}.png`),
    });
    await page.keyboard.press("Escape");
  }
});

test("a missing Git is explained", async () => {
  // Without a search path the app cannot find `git`.
  await launch({ PATH: "", Path: "" });
  await expect(page.getByRole("alert")).toContainText("Git was not found");
  await saveKey();
  await expect(
    page.getByRole("button", { name: "Open folder" }),
  ).toBeDisabled();
});

test("the files have an icon for their type, in one colour", async () => {
  const project = join(base, "icons");
  await mkdir(join(project, "src"), { recursive: true });
  const names =
    "a.ts a.js a.tsx a.json a.html a.css a.scss a.less a.md a.py a.png a.svg a.toml a.yml a.xml .gitignore package.json Dockerfile a.sh a.sql LICENSE a.java a.rs a.csv";
  for (const name of [...names.split(" "), "plain.bin"]) {
    await writeFile(join(project, name), "x\n");
  }
  await writeFile(join(project, "src", "b.ts"), "x\n");

  await launch();
  await saveKey();
  await chooseFolder(project);
  await page.getByRole("button", { name: "Open folder" }).click();
  const files = page.getByRole("region", { name: "Files" });
  await expect(files.locator("svg.type")).toHaveCount(names.split(" ").length);
  await expect(
    files.getByRole("button", { name: "plain.bin" }).locator("svg.type"),
  ).toHaveCount(0);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const colors = await files.locator("svg.type").evaluateAll((icons) => {
      const { getComputedStyle } = globalThis as unknown as {
        getComputedStyle: (element: unknown) => { fill: string };
      };
      return [...new Set(icons.map((icon) => getComputedStyle(icon).fill))];
    });
    expect(colors).toHaveLength(1);
    // The panel is short: a few pictures to see them all.
    for (const [index, name] of [
      "src",
      "a.py",
      "a.ts",
      "plain.bin",
    ].entries()) {
      await files
        .getByRole("button", { name, exact: true })
        .scrollIntoViewIfNeeded();
      await files.screenshot({
        path: test
          .info()
          .outputPath(`icons-${colorScheme}-${String(index + 1)}.png`),
      });
    }
  }
});

test("an opened folder shows its files and their content", async () => {
  const project = join(base, "my-project");
  await mkdir(join(project, "src"), { recursive: true });
  await writeFile(
    join(project, "src", "users.ts"),
    "export const users: string[] = [];\n",
  );
  await writeFile(join(project, "logo.bin"), Buffer.from([1, 0, 2]));

  await launch();
  // Errors of the page, Content Security Policy violations included.
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await saveKey();
  await chooseFolder(project);
  await page.getByRole("button", { name: "Open folder" }).click();

  const files = page.getByRole("region", { name: "Files" });
  await files.getByRole("button", { name: "src" }).click();
  await files.getByRole("button", { name: "users.ts" }).click();
  const editor = page.locator(".monaco-editor");
  // Monaco draws spaces as non-breaking ones: \s matches both.
  await expect(editor.locator(".view-line").first()).toContainText(
    /export\sconst\susers:\sstring\[\]\s=\s\[\];/,
  );
  // Its stylesheet and its worker are loaded.
  await expect(editor).toHaveCSS("position", "relative");
  await expect.poll(() => page.workers().length).toBeGreaterThan(0);
  // Coloured: the keyword and the rest of the line have different classes.
  await expect
    .poll(() =>
      editor
        .locator(".view-line span span")
        .evaluateAll(
          (spans) =>
            new Set((spans as { className: string }[]).map((s) => s.className))
              .size,
        ),
    )
    .toBeGreaterThan(1);
  // The font of the icons is loaded when the first one is drawn.
  await editor.locator(".view-line").first().click();
  await page.keyboard.press("Control+f");
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { fonts } = (
          globalThis as unknown as {
            document: { fonts: Iterable<{ family: string; status: string }> };
          }
        ).document;
        return [...fonts].find((font) => font.family === "codicon")?.status;
      }),
    )
    .toBe("loaded");
  await page.keyboard.press("Escape");
  await files.getByRole("button", { name: "logo.bin" }).click();
  await expect(page.getByRole("main")).toContainText("binary file");

  // The window cannot read outside the opened folder.
  const outside = await page.evaluate(() =>
    (
      globalThis as unknown as {
        agentApi: { readFile(path: string): Promise<unknown> };
      }
    ).agentApi.readFile("../../../api-key.bin"),
  );
  expect(outside).toEqual({ kind: "error", error: "file-failed" });
  expect(errors).toEqual([]);
});

const SCRIPT = [
  use("call-1", "read_file", { path: "a.ts" }),
  use("call-2", "edit_file", {
    path: "a.ts",
    old_text: "one",
    new_text: "two",
  }),
  {
    content: [{ type: "text", text: "I changed the value." }],
    stop_reason: "end_turn",
    usage,
  },
];

/** Opens a project with one file, with a fake model that waits `delayMs`. */
async function openWithModel(delayMs: number): Promise<string> {
  const project = join(base, "my-project");
  await mkdir(project);
  await writeFile(join(project, "a.ts"), "export const a = 'one';\n");
  const script = join(base, "script.json");
  await writeFile(script, JSON.stringify({ delayMs, responses: SCRIPT }));

  await launch({ MANE_FAKE_MODEL: script });
  await saveKey();
  await chooseFolder(project);
  await page.getByRole("button", { name: "Open folder" }).click();
  await page.getByRole("button", { name: "a.ts" }).click();
  return project;
}

async function ask(message: string): Promise<void> {
  await page.getByLabel("Message to the agent").fill(message);
  await page.getByRole("button", { name: "Send" }).click();
}

/** The file of the working copy of the only session. */
async function copiedFile(): Promise<string> {
  const sessions = join(userData, "sessions");
  const [session] = await readdir(sessions);
  return join(sessions, session ?? "", "copy", "a.ts");
}

/** A request as it is in the step log; steps count from 1. */
function savedRequest(step: number): {
  messages: { content: unknown }[];
} {
  const db = new DatabaseSync(join(userData, "steps.db"), { readOnly: true });
  try {
    const rows = db.prepare("SELECT request FROM steps ORDER BY rowid").all();
    return JSON.parse(String(rows[step - 1]?.request)) as {
      messages: { content: unknown }[];
    };
  } finally {
    db.close();
  }
}

const steps = () => page.locator("app-step-list > ol > li");
const editorLine = () => page.locator(".monaco-editor .view-line").first();
const removed = () => page.locator(".removed-lines");
/** The buttons of a block, seen with the mouse on it or the caret in it. */
const block = (line: number) =>
  page.getByRole("group", {
    name: `Change at line ${String(line)}`,
    exact: true,
  });
const inTree = (name: string) =>
  page
    .getByRole("region", { name: "Files" })
    .getByRole("button", { name, exact: false });

test("the steps of a turn appear one at a time", async () => {
  const project = await openWithModel(700);
  // Counts the steps in every state sent to the window.
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    if (!contents) throw new Error("No window.");
    const send = contents.send.bind(contents);
    const counts: number[] = [];
    (globalThis as { counts?: number[] }).counts = counts;
    contents.send = (channel, ...args: unknown[]) => {
      counts.push((args[0] as { steps: unknown[] }).steps.length);
      send(channel, ...args);
    };
  });

  await ask("Change the value");

  await expect(steps()).toHaveCount(1);
  await expect(steps().first()).toContainText("Change the value");
  await expect(steps()).toHaveCount(2);
  await expect(steps()).toHaveCount(3);
  await expect(page.getByText(/^Finished, /)).toBeVisible();
  await expect(steps().nth(0)).toContainText("Read a.ts");
  await expect(steps().nth(1)).toContainText("Edited a.ts");
  await expect(steps().nth(2)).toContainText("I changed the value.");

  const counts = await app.evaluate(
    () => (globalThis as { counts?: number[] }).counts ?? [],
  );
  expect([...new Set(counts)]).toEqual([0, 1, 2, 3]);
  // The change is shown to be decided; the original is untouched.
  await expect(removed()).toHaveText("export const a = 'one';");
  await expect(editorLine()).toContainText("two");
  expect(await readFile(join(project, "a.ts"), "utf8")).toContain("one");
});

test("a turn can be cancelled and the step leaves no trace", async () => {
  await openWithModel(60_000);
  await ask("Change the value");
  await expect(steps()).toHaveCount(1);
  // The request of a step can be read while the model is still answering.
  await steps().first().getByRole("button").click();
  const context = page.getByRole("complementary", { name: "Context" });
  await expect(context).toContainText("the tokens are not known");
  await context.getByRole("button", { name: "Your message" }).click();
  await expect(context.locator(".content")).toHaveText("Change the value");
  // As if the step had already written something.
  await writeFile(await copiedFile(), "half done");

  await page.getByRole("button", { name: "Cancel turn" }).click();

  await expect(steps().first()).toContainText("cancelled");
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  expect(await readFile(await copiedFile(), "utf8")).toBe(
    "export const a = 'one';\n",
  );
});

test("a turn stopped by a crash is recovered at the restart", async () => {
  await openWithModel(60_000);
  await ask("Change the value");
  await expect(steps()).toHaveCount(1);
  await writeFile(await copiedFile(), "half done");

  await app.evaluate(({ app: electronApp }) => {
    const agent = electronApp
      .getAppMetrics()
      .find((metric) => metric.name === "mane-agent");
    if (!agent) throw new Error("No agent process.");
    process.kill(agent.pid);
  });
  await expect(
    page.getByText("The turn failed", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Restart agent" }).click();
  await expect(page.getByText("Agent ready")).toBeVisible();

  await expect(steps().first()).toContainText("failed");
  expect(await readFile(await copiedFile(), "utf8")).toBe(
    "export const a = 'one';\n",
  );
});

const NUMBERS = "1\n2\n3\n4\n5\n6\n7\n8\n";

test("changes to two files are decided block by block", async () => {
  const project = join(base, "my-project");
  await mkdir(project);
  await writeFile(join(project, "a.txt"), NUMBERS);
  await writeFile(join(project, "b.txt"), "alpha\n");
  const script = join(base, "script.json");
  await writeFile(
    script,
    JSON.stringify({
      delayMs: 0,
      responses: [
        edit("1", "a.txt", "1\n", "one\n"),
        edit("2", "a.txt", "8\n", "eight\n"),
        edit("3", "b.txt", "alpha", "beta\u202E"),
        {
          content: [{ type: "text", text: "Done." }],
          stop_reason: "end_turn",
          usage,
        },
      ],
    }),
  );
  await launch({ MANE_FAKE_MODEL: script });
  await saveKey();
  await chooseFolder(project);
  await page.getByRole("button", { name: "Open folder" }).click();
  await ask("Change the files");
  await expect(page.getByText(/^Finished, /)).toBeVisible();

  const original = (name: string) => readFile(join(project, name), "utf8");
  const counts = page.locator("app-file-tree .counts");
  await expect(counts).toHaveText(["+2−2", "+1−1"]);
  expect(await original("a.txt")).toBe(NUMBERS);

  await inTree("a.txt").click();
  // The selection is seen on an added line: nothing is drawn over it.
  await editorLine().click();
  await page.keyboard.press("Control+a");
  await expect(page.locator(".selected-text").first()).toHaveCSS(
    "z-index",
    "1",
  );
  // Searching moves the lines down, and the buttons with them.
  const gap = async () => {
    const line = await editorLine().boundingBox();
    const buttons = await block(1).boundingBox();
    return Math.round((line?.y ?? NaN) - (buttons?.y ?? NaN));
  };
  const gapBefore = await gap();
  const lineBefore = await editorLine().boundingBox();
  await page.keyboard.press("Control+f");
  await expect
    .poll(async () => (await editorLine().boundingBox())?.y)
    .not.toBe(lineBefore?.y);
  await expect.poll(gap).toBe(gapBefore);
  await page.keyboard.press("Escape");
  await block(1).getByRole("button", { name: "Accept" }).focus();
  await page.keyboard.press("Enter");
  await expect(block(1)).toHaveCount(0);
  expect(await original("a.txt")).toBe(NUMBERS.replace("1", "one"));

  await page.locator(".view-line", { hasText: "eight" }).hover();
  await block(8).getByRole("button", { name: "Reject" }).click();
  await expect(block(8)).toHaveCount(0);
  expect(await original("a.txt")).toBe(NUMBERS.replace("1", "one"));
  await expect(counts).toHaveCount(1);

  // Another program changes the second file: nothing is written over it.
  await writeFile(join(project, "b.txt"), "mine\n");
  await inTree("b.txt").click();
  // A character that would reorder the line is spelled out and announced.
  await expect(editorLine()).toHaveText("beta⟨U+202E⟩");
  await expect(page.getByText("hidden characters")).toBeVisible();
  await page.getByRole("button", { name: "Accept all" }).click();
  await expect(page.getByText("Nothing was written.")).toBeVisible();
  expect(await original("b.txt")).toBe("mine\n");
  // Known now: it is not offered again.
  await expect(page.getByRole("button", { name: "Accept all" })).toHaveCount(0);
  await expect(block(1).getByRole("button", { name: "Accept" })).toBeDisabled();

  // A change waiting for a decision is not left behind without asking.
  await page.getByRole("button", { name: "open another folder" }).click();
  await expect(page.getByText("you will not see them again")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Use the file on disk" }).click();
  await page.getByRole("button", { name: "Drop them" }).click();
  await expect(counts).toHaveCount(0);
  expect(await original("b.txt")).toBe("mine\n");
});

/** Opens the project of the guide example. Gives the folder of its sources. */
async function openGuideExample(
  responses: object[],
  delayMs = 0,
): Promise<string> {
  const project = join(base, "shop");
  const sources = join(project, "src", "app");
  await mkdir(sources, { recursive: true });
  await writeFile(join(sources, "orders-old.service.ts"), OLD_SERVICE);
  await writeFile(join(sources, "index.ts"), INDEX);
  const script = join(base, "script.json");
  await writeFile(script, JSON.stringify({ delayMs, responses }));
  await launch({ MANE_FAKE_MODEL: script });
  await saveKey();
  await chooseFolder(project);
  await page.getByRole("button", { name: "Open folder" }).click();
  return sources;
}

/** Errors of the page from now on, Content Security Policy included. */
function pageErrors(): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

// The first part of the guide example, in detail: what is shown of a step, the
// preview of a request, and from the message to the files of the user.
test("guide example: a change to two files goes from the prompt to disk", async () => {
  const sources = await openGuideExample(FIRST_BRANCH);
  const errors = pageErrors();
  await ask(MESSAGE);

  await expect(page.getByText(/^Finished, /)).toBeVisible();
  await expect(steps()).toHaveCount(4);
  await expect(steps().first()).toContainText(
    "Read src/app/orders-old.service.ts",
  );

  // Nothing reached the folder of the user yet.
  expect((await readdir(sources)).sort()).toEqual([
    "index.ts",
    "orders-old.service.ts",
  ]);
  expect(await readFile(join(sources, "index.ts"), "utf8")).toBe(INDEX);

  // The folders of the changed files open by themselves.
  await expect(page.locator("app-file-tree .counts")).toHaveText(["+1", "+5"]);

  // From the line to the step that wrote it: the second one, after the reading.
  const main = page.getByRole("main");
  const current = page.locator("app-step-list li[aria-current]");
  const codeLine = page.locator(".monaco-editor .view-line");
  const context = page.getByRole("complementary", { name: "Context" });
  const written = "Line 4: written at step 2";
  await inTree("users.service.ts").click();
  await expect(context).toBeHidden();
  await codeLine.filter({ hasText: "BehaviorSubject<string" }).click();
  await expect(main).toContainText(written);
  await expect(current).toHaveCount(1);
  await expect(current).toContainText("Edited src/app/users.service.ts");
  // One strand for each thing given, from that line.
  await expect(page.locator("app-strands path")).toHaveCount(
    await context.locator("[data-strand]").count(),
  );

  // A window made smaller must not scroll the page, not even for a moment:
  // the browser would report it as an error, checked at the end.
  const windowSize = () =>
    page.evaluate(() => {
      const { innerWidth, innerHeight } = globalThis as unknown as {
        innerWidth: number;
        innerHeight: number;
      };
      return { width: innerWidth, height: innerHeight };
    });
  for (const size of [{ width: 900, height: 600 }, await windowSize()]) {
    await app.evaluate(({ BrowserWindow }, { width, height }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
    }, size);
    // On a scaled screen the size can be rounded by a pixel.
    await expect
      .poll(async () => Math.abs((await windowSize()).width - size.width))
      .toBeLessThanOrEqual(1);
    await page.screenshot({
      path: test.info().outputPath(`width-${String(size.width)}.png`),
    });
  }

  // What the model had in front of it there: the old service, as it was sent.
  const saved = savedRequest(2);
  await expect(context).toContainText("100 input tokens");
  const culprit = context.getByRole("button", { name: "orders-old" });
  await expect(culprit).toContainText("new here");
  await culprit.click();
  const sent = saved.messages[2]?.content as { content: string }[];
  expect(sent[0]?.content).toContain("new BehaviorSubject");
  expect(await context.locator(".content").textContent()).toBe(
    sent[0]?.content.replaceAll("\r\n", "\n"),
  );
  await page.screenshot({ path: test.info().outputPath("context.png") });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: test.info().outputPath("dark.png") });
  await page.emulateMedia({ colorScheme: "light" });
  // The whole request: the window gets the saved one, and shows it.
  const read = await page.evaluate(async () => {
    const { agentApi } = globalThis as unknown as {
      agentApi: {
        getState(): Promise<{ steps: { id: string }[] }>;
        readStep(id: string): Promise<{ context: { request: unknown } }>;
      };
    };
    const id = (await agentApi.getState()).steps[1]?.id ?? "";
    return (await agentApi.readStep(id)).context;
  });
  expect(read.request).toEqual(saved);
  expect(JSON.stringify(read)).not.toContain(KEY);
  await context.getByRole("button", { name: "Raw request" }).click();
  await expect(main).toContainText("Request of step 2");
  await expect(page.locator(".monaco-editor .view-line").nth(1)).toContainText(
    "claude-haiku-5-5",
  );
  await page.screenshot({ path: test.info().outputPath("raw.png") });
  await page.getByRole("button", { name: "Close request" }).click();

  // Without the old service: a preview, while the saved step stays the same.
  const given = context
    .getByRole("listitem")
    .filter({ hasText: "orders-old" })
    .getByRole("switch");
  await expect(given).toBeChecked();
  await given.click();
  await expect(culprit).toContainText("off");
  await expect(page.locator("app-strands path[stroke-dasharray]")).toHaveCount(
    1,
  );
  const message = context
    .getByRole("listitem")
    .filter({ hasText: "Your message" });
  await message.getByRole("button", { name: "Edit" }).click();
  const field = page.getByLabel("Text for the model");
  await expect(field).toHaveValue(/^Create a UsersService/);
  await field.fill(" ");
  await expect(page.getByRole("button", { name: "Save text" })).toBeDisabled();
  await field.fill("Use signals");
  await page.getByRole("button", { name: "Save text" }).click();
  await expect(context).toContainText("Changes not sent yet: 2");
  await context.getByRole("button", { name: "Raw request" }).click();
  await expect(main).toContainText("Preview, not sent: step 2");
  await expect(page.locator(".monaco-editor .view-line").nth(1)).toContainText(
    "claude-haiku-5-5",
  );
  await page.locator(".monaco-editor .view-line").first().click();
  await page.keyboard.press("Control+End");
  await expect(main).toContainText("[content removed]");
  await page.keyboard.press("PageUp");
  await page.keyboard.press("PageUp");
  await expect(main).toContainText("Use signals");
  await page.screenshot({ path: test.info().outputPath("preview.png") });
  // The editor draws only a part: the whole preview is checked here.
  const preview = await page.evaluate(async () => {
    interface Context {
      items: { id: string; source: string }[];
    }
    const { agentApi } = globalThis as unknown as {
      agentApi: {
        getState(): Promise<{ steps: { id: string }[] }>;
        readStep(id: string): Promise<{ context: Context }>;
        previewStep(id: string, changes: object[]): Promise<unknown>;
      };
    };
    const id = (await agentApi.getState()).steps[1]?.id ?? "";
    const { items } = (await agentApi.readStep(id)).context;
    const item = items.find(({ source }) => source.includes("orders-old"));
    return JSON.stringify(
      await agentApi.previewStep(id, [{ itemId: item?.id, state: "off" }]),
    );
  });
  expect(preview).toContain("[content removed]");
  expect(preview).not.toContain("OrdersService");
  expect(savedRequest(2)).toEqual(saved);

  // The draft is found again after looking at another step.
  await steps().first().getByRole("button").click();
  await expect(main).toContainText("Request of step 1");
  await expect(context).not.toContainText("Changes not sent yet");
  await steps().nth(1).getByRole("button").click();
  await message.getByRole("button", { name: "Undo" }).click();
  await expect(context).toContainText("Changes not sent yet: 1");
  await context.getByRole("button", { name: "Reset all" }).click();
  await expect(given).toBeChecked();
  await expect(main).toContainText("Request of step 2");
  await page.getByRole("button", { name: "Close request" }).click();
  await codeLine.filter({ hasText: "export class" }).click();
  await expect(main).toContainText("Line 3: written at step 2");
  await codeLine.filter({ hasText: "BehaviorSubject<string" }).click();
  await expect(main).toContainText(written);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Control+Enter");
  await expect(main).toContainText("Line 3: written at step 2");
  // The other file: one line was already there, one is of the third step.
  await inTree("index.ts").click();
  // The step stays on the screen while looking at other files.
  await expect(current).toContainText("Edited src/app/users.service.ts");
  await codeLine.filter({ hasText: "orders-old" }).click();
  await expect(main).toContainText("Line 1: never changed by the agent");
  await expect(current).toHaveCount(0);
  // A line of the user has no context: its place goes back to the code.
  await expect(context).toBeHidden();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Control+Enter");
  await expect(main).toContainText("Line 2: written at step 3");
  await expect(current).toContainText("Edited src/app/index.ts");
  // A step can also be chosen in the list, without a line.
  await steps().first().getByRole("button").click();
  await expect(current).toContainText("Read src/app/orders-old.service.ts");
  await expect(culprit).toHaveCount(0);

  await context.getByRole("button", { name: "Close context" }).click();
  await expect(context).toBeHidden();

  for (const name of ["index.ts", "users.service.ts"]) {
    await inTree(name).click();
    await page.getByRole("button", { name: "Accept all" }).click();
    await expect(inTree(name).locator(".counts")).toHaveCount(0);
  }

  // Byte for byte, and nothing else changed or left behind.
  expect(await readFile(join(sources, "users.service.ts"), "utf8")).toBe(
    WRONG_SERVICE,
  );
  expect(await readFile(join(sources, "index.ts"), "utf8")).toBe(INDEX_AFTER);
  expect(await readFile(join(sources, "orders-old.service.ts"), "utf8")).toBe(
    OLD_SERVICE,
  );
  expect((await readdir(sources)).sort()).toEqual([
    "index.ts",
    "orders-old.service.ts",
    "users.service.ts",
  ]);
  expect(errors).toEqual([]);
});

// The whole guide example, points 1 to 7: from the wrong line to the branch that
// is right.
test("guide example: from the wrong line to the right branch", async () => {
  const sources = await openGuideExample([...FIRST_BRANCH, ...SECOND_BRANCH]);
  const errors = pageErrors();
  const shot = (name: string) =>
    page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  const original = (name: string) => readFile(join(sources, name), "utf8");
  const copy = async (name: string) =>
    readFile(join(dirname(await copiedFile()), "src", "app", name), "utf8");
  const context = page.getByRole("complementary", { name: "Context" });
  const branches = page.locator("app-branch-list li");
  const codeLine = page.locator("app-code-editor .view-line");

  // 1 and 2. The agent reads the old service, and copies how it is made.
  await ask(MESSAGE);
  await expect(page.getByText(/^Finished, /)).toBeVisible();
  await expect(steps()).toHaveCount(4);
  await inTree("users.service.ts").click();
  await shot("1-wrong");

  // 3 and 4. From the wrong line to what the model had in front of it.
  await codeLine.filter({ hasText: "BehaviorSubject<string" }).click();
  await expect(context).toContainText("Given to the model at step 2");
  const culprit = context
    .getByRole("listitem")
    .filter({ hasText: "orders-old.service.ts" });
  await expect(culprit).toContainText("new here");
  await shot("2-context");
  const firstBranch = [1, 2, 3, 4].map(savedRequest);
  expect(JSON.stringify(firstBranch[1])).toContain("OrdersService");

  // 5. Again from there, without that file.
  await culprit.getByRole("switch").click();
  await shot("3-switched-off");
  await context.getByRole("button", { name: "Restart from here" }).click();

  // 6. The first step is the same; the four after it are of the new branch.
  await expect(branches).toHaveCount(2);
  await expect(steps()).toHaveCount(5);
  await expect(branches.nth(1)).toContainText("current");
  await expect(branches.nth(1)).toContainText(
    "from step 2, without orders-old.service.ts",
  );
  await expect(codeLine.filter({ hasText: "signal<string[]>" })).toBeVisible();
  await shot("4-new-branch");
  const secondBranch = [5, 6, 7, 8].map(savedRequest);
  expect(JSON.stringify(secondBranch[0])).toContain("[content removed]");
  // Asking for the file again does not bring it back.
  expect(JSON.stringify(secondBranch[1])).toContain(
    "This file is not available",
  );
  for (const request of secondBranch) {
    expect(JSON.stringify(request)).not.toMatch(
      /OrdersService|BehaviorSubject/,
    );
  }
  expect([1, 2, 3, 4].map(savedRequest)).toEqual(firstBranch);

  // 7. The two side by side, then back and forth: each has its own files.
  await branches.nth(0).getByRole("button", { name: "Compare" }).click();
  const sides = page.locator("app-branch-compare .view-lines");
  await expect(sides.first()).toContainText("signal");
  await expect(sides.last()).toContainText("BehaviorSubject");
  await shot("5-compared");
  await branches.nth(0).getByRole("button", { name: "Switch" }).click();
  await expect(branches.nth(0)).toContainText("current");
  expect(await copy("users.service.ts")).toBe(WRONG_SERVICE);
  expect(await copy("index.ts")).toBe(INDEX_AFTER);
  await branches.nth(1).getByRole("button", { name: "Switch" }).click();
  await expect(branches.nth(1)).toContainText("current");
  expect(await copy("users.service.ts")).toBe(RIGHT_SERVICE);

  // Until here the folder of the user is as it was.
  expect((await readdir(sources)).sort()).toEqual([
    "index.ts",
    "orders-old.service.ts",
  ]);
  expect(await original("index.ts")).toBe(INDEX);
  for (const name of ["index.ts", "users.service.ts"]) {
    await inTree(name).click();
    await page.getByRole("button", { name: "Accept all" }).click();
    await expect(inTree(name).locator(".counts")).toHaveCount(0);
  }
  await shot("6-accepted");

  // Only the right branch reached the disk, byte for byte.
  expect(await original("users.service.ts")).toBe(RIGHT_SERVICE);
  expect(await original("index.ts")).toBe(INDEX_AFTER);
  expect(await original("orders-old.service.ts")).toBe(OLD_SERVICE);
  expect((await readdir(sources)).sort()).toEqual([
    "index.ts",
    "orders-old.service.ts",
    "users.service.ts",
  ]);
  expect(errors).toEqual([]);
});

/** What the log has of the tests of items. */
function savedTests(): { status: string; trials: number }[] {
  const db = new DatabaseSync(join(userData, "steps.db"), { readOnly: true });
  try {
    return db
      .prepare(
        `SELECT status, (SELECT COUNT(*) FROM trials WHERE comparison_id = comparisons.id) AS trials
         FROM comparisons ORDER BY rowid`,
      )
      .all()
      .map(({ status, trials }) => ({
        status: String(status),
        trials: Number(trials),
      }));
  } finally {
    db.close();
  }
}

/** From the wrong line to the old service switched off, ready to be tested. */
async function switchOffCulprit() {
  await ask(MESSAGE);
  // The answers can be slow on purpose: four of them take a few seconds.
  await expect(page.getByText(/^Finished, /)).toBeVisible({ timeout: 15_000 });
  await inTree("users.service.ts").click();
  await page
    .locator("app-code-editor .view-line")
    .filter({ hasText: "BehaviorSubject<string" })
    .click();
  const culprit = page
    .getByRole("complementary", { name: "Context" })
    .getByRole("listitem")
    .filter({ hasText: "orders-old.service.ts" });
  await expect(culprit).toContainText("new here");
  await expect(culprit.getByRole("button", { name: /Test/ })).toHaveCount(0);
  await culprit.getByRole("switch").click();
  return culprit;
}

const answers = (id: string, service: string) =>
  Array.from({ length: 5 }, (_, index) =>
    edit(`${id}-${String(index)}`, "src/app/users.service.ts", "", service),
  );

interface PageElement {
  tagName: string;
  parentElement: PageElement | null;
  style: { color: string };
  remove(): void;
}

/** What is orange in the window. The logo is an image, so it does not count. */
function orange(): Promise<string[]> {
  return page.evaluate(() => {
    const { document, getComputedStyle } = globalThis as unknown as {
      document: {
        body: { append(element: PageElement): void };
        createElement(name: string): PageElement;
        querySelectorAll(selector: string): Iterable<PageElement>;
      };
      getComputedStyle: (
        element: PageElement,
      ) => Record<
        "color" | "backgroundColor" | "borderLeftColor" | "stroke",
        string
      >;
    };
    const probe = document.createElement("i");
    document.body.append(probe);
    const colors = ["--cause", "--cause-text", "--cause-bg"].map((name) => {
      probe.style.color = `var(${name})`;
      return getComputedStyle(probe).color;
    });
    probe.remove();
    const found = [...document.querySelectorAll("body *")].filter((one) => {
      const style = getComputedStyle(one);
      // The text colour goes down to what is inside: only where it starts.
      const parent = one.parentElement;
      const inherited =
        parent !== null && getComputedStyle(parent).color === style.color;
      return (
        (!inherited && colors.includes(style.color)) ||
        [style.backgroundColor, style.borderLeftColor, style.stroke].some(
          (color) => colors.includes(color),
        )
      );
    });
    return found.map((one) => one.tagName.toLowerCase()).sort();
  });
}

for (const { outcome, service } of [
  { outcome: "Inconclusive", service: WRONG_SERVICE },
  { outcome: "The mistake did not come back", service: RIGHT_SERVICE },
]) {
  test(`nothing is orange when a test says: ${outcome}`, async () => {
    await openGuideExample([
      ...FIRST_BRANCH,
      ...answers("with", service),
      ...answers("without", service),
    ]);
    const culprit = await switchOffCulprit();
    expect(await orange()).toEqual([]);
    await culprit.getByRole("button", { name: "Test this item" }).click();
    await culprit.getByRole("button", { name: "Run test" }).click();
    await expect(culprit).toContainText(outcome);
    await expect(page.locator("app-strands path")).not.toHaveCount(0);
    expect(await orange()).toEqual([]);
  });
}

// Point 8 of the guide example.
test("an item is put to the test, from the wrong line to the counts", async () => {
  const sources = await openGuideExample([
    ...FIRST_BRANCH,
    ...answers("with", WRONG_SERVICE),
    ...answers("without", RIGHT_SERVICE),
  ]);
  const errors = pageErrors();
  const shot = async (name: string) => {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const path = test.info().outputPath(`${name}-${colorScheme}.png`);
      await page.screenshot({ path });
    }
  };
  const culprit = await switchOffCulprit();
  const files = async () => [
    await readFile(
      join(dirname(await copiedFile()), "src", "app", "users.service.ts"),
      "utf8",
    ),
    (await readdir(sources)).sort(),
  ];
  const before = await files();

  await culprit.getByRole("button", { name: "Test this item" }).click();
  // The line the user came from is already there.
  await expect(culprit.getByLabel("Text to look for")).toHaveValue(
    "readonly users$ = new BehaviorSubject<string[]>([]);",
  );
  await expect(culprit).toContainText(
    "Up to 40 requests, at most about $0.0006.",
  );
  await expect(culprit.getByLabel("Text to look for")).toBeFocused();
  await expect(
    culprit.getByRole("button", { name: "Run test" }),
  ).toBeInViewport({ ratio: 1 });
  await shot("1-form");
  expect(savedTests()).toEqual([]);

  await culprit.getByRole("button", { name: "Run test" }).click();
  await expect(culprit).toContainText("Probable cause");
  await expect(culprit).toContainText("With the item5 of 5 had the mistake");
  await expect(culprit).toContainText("Without the item0 of 5 had the mistake");
  // The item, its strand and the verdict: nothing else.
  await expect.poll(orange).toEqual(["li", "p", "path"]);
  await shot("2-result");
  expect(savedTests()).toEqual([{ status: "done", trials: 10 }]);

  // Nothing else has changed, and the result stays with its item.
  expect(await files()).toEqual(before);
  await expect(steps()).toHaveCount(4);
  await expect(page.locator("app-branch-list li")).toHaveCount(0);
  await culprit.getByRole("switch").click();
  await expect(culprit).toContainText("Probable cause");
  await expect.poll(orange).toEqual(["li", "p", "path"]);
  await shot("3-on-again");
  await steps().first().getByRole("button").first().click();
  await expect(page.getByText("Probable cause")).toHaveCount(0);
  await expect.poll(orange).toEqual([]);
  expect(errors).toEqual([]);
});

test("a test goes on until the model writes, without what is off", async () => {
  const search = {
    content: [
      {
        type: "tool_use",
        id: "look",
        name: "search",
        input: { query: "BehaviorSubject" },
      },
    ],
    stop_reason: "tool_use",
    usage: { input_tokens: 100, output_tokens: 10 },
  };
  const sources = await openGuideExample([
    ...FIRST_BRANCH,
    ...answers("with", WRONG_SERVICE),
    ...Array.from({ length: 5 }, () => search),
    ...answers("without", RIGHT_SERVICE),
  ]);
  const culprit = await switchOffCulprit();
  const before = (await readdir(sources)).sort();
  await culprit.getByRole("button", { name: "Test this item" }).click();
  await culprit.getByRole("button", { name: "Run test" }).click();
  await expect(culprit).toContainText("Probable cause");
  await expect(culprit).toContainText("Without the item0 of 5 had the mistake");
  // Fifteen answers were paid for, not ten.
  await expect(culprit).toContainText("Cost of the answers: $0.0002.");
  expect(savedTests()).toEqual([{ status: "done", trials: 10 }]);

  const db = new DatabaseSync(join(userData, "steps.db"), { readOnly: true });
  const sent = db
    .prepare("SELECT next_request AS request FROM readings")
    .all()
    .map(({ request }) => String(request));
  db.close();
  expect(sent).toHaveLength(5);
  for (const request of sent) {
    expect(request).toContain("No matches.");
    expect(request).not.toContain("orders-old.service.ts:");
  }
  // The files it read from are gone, and those of the user are the same.
  await expect
    .poll(() => readdir(join(userData, "test-files")).catch(() => []))
    .toEqual([]);
  expect((await readdir(sources)).sort()).toEqual(before);
  await expect(steps()).toHaveCount(4);
});

test("a test that makes no sense is refused, and one can be cancelled", async () => {
  await openGuideExample(
    [...FIRST_BRANCH, ...answers("with", WRONG_SERVICE)],
    700,
  );
  const culprit = await switchOffCulprit();
  const context = page.getByRole("complementary", { name: "Context" });
  await culprit.getByRole("button", { name: "Test this item" }).click();
  const text = culprit.getByLabel("Text to look for");
  const run = culprit.getByRole("button", { name: "Run test" });
  await text.fill(" ");
  await expect(run).toBeDisabled();
  await text.fill("never written");
  await run.click();
  await expect(culprit.getByRole("alert")).toContainText(
    "does not have this mistake",
  );
  expect(savedTests()).toEqual([]);

  await text.fill("BehaviorSubject");
  await run.click();
  await expect(culprit).toContainText("Testing…");
  await expect(culprit.getByRole("alert")).toHaveCount(0);
  await expect(culprit).toContainText(/With the item[1-4] of [1-4]/);
  expect(await orange()).toEqual([]);
  // One thing at a time, but the files can be written.
  await expect(
    context.getByRole("button", { name: "Restart from here" }),
  ).toBeDisabled();
  await ask("Something else");
  await expect(page.getByText("Wait for the test to finish")).toBeVisible();
  await culprit.getByRole("button", { name: "Cancel test" }).click();
  await expect(culprit).toContainText("Test cancelled");
  expect(savedTests()).toMatchObject([{ status: "cancelled" }]);
  expect(await orange()).toEqual([]);
  await expect(
    culprit.getByRole("button", { name: "Test again" }),
  ).toBeEnabled();
});

test("a test that could pass the spending limit does not start", async () => {
  const [read, write, ...rest] = FIRST_BRANCH;
  // Six cents: ten of these are more than the limit of a session.
  const usage = { input_tokens: 120_000, output_tokens: 10 };
  await openGuideExample([read, { ...write, usage }, ...rest] as object[]);
  const culprit = await switchOffCulprit();
  await culprit.getByRole("button", { name: "Test this item" }).click();
  await culprit.getByRole("button", { name: "Run test" }).click();
  await expect(culprit.getByRole("alert")).toContainText("spending limit");
  expect(savedTests()).toEqual([]);
});

test("a recorded session is followed without a key and without the network", async () => {
  // The fake model has no answers: asking it anything would fail.
  await launch();
  await app.evaluate(({ session }) => {
    const urls: string[] = [];
    (globalThis as { urls?: string[] }).urls = urls;
    session.defaultSession.webRequest.onBeforeRequest((details, answer) => {
      const outside = !/^(app|data|blob|devtools):/.test(details.url);
      if (outside) urls.push(details.url);
      answer({ cancel: outside });
    });
  });
  const errors = pageErrors();
  const shot = (name: string) =>
    page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  const context = page.getByRole("complementary", { name: "Context" });
  const branches = page.locator("app-branch-list li");
  const codeLine = page.locator("app-code-editor .view-line");
  const restart = context.getByRole("button", { name: "Restart from here" });
  await expect(page.getByLabel("Anthropic API key")).toBeVisible();
  await page.getByRole("button", { name: "Try a recorded session" }).click();

  // The mistake, and what the model had in front of it.
  await expect(page.getByText("Nothing is written on your disk")).toBeVisible();
  await expect(steps()).toHaveCount(4);
  await expect(page.getByLabel("Message to the agent")).toHaveCount(0);
  await inTree("invoices.service.ts").click();
  await codeLine.filter({ hasText: "return null" }).click();
  await expect(context).toContainText("Given to the model at step 3");
  await expect(restart).toBeDisabled();
  await shot("1-mistake");
  await page.keyboard.type("x");
  await expect(page.getByText("This is a recording").first()).toBeVisible();

  // Only the old service can be switched off.
  const culprit = context
    .getByRole("listitem")
    .filter({ hasText: "orders-old.service.ts" });
  await expect(context.locator('[role="switch"]:enabled')).toHaveCount(1);
  await culprit.getByRole("switch").click();
  await expect(restart).toBeEnabled();
  await shot("2-switched-off");
  await context.getByRole("button", { name: "Raw request" }).click();
  await expect(codeLine.first()).toBeVisible();
  await page.getByRole("button", { name: "Close request" }).click();

  // The test, if it was recorded: its rule cannot be changed.
  const recording = JSON.parse(
    await readFile(RECORDED_SESSION, "utf8"),
  ) as Recording;
  const outcome = recording.testing.at(-1);
  const testButton = culprit.getByRole("button", { name: "Test this item" });
  if (!outcome) {
    await expect(testButton).toHaveCount(0);
  } else {
    await testButton.click();
    await expect(culprit).toContainText("nothing is sent now");
    await expect(culprit).not.toContainText("Up to");
    const text = culprit.getByLabel("Text to look for");
    await expect(text).toHaveValue(outcome.rule.text);
    await expect(text).not.toBeEditable();
    await shot("2-test-form");
    await culprit.getByRole("button", { name: "Run test" }).click();
    await expect(restart).toBeDisabled();
    const { with: on, without: off } = outcome.counts;
    const all = (counts: typeof on) =>
      counts.mistake + counts["no-mistake"] + counts.unusable;
    for (const counts of [on, off]) {
      if (all(counts) === 0) continue;
      await expect(culprit.locator("dl")).toContainText(
        `${String(counts.mistake)} of ${String(all(counts))} had the mistake`,
        { timeout: 30_000 },
      );
    }
    // It can be started again only once the test is over.
    await expect(restart).toBeEnabled({ timeout: 15_000 });
    await expect(culprit).toContainText("Nothing was spent now");
    await expect(
      culprit.getByRole("button", { name: /Test (this item|again)/ }),
    ).toHaveCount(0);
    await shot("2-tested");
    await page.emulateMedia({ colorScheme: "dark" });
    await shot("2-tested-dark");
    await page.emulateMedia({ colorScheme: "light" });
  }
  await restart.click();

  // The other branch grows, and does not hide the errors.
  await expect(branches).toHaveCount(2, { timeout: 15_000 });
  await expect(branches.nth(1)).toContainText(
    "from step 3, without orders-old.service.ts",
  );
  await expect(codeLine.filter({ hasText: "throw new Error" })).toBeVisible();
  await expect(codeLine.filter({ hasText: "return null" })).toHaveCount(0);
  await shot("3-new-branch");
  await branches.nth(0).getByRole("button", { name: "Compare" }).click();
  const sides = page.locator("app-branch-compare .view-lines");
  await expect(sides.first()).toContainText("throw");
  await expect(sides.last()).toContainText("return");
  await shot("4-compared");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("4-compared-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await inTree("invoices.service.ts").click();
  await page.getByRole("button", { name: "Accept all" }).click();
  await expect(page.locator("app-file-tree .counts")).toHaveCount(0);

  // Leaving goes back to the start; nothing was asked nor saved.
  await page.getByRole("button", { name: "Leave" }).click();
  await expect(page.getByLabel("Anthropic API key")).toBeVisible();
  expect(
    await app.evaluate(() => (globalThis as { urls?: string[] }).urls),
  ).toEqual([]);
  expect(errors).toEqual([]);
  const log = new DatabaseSync(join(userData, "steps.db"), { readOnly: true });
  expect(log.prepare("SELECT count(*) AS n FROM steps").get()).toEqual({
    n: 0,
  });
  log.close();
});

test("the recorded test can also be played after starting again", async () => {
  const recording = JSON.parse(
    await readFile(RECORDED_SESSION, "utf8"),
  ) as Recording;
  test.skip(recording.testing.length === 0, "No test was recorded yet.");
  await launch();
  const context = page.getByRole("complementary", { name: "Context" });
  const branches = page.locator("app-branch-list li");
  const restart = context.getByRole("button", { name: "Restart from here" });
  const culprit = context
    .getByRole("listitem")
    .filter({ hasText: "orders-old.service.ts" });
  const mistake = page
    .locator("app-code-editor .view-line")
    .filter({ hasText: "return null" });
  await page.getByRole("button", { name: "Try a recorded session" }).click();
  await inTree("invoices.service.ts").click();
  await mistake.click();
  await culprit.getByRole("switch").click();
  await restart.click();
  await expect(branches).toHaveCount(2, { timeout: 15_000 });
  const back = branches.nth(0).getByRole("button", { name: "Switch" });
  await expect(back).toBeEnabled({ timeout: 15_000 });
  await back.click();

  // What was prepared is still there: the item is already off.
  await mistake.click();
  await expect(culprit.getByRole("switch")).not.toBeChecked();
  await expect(restart).toBeDisabled();
  await culprit.getByRole("button", { name: "Test this item" }).click();
  await culprit.getByRole("button", { name: "Run test" }).click();
  await expect(
    culprit.getByRole("button", { name: "Cancel test" }),
  ).toBeVisible();
  await expect(
    culprit.getByRole("button", { name: "Cancel test" }),
  ).toHaveCount(0, { timeout: 30_000 });
  await expect(culprit).toContainText("Nothing was spent now");
  await expect(restart).toBeDisabled();
  await expect(branches).toHaveCount(2);
});

test("starting again from a step makes a new branch from its files", async () => {
  const project = join(base, "my-project");
  await mkdir(project);
  await writeFile(join(project, "a.ts"), "export const a = 'one';\n");
  const script = join(base, "script.json");
  await writeFile(
    script,
    JSON.stringify({
      delayMs: 0,
      responses: [
        ...SCRIPT,
        edit("call-3", "a.ts", "one", "three"),
        says("Another way."),
      ],
    }),
  );
  await launch({ MANE_FAKE_MODEL: script });
  await saveKey();
  await chooseFolder(project);
  await page.getByRole("button", { name: "Open folder" }).click();
  await page.getByRole("button", { name: "a.ts" }).click();
  await ask("Change the value");
  await expect(page.getByText(/^Finished, /)).toBeVisible();
  await page.getByRole("button", { name: "Accept all" }).click();
  await expect(removed()).toHaveCount(0);
  const original = () => readFile(join(project, "a.ts"), "utf8");
  expect(await original()).toContain("two");
  const saved = [savedRequest(1), savedRequest(2), savedRequest(3)];

  const context = page.getByRole("complementary", { name: "Context" });
  // The model wrote after reading: switching the file off does not undo that.
  await steps().nth(2).getByRole("button").click();
  const warning = context.getByText(/^The model wrote after reading this/);
  await context.getByRole("switch").last().click();
  await expect(warning).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("trace.png") });
  await context.getByRole("switch").last().click();
  await expect(warning).toHaveCount(0);

  // From the line to its step, without the file that was read.
  await editorLine().click();
  await expect(context).toContainText("Given to the model at step 2");
  await context.getByRole("switch").last().click();
  await context.getByRole("button", { name: "Restart from here" }).click();
  // Something was accepted since then: asked first, nothing moves.
  await expect(context.getByRole("alert")).toContainText("decide again");
  await expect(steps()).toHaveCount(3);
  await context.getByRole("button", { name: "Restart anyway" }).click();

  await expect(steps()).toHaveCount(3);
  await expect(steps().nth(2)).toContainText("Another way.");
  await expect(editorLine()).toContainText("three");
  await expect(context).toBeHidden();
  // The file of the user is untouched: the difference is there to decide.
  expect(await original()).toContain("two");
  await expect(removed()).toContainText("two");
  // The old branch is as it was; the new one was sent without the file.
  expect([savedRequest(1), savedRequest(2), savedRequest(3)]).toEqual(saved);
  expect(JSON.stringify(savedRequest(4))).toContain("[content removed]");

  // The step says what it was given, and the item can be given back.
  await steps().nth(1).getByRole("button").click();
  await expect(context.getByRole("switch").last()).not.toBeChecked();
  await context.getByRole("switch").last().click();
  await expect(context).toContainText("on again");
  await page.screenshot({ path: test.info().outputPath("restarted.png") });

  // The script is over: the new branch fails, and the one before comes back.
  await context.getByRole("button", { name: "Restart from here" }).click();
  await context.getByRole("button", { name: "Restart anyway" }).click();
  await expect(page.getByText(/^The turn failed/)).toBeVisible();
  await expect(steps()).toHaveCount(3);
  await expect(steps().nth(2)).toContainText("Another way.");
  await expect(editorLine()).toContainText("three");

  // The two branches side by side, then the other one with its files.
  const branches = page.locator("app-branch-list li");
  await expect(branches).toHaveCount(2);
  await expect(branches.nth(1)).toContainText("from step 2, without a.ts");
  await branches.nth(0).getByRole("button", { name: "Compare" }).click();
  const sides = page.locator("app-branch-compare .view-lines");
  await expect(sides.first()).toContainText("three");
  await expect(sides.last()).toContainText("two");
  await page.screenshot({ path: test.info().outputPath("compared.png") });

  await branches.nth(0).getByRole("button", { name: "Switch" }).click();
  await expect(page.locator("app-branch-compare")).toHaveCount(0);
  await expect(steps().nth(2)).toContainText("I changed the value.");
  await expect(branches.nth(0)).toContainText("current");
  await expect(editorLine()).toContainText("two");
  await expect(removed()).toHaveCount(0);
  await branches.nth(1).getByRole("button", { name: "Switch" }).click();
  // The other branch does not have what was accepted: asked first.
  await expect(page.locator("app-workspace .talk [role=alert]")).toContainText(
    "decide again",
  );
  await expect(steps().nth(2)).toContainText("I changed the value.");
  await page.getByRole("button", { name: "Switch anyway" }).click();
  await expect(steps().nth(2)).toContainText("Another way.");
  await expect(editorLine()).toContainText("three");
  expect(await original()).toContain("two");
  await page.screenshot({ path: test.info().outputPath("branches.png") });
});

test("what the user writes is saved in the copy, and told apart", async () => {
  const project = join(base, "my-project");
  await mkdir(project);
  const before = "const a = 'one';\r\nlast();\r\n";
  await writeFile(join(project, "a.ts"), before);
  await writeFile(join(project, "b.ts"), "b\u200B();\n");
  const script = join(base, "script.json");
  await writeFile(
    script,
    JSON.stringify({ delayMs: 0, responses: [...SCRIPT, SCRIPT[2]] }),
  );
  await launch({ MANE_FAKE_MODEL: script });
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await saveKey();
  await chooseFolder(project);
  await page.getByRole("button", { name: "Open folder" }).click();
  await page.getByRole("button", { name: "a.ts" }).click();
  const original = () => readFile(join(project, "a.ts"), "utf8");
  const copy = async () => readFile(await copiedFile(), "utf8");
  const main = page.getByRole("main");
  const lines = page.locator(".monaco-editor .view-line");
  const mine = page.locator(".own-bar");
  const context = page.getByRole("complementary", { name: "Context" });

  // Before the agent did anything. Enter writes, and Tab too.
  await lines.nth(1).click();
  await page.keyboard.press("Home");
  await page.keyboard.type("mine();");
  await page.keyboard.press("Enter");
  await expect(mine).toHaveCount(1);
  await expect(block(2)).toHaveCount(1);
  // The bar may come from the saving before Enter: wait for the last one.
  await expect.poll(copy).toBe("const a = 'one';\r\nmine();\r\nlast();\r\n");
  expect(await original()).toBe(before);
  await page.keyboard.press("ArrowUp");
  await expect(main).toContainText("Line 2: written by you");
  // The caret and the undo steps are still there after saving.
  // The text and the new line are more than one step.
  for (let i = 0; i < 5; i++) await page.keyboard.press("Control+z");
  await expect(mine).toHaveCount(0);
  await expect.poll(copy).toBe(before);
  for (let i = 0; i < 5; i++) await page.keyboard.press("Control+y");
  await expect(mine).toHaveCount(1);

  // The keyboard can leave the editor when asked.
  await expect(main).toContainText("Tab indents");
  await page.keyboard.press("Control+m");
  await expect(main).toContainText("Tab moves on");
  await page.keyboard.press("Tab");
  await expect(page.locator(".monaco-editor.focused")).toHaveCount(0);
  await lines.first().click();
  await page.keyboard.press("Control+m");
  await expect(main).toContainText("Tab indents");

  // The agent changes another line: each one keeps its author.
  await ask("Change the value");
  await expect(page.getByText(/^Finished, /)).toBeVisible();
  await expect(lines.first()).toContainText("two");
  await expect(page.locator(".added-bar")).toHaveCount(1);
  await expect(mine).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath("authors.png") });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: test.info().outputPath("authors-dark.png") });
  await page.emulateMedia({ colorScheme: "light" });
  await lines.first().click();
  await expect(main).toContainText("Line 1: written at step 2");
  await expect(context).toBeVisible();

  // Sent at once: what was just typed goes with it, and the agent is told.
  await lines.nth(2).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" // secret");
  await ask("Go on");
  await expect(steps()).toHaveCount(4);
  await expect(page.getByText(/^Finished, /)).toBeVisible();
  const sent = JSON.stringify(savedRequest(4));
  expect(sent).toContain("The user changed a.ts");
  expect(sent).not.toContain("secret");
  expect(await copy()).toContain("last(); // secret\r\n");
  expect(await original()).toBe(before);

  // What cannot be seen is not written, nor a file that has some.
  await lines.nth(2).click();
  await page.keyboard.press("End");
  await page.keyboard.insertText("\u200B!");
  await expect(main.getByText("Invisible characters were taken")).toBeVisible();
  await expect.poll(copy).toContain("// secret!\r\n");
  await inTree("b.ts").click();
  await expect(main).toContainText("Read only");
  await lines.first().click();
  await page.keyboard.type("x");
  await expect(lines.first()).toHaveText("b⟨U+200B⟩();");

  // Only accepting reaches the file of the user.
  await inTree("a.ts").click();
  await page.getByRole("button", { name: "Accept all" }).click();
  await expect(page.locator("app-file-tree .counts")).toHaveCount(0);
  expect(await original()).toBe(
    "const a = 'two';\r\nmine();\r\nlast(); // secret!\r\n",
  );

  // Closing right after a character: there is something to decide.
  await lines.first().click();
  await page.keyboard.type("x");
  await pressClose();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  expect(errors).toEqual([]);
});

test("what cannot be saved is kept, or discarded when asked", async () => {
  await openWithModel(0);
  await expect(editorLine()).toContainText("one");
  // Another program changes the copy: nothing is written over it.
  await writeFile(await copiedFile(), "other();\n");
  await editorLine().click();
  await page.keyboard.press("Home");
  await page.keyboard.type("mine ");
  const problem = page.getByText("what you typed is not saved");
  await expect(problem).toBeVisible();
  // Neither a message nor another file leaves it behind.
  await ask("Change the value");
  await expect(problem).toBeVisible();
  await expect(steps()).toHaveCount(0);
  await expect(editorLine()).toContainText("mine");
  expect(await readFile(await copiedFile(), "utf8")).toBe("other();\n");
  await page.getByRole("button", { name: "Discard what I typed" }).click();
  await expect(editorLine()).toContainText("other");
  await expect(problem).toHaveCount(0);
});

/** What the close button of the window does. */
const pressClose = () =>
  app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });

const isMinimized = () =>
  app.evaluate(
    ({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.isMinimized() ?? false,
  );

test("closing with a change left to decide asks first", async () => {
  await openWithModel(0);
  await ask("Change the value");
  await expect(page.getByText(/^Finished, /)).toBeVisible();
  const question = page.getByRole("alertdialog");

  // Minimized: the question must bring the window back.
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.minimize();
  });
  await expect.poll(isMinimized).toBe(true);
  await pressClose();
  await expect(question).toContainText("you will not see them again");
  await expect.poll(isMinimized).toBe(false);
  // The second half of a double click does not close.
  await pressClose();
  await expect(question).toBeVisible();
  await page.getByRole("button", { name: "Keep open" }).click();
  await expect(question).toHaveCount(0);

  await pressClose();
  const closed = app.waitForEvent("close");
  await page.getByRole("button", { name: "Close anyway" }).click();
  await closed;
});

test("quitting with nothing to decide does not ask", async () => {
  await openWithModel(0);
  const closed = app.waitForEvent("close");
  await app.evaluate(({ app: a }) => {
    setImmediate(() => {
      a.quit();
    });
  });
  await closed;
});
