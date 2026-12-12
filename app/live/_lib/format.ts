export function formatTime(iso: string, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone
  }).format(date);
}

export function formatMinor(amountMinor: number, currency: string): string {
  const code = currency.toUpperCase();
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: code }).format(amountMinor / 100);
  } catch {
    return `${(amountMinor / 100).toFixed(2)} ${code}`;
  }
}

export function padCount(value: number): string {
  if (value < 0) return "0";
  return value < 100 ? String(value).padStart(2, "0") : String(value);
}

export function paymentLabel(status: string): string {
  if (status === "succeeded") return "PAID";
  if (status === "requested") return "REQUESTED";
  return status.toUpperCase();
}
