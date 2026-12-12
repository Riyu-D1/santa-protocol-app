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
 * Cross-platform shape `sms:+number?&body=...`: Android parses the query
 * after `?`, iOS reads the `&body=` parameter — either way the body survives,
 * which is what keeps Android users from arriving with an empty compose box.
 */
export function buildSmsHref(number: string): string {
  return `sms:${number}?&body=JOIN`;
}

export function maskPhone(e164: string): string {
  const digits = e164.replace(/\D/g, "");
  const last3 = digits.slice(-3);
  const country = digits.startsWith("1") ? "1" : digits.slice(0, 2);
  return `+${country} •••• •• ${last3}`;
}
