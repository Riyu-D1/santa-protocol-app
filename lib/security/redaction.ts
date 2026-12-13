import { createHash } from "node:crypto";

const e164Pattern = /\+?[1-9]\d{6,14}/g;

export function maskHandle(handle: string): string {
  const trimmed = handle.trim();
  if (trimmed.length <= 4) return "••••";
  return `•••${trimmed.slice(-4)}`;
}

export function redactText(text: string): string {
  const withoutPhones = text.replace(e164Pattern, (match) => maskHandle(match)).replace(/\s+/g, " ").trim();
  if (withoutPhones.length <= 12) return `•••• (${withoutPhones.length} chars)`;
  return `${withoutPhones.slice(0, 6)}…•••…${withoutPhones.slice(-4)}`.slice(0, 160);
}

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
