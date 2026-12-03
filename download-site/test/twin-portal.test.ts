import { expect, test } from "bun:test";
import { join } from "node:path";

test("recovered Twin onboarding bridge", async () => {
  const child = Bun.spawn([process.execPath, "test", "./test/twin-portal.inner.ts"], {
    cwd: join(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe", env: { ...process.env },
  });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) console.error(out + err);
  expect(code).toBe(0);
}, 30_000);
