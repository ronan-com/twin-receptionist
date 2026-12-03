// Each flag setting gets its own bun process (the site reads DATA_DIR and the flag once).
import { expect, test } from "bun:test";
import { join } from "node:path";

for (const flag of ["0", "1"]) {
  test(`Renewed setup links expire only when launch planning is on (${flag === "1" ? "on" : "off"})`, async () => {
    const p = Bun.spawn(["bun", "test", "./test/admin-expiry.inner.ts"], { cwd: join(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe", env: { ...process.env, EXPIRY_FLAG: flag } });
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    if (code !== 0) console.log((out + err).slice(-4000));
    expect(out + err).toMatch(/\d+ pass/);
    expect(code).toBe(0);
  }, 120_000);
}
