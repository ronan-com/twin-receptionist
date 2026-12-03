// Each configuration gets a fresh SQLite directory and fresh module-level admin settings.
import { test, expect } from "bun:test";
import { join } from "node:path";

for (const mode of ["off", "on", "links-only"]) {
  test(`Stage 1 owner console (${mode})`, async () => {
    const child = Bun.spawn(["bun", "test", "./test/stage-one.inner.ts"], {
      cwd: join(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe",
      env: { ...process.env, STAGE_ONE_MODE: mode, UNIFIED_LAUNCH_PLANNING: mode === "off" ? "0" : "1" },
    });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (code !== 0) console.log(out + err);
    expect(out + err).toMatch(/\d+ pass/);
    expect(code).toBe(0);
  }, 120_000);
}
