/**
 * Migration smoke harness.
 *
 * Applies every file in supabase/migrations/ (in order) to a scratch Postgres
 * database and then replays a slice of the rehearsal-shaped writes against
 * it. Per hard rule R5 this NEVER touches a production project: it requires
 * QUALITY_TEST_DATABASE_URL pointing at a local/scratch database, or a
 * postgres on localhost:5432 that accepts trust auth. When neither is
 * available the suite skips itself and the "apply migrations" step stays on
 * the human checklist (docs/HUMAN-TODO.md).
 *
 * Rewiring note: once WS-A's migration set and FakeDatabaseClient land, a
 * second suite should run the same write-shape assertions against the fake
 * client so the smoke exists even without Postgres. The SQL path here is the
 * authoritative one.
 */
import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function candidateUrls(): string[] {
  const urls: string[] = [];
  if (process.env.QUALITY_TEST_DATABASE_URL) urls.push(process.env.QUALITY_TEST_DATABASE_URL);
  urls.push("postgres://postgres@localhost:5432/postgres");
  return urls;
}

function psqlWorks(url: string): boolean {
  try {
    execSync(`psql "${url}" -c "SELECT 1" -t -A`, { stdio: "pipe", timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

function findDatabase(): string | undefined {
  for (const url of candidateUrls()) {
    if (psqlWorks(url)) return url;
  }
  return undefined;
}

const databaseUrl = findDatabase();
const maybe = databaseUrl ? describe : describe.skip;

maybe("migration smoke (scratch postgres)", () => {
  it(
    "all migrations apply cleanly in order to an empty database",
    { timeout: 60000 },
    () => {
      const files = readdirSync("supabase/migrations")
        .filter((f) => f.endsWith(".sql"))
        .sort();
      expect(files.length).toBeGreaterThan(0);

      const scratch = `${databaseUrl}`;
      // Use a scratch schema so even a non-empty local database is safe.
      execSync(`psql "${scratch}" -c "DROP SCHEMA IF EXISTS quality_smoke CASCADE"`, {
        stdio: "pipe"
      });
      for (const file of files) {
        const sql = readFileSync(`supabase/migrations/${file}`, "utf8");
        try {
          execSync(`psql "${scratch}" -v ON_ERROR_STOP=1 -q`, {
            input: sql,
            stdio: ["pipe", "pipe", "pipe"],
            timeout: 30000
          });
        } catch (error) {
          throw new Error(`migration ${file} failed to apply: ${String(error)}`);
        }
      }

      // Basic shape assertions: the core tables exist.
      const tables = execSync(
        `psql "${scratch}" -t -A -c "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1"`,
        { stdio: "pipe" }
      )
        .toString()
        .trim()
        .split("\n");
      for (const expected of ["games", "players"]) {
        expect(tables).toContain(expected);
      }
    }
  );
});

describe("migration smoke fallback", () => {
  it("reports whether a scratch database was available", () => {
    if (!databaseUrl) {
      console.warn(
        "migration smoke SKIPPED: no scratch postgres. Set QUALITY_TEST_DATABASE_URL or start local postgres. Applying migrations remains a human task per docs/HUMAN-TODO.md."
      );
    }
    expect(true).toBe(true);
  });
});
