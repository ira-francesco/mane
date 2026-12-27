import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { isInside } from "./safe-path.js";

const run = promisify(execFile);

/**
 * Highest priority attributes: no line ending conversion, filters, keyword
 * expansion or re-encoding, whatever a `.gitattributes` in the project says.
 */
const ATTRIBUTES = "* -text -filter -ident !working-tree-encoding\n";

const HASH = /^([0-9a-f]{40}|[0-9a-f]{64})$/;

export class GitNotFoundError extends Error {
  override readonly name = "GitNotFoundError";

  constructor() {
    super(
      "Git was not found. Install it from https://git-scm.com and restart the app.",
    );
  }
}

/**
 * True if Git can be run. `cwd` must be a folder of the app, never a project:
 * Windows looks for `git` in the current folder first.
 */
export async function findGit(cwd: string, gitPath = "git"): Promise<boolean> {
  try {
    await run(gitPath, ["--version"], { cwd, windowsHide: true });
    return true;
  } catch {
    // Missing or broken: either way the app cannot use it.
    return false;
  }
}

export interface SnapshotRepositoryOptions {
  /** App data folder of this session. Holds the repository, never the files. */
  dataDir: string;
  /** The working copy whose files are saved and restored. */
  workTree: string;
  gitPath?: string;
}

/**
 * The environment of the user, without any `GIT_*` variable (they could point
 * Git at another repository) and without the user's and the system's config.
 */
function isolatedEnv(dataDir: string, workTree: string): NodeJS.ProcessEnv {
  const inherited = Object.entries(process.env).filter(
    ([name]) => !name.toUpperCase().startsWith("GIT_"),
  );
  return {
    ...Object.fromEntries(inherited),
    GIT_DIR: join(dataDir, "repo.git"),
    GIT_WORK_TREE: workTree,
    GIT_CONFIG_GLOBAL: join(dataDir, "empty"),
    GIT_CONFIG_SYSTEM: join(dataDir, "empty"),
    GIT_ATTR_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Mane",
    GIT_AUTHOR_EMAIL: "mane@localhost",
    GIT_COMMITTER_NAME: "Mane",
    GIT_COMMITTER_EMAIL: "mane@localhost",
    GIT_TERMINAL_PROMPT: "0",
  };
}

/**
 * Saves and restores the state of the files in the working copy, in a Git
 * repository of its own. The user's `.git` is never involved. Calls must not
 * overlap: the agent is the only owner of a session's repository.
 */
export class SnapshotRepository {
  private constructor(
    private readonly dataDir: string,
    private readonly env: NodeJS.ProcessEnv,
    private readonly gitPath: string,
  ) {}

  /** Creates the repository on first use and reuses it afterwards. */
  static async open(
    options: SnapshotRepositoryOptions,
  ): Promise<SnapshotRepository> {
    await mkdir(options.dataDir, { recursive: true });
    const dataDir = await realpath(resolve(options.dataDir));
    const workTree = await realpath(resolve(options.workTree));
    if (isInside(dataDir, workTree) || isInside(workTree, dataDir)) {
      throw new Error(
        "The repository and the working copy must not contain each other",
      );
    }

    const gitDir = join(dataDir, "repo.git");
    const hooks = join(dataDir, "no-hooks");
    const empty = join(dataDir, "empty");
    await mkdir(hooks, { recursive: true });
    await writeFile(empty, "");

    const repository = new SnapshotRepository(
      dataDir,
      isolatedEnv(dataDir, workTree),
      options.gitPath ?? "git",
    );
    // Safe on an existing repository. The empty template adds no hooks or excludes.
    await repository.git("init", "--quiet", `--template=${hooks}`);
    const settings = {
      "core.hooksPath": hooks,
      "core.autocrlf": "false",
      "core.safecrlf": "false",
      "core.attributesFile": empty,
      "core.excludesFile": empty,
      "core.longpaths": "true",
      "gc.auto": "0",
      "maintenance.auto": "false",
    };
    for (const [key, value] of Object.entries(settings)) {
      await repository.git("config", key, value);
    }
    await mkdir(join(gitDir, "info"), { recursive: true });
    await writeFile(join(gitDir, "info", "attributes"), ATTRIBUTES);
    // Left behind if the app stopped in the middle of a command.
    await rm(join(gitDir, "index.lock"), { force: true });
    return repository;
  }

