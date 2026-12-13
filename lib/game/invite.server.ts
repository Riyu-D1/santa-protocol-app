import "server-only";

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const avatarPublicPath = "/agents/santa.jpg";
const avatarFilePath = join("public", "agents", "santa.jpg");

export function santaAvatarPublicPath(): string {
  return avatarPublicPath;
}

export function santaAvatarExists(root: string = process.cwd()): boolean {
  return existsSync(join(root, avatarFilePath));
}

export async function readSantaAvatar(root: string = process.cwd()): Promise<Buffer | null> {
  try {
    const file = await readFile(join(root, avatarFilePath));
    return file.length > 0 ? file : null;
  } catch {
    return null;
  }
}
