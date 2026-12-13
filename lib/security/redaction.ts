import { createHash } from "node:crypto";

export function maskHandle(handle: string): string {
  const trimmed = handle.trim();
  if (trimmed.length <= 4) return "••••";
  return `•••${trimmed.slice(-4)}`;
}

export function redactText(text: string): string {
  // Operational records need shape/length for debugging, not content fragments.
  // Even a few leading/trailing characters can be the sensitive part of a wish
  // or photo description, so redaction is content-free by design.
  const length = text.replace(/\s+/g, " ").trim().length;
  return `[redacted ${length} chars]`;
}

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
