import { describe, expect, it } from "vitest";
import { loadEnv, requireEnv } from "./env";

describe("env loader", () => {
  it("lists missing variable names without values", () => {
    expect(() => requireEnv(["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"], {})).toThrow(
      "Missing required environment variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY"
    );
  });

  it("treats empty values as missing", () => {
    expect(() => requireEnv(["OPENAI_API_KEY"], { OPENAI_API_KEY: "" })).toThrow("OPENAI_API_KEY");
  });

  it("parses DEMO_MODE as a boolean", () => {
    expect(loadEnv({ DEMO_MODE: "true" }).DEMO_MODE).toBe(true);
    expect(loadEnv({}).DEMO_MODE).toBe(false);
  });
});
