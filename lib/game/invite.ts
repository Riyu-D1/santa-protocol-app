const GAME_CODE = /^[A-Za-z0-9-]{2,16}$/;
const E164 = /^\+[1-9]\d{1,14}$/;

function envValue(name: string): string | undefined {
  return typeof process === "undefined" ? undefined : process.env[name];
}

function httpOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function normaliseGameCode(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalised = value.trim().toUpperCase();
  return GAME_CODE.test(normalised) ? normalised : null;
}

export function inviteUrl(
  code: string,
  baseUrl: string | undefined = envValue("NEXT_PUBLIC_APP_URL")
): string | null {
  const normalised = normaliseGameCode(code);
  const origin = httpOrigin(baseUrl);
  if (!normalised || !origin) return null;
  return `${origin}/j/${encodeURIComponent(normalised)}`;
}

export function contactCardUrl(
  baseUrl: string | undefined = envValue("NEXT_PUBLIC_APP_URL")
): string | null {
  const origin = httpOrigin(baseUrl);
  return origin ? `${origin}/api/contact.vcf` : null;
}

export function buildJoinSmsHref(number: string | null | undefined, code: string): string | null {
  const normalised = normaliseGameCode(code);
  const line = number?.trim();
  if (!line || !E164.test(line) || !normalised) return null;
  return `sms:${line}?&body=${encodeURIComponent(`JOIN ${normalised}`)}`;
}

function configuredProviderNumber(): string | undefined {
  const provider = envValue("MESSAGING_PROVIDER")?.trim().toLowerCase();
  if (provider === "twilio") {
    return envValue("TWILIO_FROM_NUMBER") ?? envValue("TWILIO_FROM_NUMBERS")?.split(",")[0]?.trim();
  }
  if (provider === "linq") {
    return envValue("LINQ_FROM_NUMBER") ?? envValue("LINQ_FROM_NUMBERS")?.split(",")[0]?.trim();
  }
  return undefined;
}

export function santaLineNumber(
  providerNumber: string | null | undefined = envValue("NEXT_PUBLIC_JOIN_NUMBER") ?? configuredProviderNumber(),
  publicJoinNumber: string | null | undefined = envValue("NEXT_PUBLIC_JOIN_NUMBER")
): string | null {
  for (const candidate of [providerNumber, publicJoinNumber]) {
    const line = candidate?.trim();
    if (line && E164.test(line)) return line;
  }
  return null;
}

export function maskPhone(e164: string): string {
  const digits = e164.replace(/\D/g, "");
  const last3 = digits.slice(-3);
  const country = digits.startsWith("1") ? "1" : digits.slice(0, 2);
  return `+${country} •••• •• ${last3}`;
}
