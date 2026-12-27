import { readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  acceptBlock,
  acceptFile,
  BlockNotFoundError,
  changeBlocks,
  ConflictError,
  decide,
  listChanges,
  rejectBlock,
  useOriginal,
  type ReviewFolders,
} from "./review.js";
import { UnsafePathError } from "./safe-path.js";
import {
  canLinkFiles,
  linkDirectory,
  makeTempDir,
  removeDir,
  writeFiles,
} from "./test-helpers.js";
import { MAX_FILE_BYTES } from "./working-copy.js";

const fileLinks = await canLinkFiles();

// CRLF, a byte order mark and no final newline: all must survive.
const BEFORE = "\uFEFFone\r\ntwo\r\nthree\r\nfour\r\nfive\r\nsix\r\nlast";
const AFTER = "\uFEFFone\r\nTWO\r\nthree\r\nfour\r\nfive\r\nSIX\r\nlast";

let root: string;
let folders: ReviewFolders;

beforeEach(async () => {
  root = await makeTempDir();
  folders = {
    base: join(root, "base"),
    copy: join(root, "copy"),
    original: join(root, "original"),
  };
  await writeFiles(folders.base, { "src/a.ts": BEFORE });
  await writeFiles(folders.copy, { "src/a.ts": AFTER });
  await writeFiles(folders.original, { "src/a.ts": BEFORE });
});

afterEach(async () => {
  await removeDir(root);
});

const read = (folder: keyof ReviewFolders, path = "src/a.ts") =>
  readFile(join(folders[folder], path), "utf8");

async function blockIds(path = "src/a.ts"): Promise<string[]> {
  const change = (await listChanges(folders)).find((c) => c.path === path);
  return change?.blocks.map((block) => block.id) ?? [];
}

async function firstBlock(path = "src/a.ts"): Promise<string> {
  const [id] = await blockIds(path);
  if (!id) throw new Error("No block.");
  return id;
}

describe("changeBlocks", () => {
  it("gives one block for every changed part, with its surroundings", () => {
    expect(changeBlocks(BEFORE, AFTER)).toMatchObject([
      {
        startLine: 2,
        removed: ["two"],
        added: ["TWO"],
        before: ["one"],
        after: ["three", "four"],
      },
      { startLine: 6, removed: ["six"], added: ["SIX"] },
    ]);
  });

  it("changes nothing for an unknown block", () => {
    expect(decide(BEFORE, AFTER, "nope", "accept")).toBeNull();
  });
});

describe("acceptBlock", () => {
  it("writes only that block, byte for byte", async () => {
    await acceptBlock(folders, "src/a.ts", await firstBlock());

    expect(await read("original")).toBe(BEFORE.replace("two", "TWO"));
    expect(await read("base")).toBe(BEFORE.replace("two", "TWO"));
    expect(await read("copy")).toBe(AFTER);
    expect(await blockIds()).toHaveLength(1);
    // No temporary file is left beside the user's file.
    expect(await readdir(join(folders.original, "src"))).toEqual(["a.ts"]);
  });

  it("ends with the file of the copy once every block is accepted", async () => {
    await acceptBlock(folders, "src/a.ts", await firstBlock());
    await acceptBlock(folders, "src/a.ts", await firstBlock());

    expect(await read("original")).toBe(AFTER);
    expect(await listChanges(folders)).toEqual([]);
  });

  it("writes nothing if the file changed outside the app", async () => {
    const id = await firstBlock();
    await writeFile(join(folders.original, "src", "a.ts"), "mine");

    expect((await listChanges(folders))[0]?.conflict).toBe(true);
    await expect(acceptBlock(folders, "src/a.ts", id)).rejects.toThrow(
      ConflictError,
    );
    expect(await read("original")).toBe("mine");
    expect(await read("base")).toBe(BEFORE);
  });

  it("creates a new file, in a new folder", async () => {
    await writeFiles(folders.copy, { "new/b.ts": "hello\n" });

    await acceptBlock(folders, "new/b.ts", await firstBlock("new/b.ts"));

    expect(await read("original", "new/b.ts")).toBe("hello\n");
  });

  it("does not overwrite a file that appeared in the meantime", async () => {
    await writeFiles(folders.copy, { "b.ts": "from the agent" });
    await writeFiles(folders.original, { "b.ts": "from the user" });

    await expect(
      acceptBlock(folders, "b.ts", await firstBlock("b.ts")),
    ).rejects.toThrow(ConflictError);
    expect(await read("original", "b.ts")).toBe("from the user");
  });

  it.each(["../outside.ts", ".env", ".git/config"])(
    "refuses %s",
    async (path) => {
      await expect(acceptBlock(folders, path, "any")).rejects.toThrow(
        UnsafePathError,
      );
    },
  );

  it("does not write through a folder that became a link", async () => {
    const id = await firstBlock();
    const outside = join(root, "outside");
    await writeFiles(outside, { "a.ts": BEFORE });
    await removeDir(join(folders.original, "src"));
    await linkDirectory(outside, join(folders.original, "src"));

    await expect(acceptBlock(folders, "src/a.ts", id)).rejects.toThrow(
      UnsafePathError,
    );
    expect(await readFile(join(outside, "a.ts"), "utf8")).toBe(BEFORE);
  });

  it.skipIf(!fileLinks)("does not write through a file link", async () => {
    const id = await firstBlock();
    await writeFiles(folders.original, { "other.ts": BEFORE });
    await removeDir(join(folders.original, "src", "a.ts"));
    await symlink(
      join(folders.original, "other.ts"),
      join(folders.original, "src", "a.ts"),
      "file",
    );

    await expect(acceptBlock(folders, "src/a.ts", id)).rejects.toThrow(
      ConflictError,
    );
  });
});

