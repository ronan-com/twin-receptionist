import { expect, test } from "bun:test";
import { join } from "node:path";
test("Twin inline setup shares installer progress without weakening the original routes", async () => {
  const p = Bun.spawn([process.execPath, "test", "./test/twin-inline-setup.inner.ts"], {
    cwd: join(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe", env: process.env,
  });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) console.error(out + err);
  expect(code).toBe(0);
}, 30_000);
