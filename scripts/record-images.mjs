// Part of `npm run record:media`: takes the pictures of the features for the
// README, from the recorded session in the real app. No network, no costs.
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron as electron } from "@playwright/test";

const root = join(import.meta.dirname, "..");
const target = join(root, "docs/media");
const base = await mkdtemp(join(tmpdir(), "mane-images-"));
await mkdir(target, { recursive: true });

const app = await electron.launch({
  args: [
    join(root, "apps/desktop"),
    `--user-data-dir=${join(base, "data")}`,
    // Twice the size: they stay sharp on any screen.
    "--force-device-scale-factor=2",
  ],
});
try {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1040, 800);
  });
  await page.emulateMedia({ colorScheme: "light" });

  /** The part of the window at the right of the files, from this height. */
  const shoot = async (name, top) => {
    await page.mouse.move(4, 4);
    await page.waitForTimeout(700);
    await page.screenshot({
      path: join(target, `${name}.png`),
      clip: { x: 277, y: top, width: 763, height: 477 },
    });
    console.log(`Written: ${name}.png`);
  };
  const line = (hasText) =>
    page.locator("app-code-editor .view-line").filter({ hasText });
  const context = page.getByRole("complementary", { name: "Context" });
  const branches = page.locator("app-branch-list li");

  await page.getByRole("button", { name: "Try a recorded session" }).click();
  await page
    .locator("app-file-tree")
    .getByRole("button", { name: "invoices.service.ts" })
    .click();
  await line("return null").click();
  const culprit = context
    .getByRole("listitem")
    .filter({ hasText: "orders-old.service.ts" });
  await culprit.waitFor();
  await shoot("trace", 46);
  await culprit.getByRole("switch").click();
  await shoot("switch-off", 322);
  await culprit.getByRole("button", { name: "Test this item" }).click();
  await culprit.getByRole("button", { name: "Run test" }).click();
  const outcome = culprit.getByText("Probable cause");
  await outcome.waitFor({ timeout: 20_000 });
  await context
    .locator("button:enabled", { hasText: "Restart from here" })
    .waitFor();
  await culprit.scrollIntoViewIfNeeded();
  await shoot("test", 200);
  await context.getByRole("button", { name: "Restart from here" }).click();
  await line("throw new Error").first().waitFor({ timeout: 20_000 });
  // Nothing can be accepted until the turn is over.
  await page
    .locator("button:enabled", { hasText: "Accept all" })
    .waitFor({ timeout: 20_000 });
  await shoot("accept", 46);
  await branches.nth(0).getByRole("button", { name: "Compare" }).click();
  await page.locator("app-branch-compare .view-lines").first().waitFor();
  await shoot("compare", 46);
} finally {
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => undefined);
  await rm(base, { recursive: true, force: true, maxRetries: 20 });
}
