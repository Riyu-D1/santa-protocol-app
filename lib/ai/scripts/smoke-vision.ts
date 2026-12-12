/**
 * Live Nebius vision check. Sends one sample image and prints the summary.
 *
 *   pnpm exec tsx lib/ai/scripts/smoke-vision.ts [image-path]
 *
 * Requires NEBIUS_API_KEY and NEBIUS_VISION_MODEL. NEBIUS_BASE_URL defaults to
 * https://api.tokenfactory.nebius.com/v1/ when unset. The script does not print keys.
 */
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { describeImage } from "../index";

const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function mimeFor(path: string): string {
  const extension = extname(path).toLowerCase();
  if (extension === ".png") return "image/png";
  if (extension === ".webp") return "image/webp";
  if (extension === ".gif") return "image/gif";
  return "image/jpeg";
}

function hideSecrets(value: string): string {
  const secret = process.env.NEBIUS_API_KEY ?? "";
  if (secret.length < 8) return value;
  return value.split(secret).join("[redacted]");
}

async function main(): Promise<void> {
  const imagePath = process.argv[2];
  const dataUrl = imagePath
    ? `data:${mimeFor(imagePath)};base64,${readFileSync(imagePath).toString("base64")}`
    : `data:image/png;base64,${SAMPLE_PNG_BASE64}`;

  const description = await describeImage(
    dataUrl,
    "Describe this image in one or two sentences for a Secret Santa wish list. Mention colours and objects."
  );

  console.log(hideSecrets(description.summary));
  console.log(hideSecrets(description.tags.join(", ")));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Vision smoke failed";
  console.error(hideSecrets(message));
  process.exitCode = 1;
});
