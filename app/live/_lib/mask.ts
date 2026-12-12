const E164 = /\+\d{8,15}/g;
const LONG_DIGITS = /(?<!\d)\d{10,15}(?!\d)/g;

const TWO_DIGIT = /^(44|61|49|33|34|39|31|32|46|47|48|81|82|86|91)/;
const THREE_DIGIT = /^(353|971|966|972|358|420|351)/;

function countryLength(digits: string): number {
  if (THREE_DIGIT.test(digits)) return 3;
  if (TWO_DIGIT.test(digits)) return 2;
  return 1;
}

export function maskHandle(handle: string): string {
  const trimmed = handle.trim();
  if (trimmed.includes("@")) {
    const [local, domain] = trimmed.split("@");
    if (!domain) return "••••";
    const keep = local.slice(0, 1);
    return `${keep || "•"}•••@${domain}`;
  }

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7) return "••••";
  const cc = digits.slice(0, countryLength(digits));
  const last3 = digits.slice(-3);
  return `+${cc} •••• •• ${last3}`;
}

export function maskText(text: string): string {
  return text.replace(E164, (match) => maskHandle(match)).replace(LONG_DIGITS, (match) => maskHandle(match));
}

export function looksLikeContact(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.includes("@")) return true;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 7 && digits.length >= trimmed.replace(/[\s()+-]/g, "").length;
}
