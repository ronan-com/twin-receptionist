// Process-level fixture: module singleton SQLite handles must never point at
// both the original database and its restored copy in the same process.
import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("VACUUM INTO preserves launch resources and eligibility on an isolated restore", async () => {
  const root = mkdtempSync(join(tmpdir(), "launch-resource-restore-"));
  try {
    writeFileSync(join(root, "fixture-owned"), "synthetic-launch-resource-restore\n");
    mkdirSync(join(root, "source"));
    mkdirSync(join(root, "restored"));
    const run = async (mode: "seed" | "restore") => {
      const child = Bun.spawn([process.execPath, "--no-env-file", join(import.meta.dir, "launch-resource-restore.fixture.ts"), mode, root], {
        cwd: join(import.meta.dir, ".."), env: { PATH: process.env.PATH, TMPDIR: tmpdir() }, stdout: "pipe", stderr: "pipe",
      });
      const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      if (code !== 0) console.error(out + err);
      expect(code).toBe(0);
    };
    await run("seed");
    copyFileSync(join(root, "snapshot.db"), join(root, "restored", "site.db"));
    await run("restore");
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 60_000);
