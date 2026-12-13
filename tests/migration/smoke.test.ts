/**
 * Migration smoke harness.
 *
 * What it does — exactly:
 *   1. Connects to the maintenance database of a scratch Postgres server
 *      (QUALITY_TEST_DATABASE_URL, or postgres on localhost:5432).
 *   2. Creates a THROWAWAY DATABASE (quality_smoke_<pid>_<random>) on that
 *      server. Migrations never run against the database named in the URL —
 *      only against the throwaway one — so even a careless URL cannot
 *      clobber real data. The throwaway database is dropped afterwards, pass
 *      or fail.
 *   3. Applies every file in supabase/migrations/ in filename order with
 *      ON_ERROR_STOP=1 and asserts the core tables exist afterwards.
 *
 * What it does NOT do (yet — depends on WS-A's schema settling):
 *   - It does not replay rehearsal-shaped writes. Verifying write paths is a
 *      job for the rewired engine binding (docs/QUALITY.md), not raw SQL.
 *   - It does not prove migrations are reversible; the down-path is a human
 *      checklist item (docs/HUMAN-TODO.md).
 *
 * Per hard rule R5 this never touches production: it requires a reachable
 * scratch server and skips itself otherwise. The skip is loud, not silent.
 */
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function serverMaintenanceUrl(baseUrl: string): string | undefined {
  try {
    const url = new URL(baseUrl);
    url.pathname = "/postgres";
    return url.toString();
  } catch {
    return undefined;
  }
}

function psql(url: string, args: string[], input?: string): string {
  return execFileSync("psql", [url, ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 30000,
    encoding: "utf8"
  });
}

function serverReachable(maintenanceUrl: string): boolean {
  try {
    psql(maintenanceUrl, ["-c", "SELECT 1", "-t", "-A"]);
    return true;
  } catch {
    return false;
  }
}

function findServer(): { maintenanceUrl: string; source: string } | undefined {
  const candidates: Array<{ url?: string; source: string }> = [
    { url: process.env.QUALITY_TEST_DATABASE_URL, source: "QUALITY_TEST_DATABASE_URL" },
    { url: "postgres://postgres@localhost:5432/postgres", source: "localhost default" }
  ];
  for (const candidate of candidates) {
    if (!candidate.url) continue;
    const maintenanceUrl = serverMaintenanceUrl(candidate.url);
    if (maintenanceUrl && serverReachable(maintenanceUrl)) {
      return { maintenanceUrl, source: candidate.source };
    }
  }
  return undefined;
}

const server = findServer();
const maybe = server ? describe : describe.skip;

if (!server) {
  console.warn(
    "[migration smoke] SKIPPED: no scratch Postgres reachable. " +
      "Set QUALITY_TEST_DATABASE_URL to a scratch server's URL or start a local postgres. " +
      "Applying migrations to any real environment remains a human task (docs/HUMAN-TODO.md)."
  );
}

maybe("migration smoke (throwaway database on scratch server)", () => {
  it(
    "all migrations apply cleanly in order to a fresh throwaway database",
    { timeout: 120000 },
    (ctx) => {
      const scratchName = `quality_smoke_${process.pid}_${randomInt(1_000_000)}`;
      const maintenanceUrl = server!.maintenanceUrl;
      const scratchUrl = (() => {
        const url = new URL(maintenanceUrl);
        url.pathname = `/${scratchName}`;
        return url.toString();
      })();

      try {
        psql(maintenanceUrl, ["-c", `CREATE DATABASE ${scratchName}`]);
      } catch (error) {
        // No CREATEDB permission on this server: we cannot isolate, so we
        // loudly skip instead of touching the maintenance database.
        console.warn(
          `[migration smoke] SKIPPED: cannot create throwaway database on the scratch server: ${String(error)}`
        );
        ctx.skip();
        return;
      }
      try {
        // Migrations target Supabase, whose Postgres image pre-creates these
        // roles. Vanilla Postgres does not have them, so the scratch server
        // mirrors the Supabase role set — documented here, not hidden. Roles
        // are cluster-global; creating them is idempotent and harmless.
        for (const role of [
          "anon",
          "authenticated",
          "service_role",
          "authenticator",
          "supabase_admin",
          "supabase_auth_admin",
          "supabase_storage_admin",
          "dashboard_user",
          "supabase_read_only_user"
        ]) {
          try {
            psql(maintenanceUrl, [
              "-c",
              `DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`
            ]);
          } catch {
            // If we lack role-creation permission the migration applying that
            // references this role will fail loudly below — honest signal.
          }
        }

        const files = readdirSync("supabase/migrations")
          .filter((f) => f.endsWith(".sql"))
          .sort();
        expect(files.length).toBeGreaterThan(0);

        for (const file of files) {
          const sql = readFileSync(`supabase/migrations/${file}`, "utf8");
          try {
            psql(scratchUrl, ["-v", "ON_ERROR_STOP=1", "-q"], sql);
          } catch (error) {
            throw new Error(`migration ${file} failed to apply: ${String(error)}`);
          }
        }

        const tables = psql(scratchUrl, [
          "-t",
          "-A",
          "-c",
          "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1"
        ])
          .trim()
          .split("\n")
          .filter(Boolean);
        for (const expected of ["games", "players"]) {
          expect(tables).toContain(expected);
        }
      } finally {
        psql(maintenanceUrl, [
          "-c",
          `DROP DATABASE IF EXISTS ${scratchName} WITH (FORCE)`
        ]);
      }
    }
  );
});

describe("migration smoke fallback", () => {
  it("reports whether a scratch server was available", () => {
    // This test exists so a skipped run is visible in the summary rather
    // than silently absent. It carries no signal beyond the console warning.
    expect(true).toBe(true);
  });
});
