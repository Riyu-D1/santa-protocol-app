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

  it("parses messaging provider configuration", () => {
    expect(loadEnv({ MESSAGING_PROVIDER: "twilio" }).MESSAGING_PROVIDER).toBe("twilio");
    expect(loadEnv({ MESSAGING_PROVIDER: "console" }).MESSAGING_PROVIDER).toBe("console");
    expect(loadEnv({ FEATURE_POT_PAYMENTS: "" }).FEATURE_POT_PAYMENTS).toBe(false);
    expect(loadEnv({ FEATURE_BUDGET_VOTE: "true" }).FEATURE_BUDGET_VOTE).toBe(true);
    expect(loadEnv({ MESSAGING_PROVIDER: "" }).MESSAGING_PROVIDER).toBeUndefined();
    expect(loadEnv({ TWILIO_FROM_NUMBERS: "+15550001000,+15550001001" }).TWILIO_FROM_NUMBERS).toBe("+15550001000,+15550001001");
    expect(() => loadEnv({ MESSAGING_PROVIDER: "pigeon" })).toThrow("Invalid environment configuration");
  });

  it("parses DEMO_MODE as a boolean", () => {
    expect(loadEnv({ DEMO_MODE: "true" }).DEMO_MODE).toBe(true);
    expect(loadEnv({}).DEMO_MODE).toBe(false);
  });
});
