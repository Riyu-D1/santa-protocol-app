import { randomBytes } from "node:crypto";

/**
 * Six-character game codes. The alphabet drops 0/O/1/I (visual confusion),
 * leaving 32 characters: 32^6 ≈ 1.07 billion codes, above the required 30^6
 * space, so birthday collisions stay rare at any realistic scale and the
 * create-with-retry loop in `lib/db/games` handles the rest.
 */
export const GAME_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const GAME_CODE_LENGTH = 6;

export function generateGameCode(random: () => number = Math.random): string {
  let code = "";
  for (let index = 0; index < GAME_CODE_LENGTH; index += 1) {
    code += GAME_CODE_ALPHABET[Math.floor(random() * GAME_CODE_ALPHABET.length)];
  }
  return code;
}

/** Cryptographically random production code. */
export function randomGameCode(): string {
  const bytes = randomBytes(GAME_CODE_LENGTH);
  return Array.from(bytes, (byte) => GAME_CODE_ALPHABET[byte % GAME_CODE_ALPHABET.length]).join("");
}

export function isValidGameCode(code: string): boolean {
  if (code.length !== GAME_CODE_LENGTH) return false;
  return [...code].every((char) => GAME_CODE_ALPHABET.includes(char));
}

/** Codes are compared uppercase without whitespace; "abc123" matches "ABC123". */
export function normaliseGameCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}