describe("acceptFile", () => {
  it("writes every block at once, byte for byte", async () => {
    await acceptFile(folders, "src/a.ts", await blockIds());
    expect(await read("original")).toBe(AFTER);
    expect(await listChanges(folders)).toEqual([]);
  });

  it("writes nothing that the user was not shown", async () => {
    const shown = await blockIds();
    await writeFile(
      join(folders.copy, "src/a.ts"),
      AFTER.replace("four", "FOUR"),
    );
    for (const ids of [shown, shown.slice(1), []]) {
      await expect(acceptFile(folders, "src/a.ts", ids)).rejects.toThrow(
        BlockNotFoundError,
      );
    }
    expect(await read("original")).toBe(BEFORE);
  });

  it("writes nothing if the file changed outside the app", async () => {
    const shown = await blockIds();
    await writeFile(join(folders.original, "src/a.ts"), "mine");
    await expect(acceptFile(folders, "src/a.ts", shown)).rejects.toThrow(
      ConflictError,
    );
    expect(await read("original")).toBe("mine");
  });
});

// The example of the interface: a line that uses a new name is new too.
describe("the example of the shop", () => {
  const before = [
    "export class UsersService {",
    "  private readonly http = inject(HttpClient);",
    "",
    "  list() {",
    "    return this.http.get<User[]>('/api/users');",
    "  }",
    "}",
    "",
  ];
  const after = [
    "export class UsersService {",
    "  private readonly http = inject(HttpClient);",
    "  private readonly users$ = new BehaviorSubject<User[]>([]);",
    "",
    "  list() {",
    "    if (this.users$.value.length === 0) {",
    "      this.load();",
    "    }",
    "    return this.users$;",
    "  }",
    "",
    "  private load() {",
    "    this.http",
    "      .get<User[]>('/api/users')",
    "      .subscribe((users) => this.users$.next(users));",
    "  }",
    "}",
    "",
  ];

  it("marks every line that was not there", () => {
    const blocks = changeBlocks(before.join("\n"), after.join("\n"));
    const added = blocks.flatMap((block) => block.added);
    const using = after.filter((line) => line.includes("users$"));
    expect(using).toHaveLength(4);
    expect(added).toEqual(expect.arrayContaining(using));
    expect(added).toHaveLength(11);
    expect(blocks.flatMap((block) => block.removed)).toEqual([before[4]]);
  });
});

describe("rejectBlock", () => {
  it("takes the block out of the copy and leaves the original", async () => {
    expect(
      await rejectBlock(folders, "src/a.ts", await firstBlock()),
    ).toMatchObject({ lines: ["TWO"] });

    expect(await read("copy")).toBe(BEFORE.replace("six", "SIX"));
    expect(await read("original")).toBe(BEFORE);
  });

  it("removes a new file that is rejected", async () => {
    await writeFiles(folders.copy, { "b.ts": "hello\n" });

    await rejectBlock(folders, "b.ts", await firstBlock("b.ts"));

    await expect(read("copy", "b.ts")).rejects.toThrow();
    await expect(read("original", "b.ts")).rejects.toThrow();
  });

  it("refuses a block that changed in the meantime", async () => {
    const id = await firstBlock();
    await writeFiles(folders.copy, { "src/a.ts": "different" });

    await expect(rejectBlock(folders, "src/a.ts", id)).rejects.toThrow(
      BlockNotFoundError,
    );
  });
});

describe("useOriginal", () => {
  it("drops the changes of the agent and keeps the user's file", async () => {
    await writeFiles(folders.original, { "src/a.ts": "mine" });

    await useOriginal(folders, "src/a.ts");

    expect(await read("copy")).toBe("mine");
    expect(await read("original")).toBe("mine");
    expect(await listChanges(folders)).toEqual([]);
  });
});

// Files the working copy leaves out must not get in through a conflict.
describe("useOriginal on a file the agent was never given", () => {
  const secret = "token-of-the-user";

  it.each([
    ["ignored by .gitignore", "config.local.json", "config.local.json", secret],
    ["in an ignored folder", "private/", "private/keys.txt", secret],
    ["over the size limit", "", "big.txt", secret + "x".repeat(MAX_FILE_BYTES)],
  ])("never copies a file %s", async (_name, rule, path, content) => {
    await writeFiles(folders.original, {
      ".gitignore": rule,
      [path]: content,
    });
    await writeFiles(folders.copy, { [path]: "from the agent" });

    const change = (await listChanges(folders)).find((c) => c.path === path);
    expect(change).toMatchObject({ conflict: true, leftOut: true });
    expect(await useOriginal(folders, path)).toBe("left-out");

    await expect(read("copy", path)).rejects.toThrow();
    await expect(read("base", path)).rejects.toThrow();
    expect(await read("original", path)).toBe(content);
  });

  it("follows the rules of the user, not those the agent wrote", async () => {
    await writeFiles(folders.original, {
      ".gitignore": "config.local.json",
      "config.local.json": secret,
    });
    await writeFiles(folders.copy, {
      ".gitignore": "!config.local.json",
      "config.local.json": "from the agent",
    });

    expect(await useOriginal(folders, "config.local.json")).toBe("left-out");
    await expect(read("copy", "config.local.json")).rejects.toThrow();
  });
});
