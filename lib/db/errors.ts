export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const record = error as { code?: unknown; message?: unknown };
  if (String(record.code) === "23505") return true;
  return String(record.message ?? "").toLowerCase().includes("duplicate key");
}