  /** Saves every file, ignored ones included, and returns the commit hash. */
  async save(): Promise<string> {
    await this.stageAll();
    const tree = await this.git("write-tree");
    const commit = await this.git("commit-tree", tree, "-m", "snapshot");
    // A reference keeps the commit safe from Git's garbage collection.
    await this.git("update-ref", `refs/snapshots/${commit}`, commit);
    return commit;
  }

  /**
   * Brings the files back to a saved state, byte for byte. Files created since
   * then are deleted. Empty folders are not part of a snapshot.
   */
  async restore(hash: string): Promise<void> {
    this.checkHash(hash);
    // Check first, so an unknown hash changes nothing.
    await this.git("cat-file", "-e", `${hash}^{commit}`);
    // Git only deletes files it knows about, so record the current ones first.
    await this.stageAll();
    await this.git("read-tree", "--reset", "-u", hash);
  }

  /**
   * Writes the files of a saved state in `folder`, a new one. The working copy
   * is not touched, nor what Git knows about it.
   */
  async extract(hash: string, folder: string): Promise<void> {
    this.checkHash(hash);
    await mkdir(folder, { recursive: true });
    const target = await realpath(resolve(folder));
    const index = join(this.dataDir, `extract-${randomUUID()}`);
    try {
      await this.run(["read-tree", "--reset", "-u", hash], {
        ...this.env,
        GIT_WORK_TREE: target,
        GIT_INDEX_FILE: index,
      });
    } finally {
      await rm(index, { force: true });
    }
  }

  /** The files that differ between two saved states. */
  async changes(
    from: string,
    to: string,
  ): Promise<{ path: string; inFrom: boolean; inTo: boolean }[]> {
    this.checkHash(from);
    this.checkHash(to);
    const output = await this.git(
      "diff",
      "--name-status",
      "--no-renames",
      "-z",
      from,
      to,
    );
    // Status and path, one after the other.
    const parts = output.split("\0").filter((part) => part !== "");
    const changes = [];
    for (let i = 0; i + 1 < parts.length; i += 2) {
      const [status, path] = [parts[i] ?? "", parts[i + 1] ?? ""];
      changes.push({ path, inFrom: status !== "A", inTo: status !== "D" });
    }
    return changes;
  }

  /** The bytes of a file in a saved state. */
  async readAt(hash: string, path: string): Promise<Buffer> {
    this.checkHash(hash);
    const { stdout } = await run(
      this.gitPath,
      ["cat-file", "blob", `${hash}:${path}`],
      {
        cwd: this.dataDir,
        env: this.env,
        windowsHide: true,
        encoding: "buffer",
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    return stdout;
  }

  private checkHash(hash: string): void {
    if (!HASH.test(hash))
      throw new Error(`Not a snapshot hash: ${JSON.stringify(hash)}`);
  }

  private async stageAll(): Promise<void> {
    await this.git("add", "--all", "--force");
  }

  private git(...args: string[]): Promise<string> {
    return this.run(args, this.env);
  }

  private async run(args: string[], env: NodeJS.ProcessEnv): Promise<string> {
    try {
      // Never run from the working copy: Windows looks for `git` in the current
      // folder first, and the project could contain its own `git.exe`.
      const { stdout } = await run(this.gitPath, args, {
        cwd: this.dataDir,
        env,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
      });
      return stdout.trim();
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        throw new GitNotFoundError();
      }
      throw error;
    }
  }
}
