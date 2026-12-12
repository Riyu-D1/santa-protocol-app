const SUMMARY_LIMIT = 160;

const PHONE = /\+\d{8,15}\b/g;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SECRET_TOKEN = /\b(?:sk|rk|pk|whsec|lx)[-_][A-Za-z0-9_-]{8,}\b/g;
const BEARER = /\bBearer\s+[A-Za-z0-9._-]{8,}/gi;
const ENV_SECRET =
  /\b(?:NEBIUS_API_KEY|OPENAI_API_KEY|OPENAI_ADMIN_KEY|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ANON_KEY|LINQ_API_KEY|LINQ_WEBHOOK_SECRET|LUXOR_API_KEY|ADMIN_TOKEN|CRON_SECRET|DATABASE_URL)\s*[=:]\s*\S+/gi;
const DATA_URL = /data:[^\s"]{0,80};base64,[A-Za-z0-9+/=]{8,}/gi;
const LONG_DIGITS = /\b\d{10,15}\b/g;
const HTTP_URL = /https?:\/\/\S+/g;

export function knownSecrets(...values: Array<string | null | undefined>): string[] {
  return values.filter((value): value is string => typeof value === "string" && value.length >= 8);
}

export function maskSummary(value: string, secrets: readonly string[] = []): string {
  let text = value;
  for (const secret of secrets) {
    text = text.split(secret).join("[redacted]");
  }

  text = text
    .replace(DATA_URL, "data:[redacted]")
    .replace(BEARER, "Bearer [redacted]")
    .replace(ENV_SECRET, "[redacted]")
    .replace(SECRET_TOKEN, "[redacted]")
    .replace(EMAIL, "[redacted-email]")
    .replace(PHONE, (phone) => `+••••${phone.slice(-4)}`)
    .replace(LONG_DIGITS, (digits) => `••••${digits.slice(-4)}`)
    .replace(HTTP_URL, "[url]")
    .replace(/\s+/g, " ")
    .trim();

  if (!text) return "(empty)";
  if (text.length <= SUMMARY_LIMIT) return text;
  return `${text.slice(0, SUMMARY_LIMIT - 1).trimEnd()}…`;
}

export function safeErrorMessage(error: unknown, secrets: readonly string[] = []): string {
  const raw = error instanceof Error && error.message ? error.message : "Request failed";
  return maskSummary(raw, secrets);
}
