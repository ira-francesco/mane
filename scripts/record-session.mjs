// `npm run record:session`: plays the saved answers of the model in the real
// app, and writes what its window receives. No network, no costs. The folders
// it works in are left in the temporary folder of the system.
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { _electron as electron } from "@playwright/test";
import { recordingSchema } from "../packages/shared/dist/index.js";

const root = join(import.meta.dirname, "..");
const answers = JSON.parse(
  await readFile(join(root, "recordings/invoices.json"), "utf8"),
);
// Paid for later, on the same step: see `npm run record:test`.
const testFile = join(root, "recordings/invoices-test.json");
const tested = existsSync(testFile)
  ? JSON.parse(await readFile(testFile, "utf8"))
  : null;
const target = join(root, "apps/ui/src/recorded/session.json");
const KEY = "sk-test-FAKE-0123456789";

const base = await mkdtemp(join(tmpdir(), "mane-session-"));
const project = join(base, "shop");
for (const [path, content] of Object.entries(answers.project)) {
  await mkdir(dirname(join(project, path)), { recursive: true });
  await writeFile(join(project, path), content);
}
const script = join(base, "script.json");
// Slow enough to read every file between one step and the next.
await writeFile(
  script,
  JSON.stringify({
    delayMs: 2000,
    responses: answers.responses,
    answers: tested?.answers ?? [],
  }),
);

const app = await electron.launch({
  args: [join(root, "apps/desktop"), `--user-data-dir=${join(base, "data")}`],
  env: { ...process.env, MANE_FAKE_MODEL: script },
});
try {
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: false, filePaths: [folder] });
  }, project);
  const page = await app.firstWindow();

  const recording = await page.evaluate(
    async ({ key, message, restart, rule }) => {
      const api = globalThis.agentApi;
      const wait = (ms) => new Promise((done) => setTimeout(done, ms));
      const until = async (test) => {
        for (let i = 0; i < 300; i++) {
          const state = await api.getState();
          if (test(state)) return state;
          await wait(100);
        }
        throw new Error("It took too long.");
      };
      const check = ({ error }) => {
        if (error) throw new Error(error);
      };
      const view = async (state) => {
        const files = {};
        for (const path of (await api.listFiles()).files) {
          files[path] = await api.readFile(path);
        }
        return { state, files, changes: await api.listChanges() };
      };
      const ended = (state) => state.turn && state.turn.status !== "running";

      await until((state) => state.agent === "running" && state.git);
      check(await api.setApiKey(key));
      check(await api.openFolder(false));
      check(await api.sendMessage(message));
      const first = await view(await until(ended));

      const stepId = first.state.steps[restart.step - 1].id;
      const { context } = await api.readStep(stepId);
      const item = context.items.find(
        ({ kind, source }) => kind === "file" && source === restart.without,
      );
      const changes = [{ itemId: item.id, state: "off" }];
      const { request: preview } = await api.previewStep(stepId, changes);

      const growing = [];
      let queue = Promise.resolve();
      let last = "";
      const stop = api.onState((state) => {
        queue = queue.then(async () => {
          const text = JSON.stringify(state);
          if (text === last) return;
          last = text;
          growing.push(await view(state));
        });
      });
      check(await api.restartFrom(stepId, changes, false));
      const second = await until(
        (state) => state.branches.length === 2 && ended(state),
      );
      await wait(1000);
      await queue;
      stop();

      const contexts = {};
      for (const { id } of [...first.state.steps, ...second.steps]) {
        contexts[id] = (await api.readStep(id)).context;
      }
      const [one, two] = second.branches.map(({ id }) => id);
      const comparisons = {};
      comparisons[one] = (await api.compareBranch(one)).files;
      check(await api.switchBranch(one, false));
      const firstAgain = await view(
        await until((state) => state.branches[0].active),
      );
      comparisons[two] = (await api.compareBranch(two)).files;

      // Last: only now the answers left are those of the test.
      const testing = [];
      if (rule) {
        const stopTest = api.onState(({ tests }) => {
          const test = tests.at(-1);
          const text = JSON.stringify(test);
          if (!test || text === JSON.stringify(testing.at(-1))) return;
          testing.push(test);
        });
        check(await api.startTest(stepId, item.id, rule));
        await until(({ tests }) => tests.at(-1)?.status !== "pending");
        await wait(500);
        stopTest();
      }
      return {
        first,
        restart: { stepId, changes, preview },
        growing,
        firstAgain,
        contexts,
        comparisons,
        testing,
      };
    },
    {
      key: KEY,
      message: answers.message,
      restart: answers.restart,
      rule: tested?.rule ?? null,
    },
  );

  recordingSchema.parse(recording);
  if (tested) {
    const { status, message, verdict, counts } = recording.testing.at(-1);
    if (
      status !== "done" ||
      !isDeepStrictEqual({ verdict, counts }, tested.result)
    ) {
      throw new Error(`The test came out in another way: ${status} ${message}`);
    }
  }
  const text = `${JSON.stringify(recording, null, 1)}\n`;
  // It is published: nothing of this computer may be in it.
  for (const word of [KEY, basename(base), basename(homedir())]) {
    if (text.toLowerCase().includes(word.toLowerCase())) {
      throw new Error("The recording holds something of this computer.");
    }
  }
  await writeFile(target, text);
  console.log(`Written: ${target} (${text.length} characters)`);
  for (const { state, files } of recording.growing) {
    const steps = state.steps.map(({ status }) => status).join(", ");
    console.log(`  ${state.turn?.status}: ${steps} | ${Object.keys(files)}`);
  }
} finally {
  // Without asking about the changes left to decide.
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => undefined);
}
