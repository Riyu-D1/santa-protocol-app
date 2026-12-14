const E164 = /^\+[1-9]\d{1,14}$/;
const GAME_CODE = /^[A-Za-z0-9]{2,16}$/;

export function readJoinNumber(value: string | undefined): string | null {
  if (!value || !E164.test(value)) return null;
  return value;
}

export function readGameCode(value: string | null | undefined): string | null {
  if (!value || !GAME_CODE.test(value)) return null;
  return value;
}

/**
 * One href for the button and the QR code.
 * Bare JOIN, no game code: no sign-up means the text itself opens a game.
 * iPhone shape: iOS reads the first parameter after `&`, and the demo is iMessage only.
 */
export function buildSmsHref(number: string): string {
  return `sms:${number}&body=JOIN`;
}

export function maskPhone(e164: string): string {
  const digits = e164.replace(/\D/g, "");
  const last3 = digits.slice(-3);
  const country = digits.startsWith("1") ? "1" : digits.slice(0, 2);
  return `+${country} •••• •• ${last3}`;
}

/**
 * The Santa line is a published service number, so it is shown in full,
 * grouped for reading. Masking is for player phone numbers, never this one.
 */
export function formatPhone(e164: string): string {
  const digits = e164.replace(/\D/g, "");
  const country = digits.startsWith("1") ? "1" : digits.slice(0, 2);
  const rest = digits.slice(country.length);
  const pattern = country === "1" && rest.length === 10 ? [3, 3, 4] : rest.length === 10 ? [4, 3, 3] : [4, 3, 3, 3];
  const groups: string[] = [];
  let index = 0;
  for (const size of pattern) {
    if (index >= rest.length) break;
    groups.push(rest.slice(index, index + size));
    index += size;
  }
  if (index < rest.length) groups.push(rest.slice(index));
  return `+${country} ${groups.join(" ")}`;
}
