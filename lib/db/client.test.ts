import { describe, expect, it } from "vitest";
import { databaseBackend } from "./client";

describe("databaseBackend", () => {
  it("selects fake when DATABASE_CLIENT=fake is set explicitly", () => {
    expect(databaseBackend({ DATABASE_CLIENT: "fake" })).toBe("fake");
    expect(databaseBackend({ DATABASE_CLIENT: "fake", NODE_ENV: "production" })).toBe("fake");
  });

  it("never selects fake on a deployed Vercel environment, even when asked", () => {
    expect(databaseBackend({ DATABASE_CLIENT: "fake", VERCEL: "1", NODE_ENV: "production" })).toBe("supabase");
    expect(databaseBackend({ DATABASE_CLIENT: "fake", VERCEL: "1" })).toBe("supabase");
  });

  it("still allows fake for a local production build without the VERCEL marker", () => {
    expect(databaseBackend({ DATABASE_CLIENT: "fake", NODE_ENV: "production", VERCEL: undefined })).toBe("fake");
  });

  it("falls back to fake in the credential-less development server only", () => {
    expect(databaseBackend({ NODE_ENV: "development" })).toBe("fake");
    expect(databaseBackend({ NODE_ENV: "test" })).toBe("supabase");
    expect(databaseBackend({ NODE_ENV: "production" })).toBe("supabase");
    expect(databaseBackend({})).toBe("supabase");
  });

  it("prefers supabase whenever its credentials exist or it is explicit", () => {
    expect(
      databaseBackend({ NODE_ENV: "development", SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "key" })
    ).toBe("supabase");
    expect(databaseBackend({ DATABASE_CLIENT: "supabase", NODE_ENV: "development" })).toBe("supabase");
  });
});
