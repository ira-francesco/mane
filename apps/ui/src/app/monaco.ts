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

export { monaco };
