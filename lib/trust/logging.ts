import { redactText } from "../security/redaction";
import { maskHandle, normaliseHandle } from "./handles";

const e164Pattern = /\+[1-9]\d{6,14}/g;
const emailPattern = /[\w.+-]+@[\w-]+\.[\w.]+/g;

/**
 * Redaction helpers for structured logs (final spec 2.7: never a full handle,
 * never wish text, never AI photo descriptions). `redactLogText` is the single
 * funnel every log line that might contain user content must pass through.
 */
export function redactLogText(text: string): string {
  // Log shape/length only. Preserving even a few words can preserve the
  // sensitive part of a wish, a name or an AI-generated photo description.
  return redactText(text);
}

/** Builds a log-safe object: primitive fields pass through, strings redacted. */
export function safeLogFields(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = typeof value === "string" ? redactLogText(value) : value;
  }
  return out;
}

/** Test hook: true when a string still contains anything shaped like a handle. */
export function containsHandleShape(text: string): boolean {
  return new RegExp(e164Pattern.source).test(text) || new RegExp(emailPattern.source).test(text);
}

export { maskHandle, normaliseHandle };
