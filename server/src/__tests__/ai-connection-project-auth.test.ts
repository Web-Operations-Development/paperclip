import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertManagedAiProjectAuth, isAiConnectionIncompatible } from "../services/ai-connection-runtime.js";

const userSettings = JSON.stringify({
  env: { ANTHROPIC_BASE_URL: "https://gateway.example", ANTHROPIC_AUTH_TOKEN: "user-token" },
});

describe("assertManagedAiProjectAuth on the local host", () => {
  let root: string;
  let home: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(os.tmpdir(), "paperclip-project-auth-")));
    home = path.join(root, "home");
    await mkdir(path.join(home, ".claude"), { recursive: true });
    await mkdir(path.join(home, ".codex"), { recursive: true });
    vi.spyOn(os, "homedir").mockReturnValue(home);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it("ignores the operator's user-scope settings in a home directory above the project", async () => {
    // Managed runs replace HOME and CLAUDE_CONFIG_DIR/CODEX_HOME, so these files are never read.
    await writeFile(path.join(home, ".claude", "settings.json"), userSettings);
    await writeFile(path.join(home, ".codex", "config.toml"), 'model_provider = "gateway"\n');
    const project = path.join(home, "projects", "app");
    await mkdir(project, { recursive: true });

    await expect(assertManagedAiProjectAuth({ cwd: project }, "anthropic")).resolves.toBeUndefined();
    await expect(assertManagedAiProjectAuth({ cwd: project }, "openai")).resolves.toBeUndefined();
  });

  it("still rejects auth settings when the home directory is the project itself", async () => {
    await writeFile(path.join(home, ".claude", "settings.json"), userSettings);

    const conflict = await assertManagedAiProjectAuth({ cwd: home }, "anthropic").catch((error: unknown) => error);
    expect(isAiConnectionIncompatible(conflict)).toBe(true);
  });

  it("still rejects auth settings in the project and its other parent directories", async () => {
    const repo = path.join(home, "projects", "repo");
    const project = path.join(repo, "packages", "app");
    await mkdir(path.join(repo, ".claude"), { recursive: true });
    await mkdir(project, { recursive: true });
    await writeFile(path.join(repo, ".claude", "settings.local.json"), JSON.stringify({ apiKeyHelper: "./key.sh" }));

    const conflict = await assertManagedAiProjectAuth({ cwd: project }, "anthropic").catch((error: unknown) => error);
    expect(isAiConnectionIncompatible(conflict)).toBe(true);
    expect(String((conflict as Error).message)).toContain(".claude/settings.local.json");
  });
});
