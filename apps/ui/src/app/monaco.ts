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
      token("", "text"),
      token("delimiter", "text"),
      token("identifier", "text"),
      token("comment", "syn-comment"),
      token("keyword", "syn-keyword"),
      token("string", "syn-string"),
      token("type", "syn-type"),
      token("number", "syn-number"),
      token("annotation", "syn-type"),
      token("tag", "syn-keyword"),
      token("attribute.name", "syn-type"),
      token("attribute.value", "syn-string"),
      token("regexp", "syn-string"),
      token("constant", "syn-type"),
      token("predefined", "syn-function"),
    ],
    colors: {
      "editor.background": color("surface"),
      "editor.foreground": color("text"),
      "editorLineNumber.foreground": color("text-subtle"),
      "editorLineNumber.activeForeground": color("text"),
      "editor.lineHighlightBorder": color("border"),
      "editorCursor.foreground": color("text"),
      // The marks of Monaco are grey or orange: the text on them is hard to read.
      "editor.selectionBackground": color("selected-bg"),
      "editor.inactiveSelectionBackground": color("selected-bg"),
      "editor.selectionHighlightBackground": clear,
      "editor.selectionHighlightBorder": color("border-strong"),
      "editor.wordHighlightBackground": clear,
      "editor.wordHighlightBorder": color("border-strong"),
      "editor.wordHighlightStrongBackground": clear,
      "editor.wordHighlightStrongBorder": color("border-strong"),
      "editor.wordHighlightTextBackground": clear,
      "editor.wordHighlightTextBorder": color("border-strong"),
      "editor.rangeHighlightBackground": clear,
      "editor.findMatchBackground": color("selected-bg"),
      "editor.findMatchBorder": color("text"),
      "editor.findMatchHighlightBackground": clear,
      "editor.findMatchHighlightBorder": color("border-strong"),
      "editorWidget.background": color("raised"),
      "editorWidget.border": color("border-strong"),
      focusBorder: color("focus"),
      // Of the comparison of two branches.
      "diffEditor.insertedLineBackground": color("added-bg"),
      "diffEditor.removedLineBackground": color("removed-bg"),
      "diffEditor.insertedTextBackground": clear,
      "diffEditor.removedTextBackground": clear,
      "diffEditor.insertedTextBorder": color("added"),
      "diffEditor.removedTextBorder": color("removed"),
      "diffEditor.border": color("border"),
      "diffEditor.diagonalFill": color("border"),
    },
  });
  monaco.editor.setTheme("mane");
}

/** Monaco gives brackets colours of its own, which mean nothing here. */
export function plainBrackets(
  model: monaco.editor.ITextModel,
): monaco.editor.ITextModel {
  model.updateOptions({
    bracketColorizationOptions: {
      enabled: false,
      independentColorPoolPerBracketType: false,
    },
  });
  return model;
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
