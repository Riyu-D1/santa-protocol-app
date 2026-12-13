import { z } from "zod";

const emptyToUndefined = (value: unknown) => (value === "" ? undefined : value);
const optionalString = z.preprocess(emptyToUndefined, z.string().min(1).optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().optional());
const optionalPhone = z.preprocess(
  emptyToUndefined,
  z.string().regex(/^\+[1-9]\d{1,14}$/).optional()
);

const optionalStringList = z.preprocess(emptyToUndefined, z.string().min(1).optional());

export const envSchema = z.object({
  MESSAGING_PROVIDER: z.preprocess(emptyToUndefined, z.enum(["linq", "twilio", "fake", "console"]).optional()),
  LINQ_API_KEY: optionalString,
  LINQ_API_BASE: optionalUrl,
  LINQ_FROM_NUMBER: optionalPhone,
  LINQ_FROM_NUMBERS: optionalStringList,
  LINQ_WEBHOOK_SECRET: optionalString,
  TWILIO_ACCOUNT_SID: optionalString,
  TWILIO_AUTH_TOKEN: optionalString,
  TWILIO_FROM_NUMBER: optionalPhone,
  TWILIO_FROM_NUMBERS: optionalStringList,
  TWILIO_GROUP_FROM_NUMBERS: optionalStringList,
  TWILIO_WEBHOOK_URL: optionalUrl,
  TWILIO_WEBHOOK_AUTH_TOKEN: optionalString,
  FAKE_FROM_NUMBER: optionalPhone,
  FAKE_FROM_NUMBERS: optionalStringList,
  FAKE_MESSAGING_INBOX_URL: optionalUrl,
  FAKE_WEBHOOK_SECRET: optionalString,
  FAKE_PROVIDER_HTTP: z.preprocess((value) => value === "true", z.boolean()),
  FAKE_NATIVE_GROUPS: z.preprocess(
    (value) => (value === "" || value === undefined ? undefined : value),
    z.enum(["true", "false"]).optional()
  ),
  AI_BASE_URL: optionalUrl,
  AI_API_KEY: optionalString,
  AI_MODEL: optionalString,
  AI_VISION_MODEL: optionalString,
  AI_TRANSCRIBE_MODEL: optionalString,
  AI_COST_CAP_PER_GAME_CENTS: z.preprocess(
    (value) => (value === "" || value === undefined ? undefined : Number(value)),
    z.number().int().nonnegative().optional()
  ),
  FEATURE_POT_PAYMENTS: z.preprocess(
    (value) => (value === "" || value === undefined ? "false" : value),
    z.enum(["true", "false"]).transform((value) => value === "true")
  ),
  FEATURE_BUDGET_VOTE: z.preprocess(
    (value) => (value === "" || value === undefined ? "false" : value),
    z.enum(["true", "false"]).transform((value) => value === "true")
  ),
  PHONE_ENC_KEY: optionalString,
  HANDLE_HASH_SALT: optionalString,
  NEXT_PUBLIC_CONTACT_EMAIL: optionalString,
  NEBIUS_API_KEY: optionalString,
  NEBIUS_BASE_URL: optionalUrl,
  NEBIUS_VISION_MODEL: optionalString,
  NEBIUS_TEXT_MODEL: optionalString,
  OPENAI_API_KEY: optionalString,
  OPENAI_MODEL: optionalString,
  OPENAI_TRANSCRIBE_MODEL: optionalString,
  DATABASE_CLIENT: z.preprocess(emptyToUndefined, z.enum(["supabase", "fake"]).optional()),
  SUPABASE_URL: optionalUrl,
  SUPABASE_ANON_KEY: optionalString,
  SUPABASE_SERVICE_ROLE_KEY: optionalString,
  DATABASE_URL: optionalUrl,
  NEXT_PUBLIC_APP_URL: optionalUrl,
  NEXT_PUBLIC_JOIN_NUMBER: optionalPhone,
  ADMIN_TOKEN: optionalString,
  CRON_SECRET: optionalString,
  E2E_SEED_PUBLIC_GAME: z.preprocess((value) => value === "true", z.boolean()),
  DEMO_MODE: z.preprocess(
    (value) => (value === "" || value === undefined ? "false" : value),
    z.enum(["true", "false"]).transform((value) => value === "true")
  )
});

export type Env = z.infer<typeof envSchema>;
export type EnvName = keyof Env;
export type EnvSource = Record<string, string | undefined>;

export function loadEnv(source: EnvSource = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid environment configuration. ${problems.join("; ")}`);
  }
  return parsed.data;
}

export function requireEnv<K extends EnvName>(
  names: readonly K[],
  source: EnvSource = process.env
): Env & { [P in K]: NonNullable<Env[P]> } {
  const env = loadEnv(source);
  const missing = names.filter((name) => env[name] === undefined);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
  return env as Env & { [P in K]: NonNullable<Env[P]> };
}
