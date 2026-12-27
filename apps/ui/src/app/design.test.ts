import { expect, it } from "vitest";
import styles from "../styles.css?raw";

const sources = import.meta.glob(["./*.ts", "!./*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const [light = "", dark = ""] = styles.split("@media (prefers-color-scheme");
const read = (css: string) =>
  new Map(
    [...css.matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g)].map(
      ([, name = "", value = ""]) => [name, value] as const,
    ),
  );
const themes = { light: read(light), dark: read(dark) };

function luminance(color: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const part = parseInt(color.slice(start, start + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: string, other: string): number {
  const [low = 0, high = 0] = [luminance(one), luminance(other)].sort(
    (a, b) => a - b,
  );
  return (high + 0.05) / (low + 0.05);
}

const GROUNDS = ["bg", "surface", "raised", "sunken", "selected-bg"];
const CODE_GROUNDS = ["surface", "selected-bg", "added-bg", "removed-bg"];
const CODE = ["keyword", "string", "function", "type", "number", "comment"];
/** What is written or drawn, on what, and the least contrast. */
const PAIRS: [string[], string[], number][] = [
  [["text", "text-muted", "text-subtle", "focus"], GROUNDS, 4.5],
  [["text", ...CODE.map((name) => `syn-${name}`)], CODE_GROUNDS, 4.5],
  [["text-subtle"], CODE_GROUNDS, 4.5],
  [["added", "removed"], ["surface", "selected-bg"], 4.5],
  [["added"], ["added-bg"], 4.5],
  [["removed"], ["removed-bg"], 4.5],
  [["text", "warning"], ["warning-bg"], 4.5],
  [["warning"], GROUNDS, 4.5],
  [["branch"], ["branch-bg"], 4.5],
  [["on-primary"], ["primary", "primary-hover"], 4.5],
  // The number of the chosen line.
  [["surface"], ["focus"], 4.5],
  [["cause-text"], ["cause-bg"], 4.5],
  [["on-cause"], ["cause"], 4.5],
  [["border-strong"], [...GROUNDS, "warning-bg"], 3],
  [["cause"], ["surface"], 3],
];

it("has the same colours in both themes", () => {
  expect([...themes.dark.keys()]).toEqual([...themes.light.keys()]);
});

it.each(["light", "dark"] as const)("can be read in the %s theme", (theme) => {
  const color = (name: string) => {
    const value = themes[theme].get(name);
    if (!value) throw new Error(`No colour is called ${name}`);
    return value;
  };
  const tooLow = PAIRS.flatMap(([fronts, grounds, least]) =>
    fronts.flatMap((front) =>
      grounds
        .map((ground) => ({
          pair: `${front} on ${ground}`,
          value: contrast(color(front), color(ground)),
        }))
        .filter(({ value }) => value < least),
    ),
  );
  expect(tooLow).toEqual([]);
});

it("takes every colour from styles.css, by a name that is there", () => {
  const files = Object.entries(sources);
  expect(files.length).toBeGreaterThan(10);
  const named = new Set(
    [...styles.matchAll(/^\s*--([a-z0-9-]+):/gm)].map(([, name]) => name),
  );
  // The widths of the panels, set by the workspace.
  named.add("left").add("right");
  for (const [file, text] of [...files, ["styles.css", styles] as const]) {
    const used = [...text.matchAll(/var\(--([a-z0-9-]+)/g)].map(
      ([, name]) => name,
    );
    expect([file, used.filter((name) => !named.has(name))]).toEqual([file, []]);
    if (file === "styles.css") continue;
    const written = [
      ...text.matchAll(/#[0-9a-f]{3,8}\b(?<!#0{8})|\b(?:rgb|hsl)a?\(/gi),
    ].map(([color]) => color);
    expect([file, written]).toEqual([file, []]);
  }
});

it("uses orange only for a cause", () => {
  const orange = /var\(--(?:on-)?cause/;
  const files = Object.entries(sources).filter(([, text]) => orange.test(text));
  expect(files.map(([file]) => file).sort()).toEqual([
    "./context-panel.ts",
    // An example, where the cause is known.
    "./first-start.ts",
    "./item-test.ts",
    "./strands.ts",
  ]);
  expect(styles).not.toMatch(orange);
  for (const [file, text] of files) {
    const rules = [...text.matchAll(/([^{};]*)\{([^{}]*)\}/g)].filter(
      ([, , body = ""]) => orange.test(body),
    );
    expect(rules.length).toBeGreaterThan(0);
    for (const [, selector] of rules) {
      expect([file, selector]).toEqual([
        file,
        expect.stringMatching(/\.cause\s*$/),
      ]);
    }
    // No use outside the rules just looked at.
    const inRules = rules.map(([, , body]) => body).join("");
    const count = (one: string) => one.split(/var\(--(?:on-)?cause/).length;
    expect([file, count(text)]).toEqual([file, count(inRules)]);
  }
});
