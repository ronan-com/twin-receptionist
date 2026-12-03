// Isolate single-agency semantics from the many orgs in the shared scratch DB.
import { SQL } from "bun";
import { expect, test } from "bun:test";
import { join } from "node:path";

test("buyer portal sign-in against an isolated agency database", async () => {
  const database = new URL(process.env.DATABASE_URL ?? "");
  const admin = new SQL(database.href, { max: 1 });
  const name = "buyer_portal_test_" + crypto.randomUUID().replace(/-/g, "");
  try {
    await admin.unsafe(`create database ${name}`);
    try {
      database.pathname = "/" + name;
      const child = Bun.spawn([process.execPath, "test", "./server/buyerPortal.inner.ts"], {
        cwd: join(import.meta.dir, ".."), env: { ...process.env, DATABASE_URL: database.href }, stdout: "pipe", stderr: "pipe",
      });
      const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      if (code !== 0) console.error(out + err);
      expect(code).toBe(0);
      if (process.env.RUN_BUYER_HTTPS_BROWSER === "1") {
        const marker = "Real HTTPS browser handoff reached the fictional agency dashboard with a secure native session";
        expect(out + err).toContain(marker);
        console.log(marker);
      }
    } finally {
      await admin.unsafe(`drop database ${name} with (force)`);
    }
  } finally {
    await admin.close();
  }
}, 120_000);
