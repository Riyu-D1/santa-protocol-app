function countryCode(digits: string): string {
  if (digits.startsWith("1") && digits.length === 11) return "1";
  if (digits.startsWith("44") && digits.length >= 11) return "44";
  if (digits.length > 10) return digits.slice(0, 2);
  return digits.slice(0, 1);
}

export function maskHandle(handle: string): string {
  const trimmed = handle.trim();
  const digits = trimmed.replace(/\D/g, "");

  if (digits.length >= 7 && (trimmed.startsWith("+") || digits.length >= 10)) {
    const prefix = countryCode(digits);
    const last = digits.slice(-3);
    return `+${prefix} •••• •• ${last}`;
  }

  if (trimmed.includes("@")) {
    const [local, domain] = trimmed.split("@");
    const visible = local?.slice(0, 1) || "•";
    return `${visible}•••@${domain ?? ""}`;
  }

  if (trimmed.length <= 4) return "••••";
  return `${trimmed.slice(0, 1)}•••${trimmed.slice(-2)}`;
}

export function maskDisplayName(name: string): string {
  const digits = name.replace(/\D/g, "");
  if (digits.length >= 8) return maskHandle(name.startsWith("+") ? `+${digits}` : name);
  const trimmed = name.trim();
  if (!trimmed) return "•••";
  return `${trimmed.slice(0, 1)}•••`;
}
