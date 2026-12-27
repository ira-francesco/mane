// Part of `npm run record:media`: follows the recorded session in the real app and makes
// the animation of the README. No network, no costs. It needs `ffmpeg`.
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "@playwright/test";

const root = join(import.meta.dirname, "..");
const target = join(root, "docs/media/mane.gif");
const base = await mkdtemp(join(tmpdir(), "mane-gif-"));

/** The pictures, each with the seconds it stays on the screen. */
const frames = [];

const app = await electron.launch({
  args: [
    join(root, "apps/desktop"),
    `--user-data-dir=${join(base, "data")}`,
    "--force-device-scale-factor=1",
  ],
});
try {
  const page = await app.firstWindow();
  await page.emulateMedia({ colorScheme: "light" });

  const shoot = async (seconds) => {
    const file = `${String(frames.length).padStart(4, "0")}.png`;
    await page.screenshot({ path: join(base, file) });
    frames.push({ file, seconds });
  };
  // Pictures of a page have no pointer: one is drawn on top of it.
  let pointer = { x: 600, y: 700 };
  const point = async (to) => {
    pointer = to;
    await page.evaluate(({ x, y }) => {
      const id = "recorded-pointer";
      let mark = globalThis.document.getElementById(id);
      if (!mark) {
        mark = globalThis.document.createElement("div");
        mark.id = id;
        Object.assign(mark.style, {
          position: "fixed",
          zIndex: "99999",
          width: "14px",
          height: "20px",
          background: "black",
          filter: "drop-shadow(0 0 1px white) drop-shadow(0 0 1px white)",
          clipPath:
            "polygon(0 0, 0 80%, 28% 62%, 48% 100%, 66% 92%, 48% 57%, 88% 57%)",
          pointerEvents: "none",
        });
        globalThis.document.body.append(mark);
      }
      mark.style.left = `${x}px`;
      mark.style.top = `${y}px`;
    }, to);
  };
  const click = async (locator, seconds) => {
    await locator.waitFor();
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) throw new Error("Nothing to click.");
    const to = {
      x: box.x + Math.min(box.width / 2, 60),
      y: box.y + box.height / 2,
    };
    const from = pointer;
    for (let i = 1; i <= 6; i++) {
      const part = 1 - (1 - i / 6) ** 2;
      await point({
        x: from.x + (to.x - from.x) * part,
        y: from.y + (to.y - from.y) * part,
      });
      await shoot(i === 6 ? 0.5 : 0.07);
    }
    await page.mouse.click(to.x, to.y);
    await page.waitForTimeout(500);
    await shoot(seconds);
  };

  const button = (name) => page.getByRole("button", { name });
  const inTree = (name) =>
    page.locator("app-file-tree").getByRole("button", { name });
  const line = (hasText) =>
    page.locator("app-code-editor .view-line").filter({ hasText });
  const context = page.getByRole("complementary", { name: "Context" });
  const branches = page.locator("app-branch-list li");

  await button("Try a recorded session").waitFor();
  await point(pointer);
  await shoot(1);
  await click(button("Try a recorded session"), 1.5);
  await click(inTree("invoices.service.ts"), 2.5);
  // The mistake, and what the model had in front of it.
  await click(line("return null"), 4);
  await click(
    context
      .getByRole("listitem")
      .filter({ hasText: "orders-old.service.ts" })
      .getByRole("switch"),
    2.5,
  );
  // Is it really the cause? The request is repeated with and without it.
  await click(context.getByRole("button", { name: "Test this item" }), 2);
  await click(context.getByRole("button", { name: "Run test" }), 0.3);
  const outcome = context.getByText("Probable cause");
  for (let i = 0; i < 40 && (await outcome.count()) === 0; i++) {
    await page.waitForTimeout(250);
    await shoot(0.3);
  }
  await outcome.waitFor();
  await page.waitForTimeout(500);
  await shoot(4);
  await click(context.getByRole("button", { name: "Restart from here" }), 0.4);
  for (let i = 0; i < 40; i++) {
    if (await line("throw new Error").count()) break;
    await page.waitForTimeout(300);
    await shoot(0.4);
  }
  await line("throw new Error").first().waitFor();
  await page.waitForTimeout(1000);
  await shoot(3.5);
  await click(branches.nth(0).getByRole("button", { name: "Compare" }), 1);
  await page.waitForTimeout(500);
  await shoot(5);

  const list = frames.flatMap(({ file, seconds }) => [
    `file '${file}'`,
    `duration ${seconds}`,
  ]);
  // Without its name again, the last picture would last an instant.
  list.push(`file '${frames.at(-1).file}'`);
  await writeFile(join(base, "list.txt"), list.join("\n"));
  await mkdir(join(root, "docs/media"), { recursive: true });
  const made = spawnSync(
    "ffmpeg",
    [
      ...["-y", "-loglevel", "error", "-f", "concat", "-i", "list.txt"],
      ...["-filter_complex"],
      "split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
      ...["-fps_mode", "vfr", target],
    ],
    { cwd: base, stdio: "inherit" },
  );
  if (made.error) throw made.error;
  if (made.status !== 0) throw new Error("ffmpeg failed.");
  const seconds = frames.reduce((sum, frame) => sum + frame.seconds, 0);
  const { size } = await stat(target);
  console.log(
    `Written: ${target} (${seconds.toFixed(0)} s, ${(size / 1e6).toFixed(1)} MB)`,
  );
} finally {
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => undefined);
  await rm(base, { recursive: true, force: true, maxRetries: 20 });
}
