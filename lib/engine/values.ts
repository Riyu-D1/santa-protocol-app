const MONTHS: Record<string, number> = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sep: 8,
  sept: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6
};

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function displayDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const monthName = Object.keys(MONTHS).find((name) => MONTHS[name] === month - 1 && name.length > 3) ?? String(month);
  return `${day} ${monthName[0].toUpperCase()}${monthName.slice(1)} ${year}`;
}

function inferredYear(month: number, day: number, now: Date): number {
  const year = now.getUTCFullYear();
  const candidate = new Date(Date.UTC(year, month, day));
  return candidate.getTime() < now.getTime() - 24 * 60 * 60 * 1000 ? year + 1 : year;
}

export function parseExchangeDate(phrase: string, now = new Date()): { iso: string; display: string } | null {
  const cleaned = phrase.trim().toLowerCase().replace(/,/g, "").replace(/\s+/g, " ");
  if (!cleaned) return null;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(cleaned);
  if (iso) {
    const value = isoDate(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return value ? { iso: value, display: displayDate(value) } : null;
  }

  const numeric = /^(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?$/.exec(cleaned);
  if (numeric) {
    const first = Number(numeric[1]);
    const second = Number(numeric[2]);
    const day = first > 12 ? first : second > 12 ? second : first;
    const month = first > 12 ? second : second > 12 ? first : second;
    const explicitYear = numeric[3] ? Number(numeric[3]) : null;
    const year = explicitYear === null ? inferredYear(month - 1, day, now) : explicitYear < 100 ? 2000 + explicitYear : explicitYear;
    const value = isoDate(year, month - 1, day);
    return value ? { iso: value, display: displayDate(value) } : null;
  }

  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:\s+(\d{4}))?$/.exec(cleaned);
  if (dayFirst && dayFirst[2] in MONTHS) {
    const month = MONTHS[dayFirst[2]];
    const day = Number(dayFirst[1]);
    const year = dayFirst[3] ? Number(dayFirst[3]) : inferredYear(month, day, now);
    const value = isoDate(year, month, day);
    return value ? { iso: value, display: displayDate(value) } : null;
  }

  const monthFirst = /^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{4}))?$/.exec(cleaned);
  if (monthFirst && monthFirst[1] in MONTHS) {
    const month = MONTHS[monthFirst[1]];
    const day = Number(monthFirst[2]);
    const year = monthFirst[3] ? Number(monthFirst[3]) : inferredYear(month, day, now);
    const value = isoDate(year, month, day);
    return value ? { iso: value, display: displayDate(value) } : null;
  }

  const weekday = /^(?:next\s+)?([a-z]+)$/.exec(cleaned);
  if (weekday && weekday[1] in WEEKDAYS) {
    const target = WEEKDAYS[weekday[1]];
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const delta = (target - date.getUTCDay() + 7) % 7 || 7;
    date.setUTCDate(date.getUTCDate() + delta);
    const value = date.toISOString().slice(0, 10);
    return { iso: value, display: displayDate(value) };
  }

  return null;
}

export function formatExchangeDate(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? displayDate(iso) : iso;
}

export function inferCurrencyFromHandle(handle: string): string {
  if (/^\+44/.test(handle)) return "GBP";
  if (/^\+1/.test(handle)) return "USD";
  if (/^\+353/.test(handle)) return "EUR";
  if (/^\+61/.test(handle)) return "AUD";
  if (/^\+64/.test(handle)) return "NZD";
  if (/^\+91/.test(handle)) return "INR";
  if (/^\+27/.test(handle)) return "ZAR";
  if (/^\+65/.test(handle)) return "SGD";
  return "USD";
}

export function normaliseHandle(handle: string): string {
  const trimmed = handle.trim();
  if (trimmed.includes("@")) return trimmed.toLowerCase();
  const digits = trimmed.replace(/[^\d+]/g, "");
  return digits.startsWith("+") ? digits : `+${digits.replace(/^\+/, "")}`;
}

export function generateGameCode(random: () => number = Math.random): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let index = 0; index < 6; index += 1) {
    code += alphabet[Math.floor(random() * alphabet.length)];
  }
  return code;
}
