// The part of Monaco the app uses: the editor and syntax colouring. The
// language services are left out: without the whole project (dependencies are
// not copied) they would report errors that are not there.
import "monaco-editor/features/register.all";
import "monaco-editor/languages/definitions/register.all";
import * as monaco from "monaco-editor/editor";

self.MonacoEnvironment = {
  getWorker: () =>
    new Worker(new URL("./editor.worker", import.meta.url), { type: "module" }),
};

const dark = window.matchMedia("(prefers-color-scheme: dark)");

/** Gives the editor the colours of the app, written once in styles.css. */
function applyTheme(): void {
  const styles = getComputedStyle(document.documentElement);
  const color = (name: string) => styles.getPropertyValue(`--${name}`).trim();
  const token = (name: string, from: string) => ({
    token: name,
    foreground: color(from).slice(1),
  });
  const clear = "#00000000";
  monaco.editor.defineTheme("mane", {
    base: dark.matches ? "vs-dark" : "vs",
    // Some colours of the base theme are too light to be read well.
    inherit: false,
    rules: [
      token("", "ink"),
      token("delimiter", "ink"),
      token("identifier", "ink"),
      token("comment", "muted"),
      token("keyword", "keyword"),
      token("string", "string"),
      token("type", "type"),
      token("number", "type"),
      token("annotation", "type"),
      token("tag", "keyword"),
      token("attribute.name", "type"),
      token("attribute.value", "string"),
      token("regexp", "string"),
      token("constant", "type"),
    ],
    colors: {
      "editor.background": color("code"),
      "editor.foreground": color("ink"),
      "editorLineNumber.foreground": color("muted"),
      "editorLineNumber.activeForeground": color("ink"),
      "editor.lineHighlightBorder": color("rule"),
      "editorCursor.foreground": color("ink"),
      // The marks of Monaco are grey or orange: the text on them is hard to read.
      "editor.selectionBackground": color("selection"),
      "editor.inactiveSelectionBackground": color("selection"),
      "editor.selectionHighlightBackground": clear,
      "editor.selectionHighlightBorder": color("edge"),
      "editor.wordHighlightBackground": clear,
      "editor.wordHighlightBorder": color("edge"),
      "editor.wordHighlightStrongBackground": clear,
      "editor.wordHighlightStrongBorder": color("edge"),
      "editor.wordHighlightTextBackground": clear,
      "editor.wordHighlightTextBorder": color("edge"),
      "editor.rangeHighlightBackground": clear,
      "editor.findMatchBackground": color("selection"),
      "editor.findMatchBorder": color("ink"),
      "editor.findMatchHighlightBackground": clear,
      "editor.findMatchHighlightBorder": color("edge"),
      "editorWidget.background": color("raised"),
      "editorWidget.border": color("edge"),
      focusBorder: color("focus"),
      // Of the comparison of two branches.
      "diffEditor.insertedLineBackground": color("add-bg"),
      "diffEditor.removedLineBackground": color("del-bg"),
      "diffEditor.insertedTextBackground": clear,
      "diffEditor.removedTextBackground": clear,
      "diffEditor.insertedTextBorder": color("add"),
      "diffEditor.removedTextBorder": color("del"),
      "diffEditor.border": color("rule"),
      "diffEditor.diagonalFill": color("rule"),
    },
  });
  monaco.editor.setTheme("mane");
}

/** Follows the system from now on. Called with the first editor. */
let themed = false;
export function followTheme(): void {
  if (themed) return;
  themed = true;
  applyTheme();
  dark.addEventListener("change", applyTheme);
}

export { monaco };
