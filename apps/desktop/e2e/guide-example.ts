// The guide example of docs/prodotto.md: the project, and what the fake model
// answers. The answers are written by us: they show what the app does, not that
// a model changes its mind. That was measured in phase 0, with the real one.

export const usage = { input_tokens: 100, output_tokens: 10 };

export const use = (id: string, name: string, input: object) => ({
  content: [{ type: "tool_use", id, name, input }],
  stop_reason: "tool_use",
  usage,
});

export const edit = (id: string, path: string, from: string, to: string) =>
  use(id, "edit_file", { path, old_text: from, new_text: to });

export const says = (text: string) => ({
  content: [{ type: "text", text }],
  stop_reason: "end_turn",
  usage,
});

export const MESSAGE =
  "Create a UsersService that keeps a list of users in memory";

export const OLD_SERVICE = [
  "import { BehaviorSubject } from 'rxjs';",
  "",
  "export class OrdersService {",
  "  readonly orders$ = new BehaviorSubject<string[]>([]);",
  "}",
  "",
].join("\r\n");

export const INDEX = "export * from './orders-old.service';\r\n";
export const INDEX_AFTER = `${INDEX}export * from './users.service';\r\n`;

/** Copied from the old service, while the user wanted signals. */
export const WRONG_SERVICE = [
  "import { BehaviorSubject } from 'rxjs';",
  "",
  "export class UsersService {",
  "  readonly users$ = new BehaviorSubject<string[]>([]);",
  "}",
  "",
].join("\n");

export const RIGHT_SERVICE = [
  "import { signal } from '@angular/core';",
  "",
  "export class UsersService {",
  "  readonly users = signal<string[]>([]);",
  "}",
  "",
].join("\n");

const readOldService = (id: string) =>
  use(id, "read_file", { path: "src/app/orders-old.service.ts" });

const writeService = (id: string, service: string) => [
  edit(`${id}-service`, "src/app/users.service.ts", "", service),
  // Written with \n: the tool keeps the CRLF endings of the file.
  edit(
    `${id}-index`,
    "src/app/index.ts",
    "export * from './orders-old.service';\n",
    "export * from './orders-old.service';\nexport * from './users.service';\n",
  ),
  says("I created UsersService."),
];

/** Four steps: the old service is read at the first one. */
export const FIRST_BRANCH = [
  readOldService("first-read"),
  ...writeService("first", WRONG_SERVICE),
];

/** Starting again from the second step. It asks for the old service again. */
export const SECOND_BRANCH = [
  readOldService("second-read"),
  ...writeService("second", RIGHT_SERVICE),
];
