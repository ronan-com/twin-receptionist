import { expect, test } from "bun:test";
import { join } from "node:path";

test("personalised website document and ZIP against an isolated installer database", async () => {
  const child = Bun.spawn([process.execPath, "test", "./test/website.inner.ts"], {
    cwd: join(import.meta.dir, ".."), stdout: "pipe", stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) console.error(out + err);
  expect(code).toBe(0);
}, 30_000);
