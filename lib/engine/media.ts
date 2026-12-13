import { createAiClient, describeImage, MAX_MEDIA_BYTES, type AiClientEnv } from "../ai";
import type { MediaUnderstandingPort } from "./ports";

const MEDIA_FETCH_TIMEOUT_MS = 5_000;

interface FetchedMedia {
  bytes: Uint8Array;
  mime: string;
  dataUrl: string;
}

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function mediaHeaders(url: string, env: NodeJS.ProcessEnv | AiClientEnv): HeadersInit {
  const headers: Record<string, string> = {};
  try {
    const host = new URL(url).hostname;
    const sid = "TWILIO_ACCOUNT_SID" in env ? env.TWILIO_ACCOUNT_SID : undefined;
    const token = "TWILIO_AUTH_TOKEN" in env ? env.TWILIO_AUTH_TOKEN : undefined;
    if ((host === "api.twilio.com" || host.endsWith(".twilio.com")) && sid && token) {
      headers.authorization = `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`;
    }
  } catch {
    // Invalid URLs fail in fetch below.
  }
  return headers;
}

async function fetchWithTimeout(url: string, headers: HeadersInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MEDIA_FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { headers, signal: controller.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch provider media with a hard size cap; media bytes never enter logs or the database. */
export async function fetchInboundMedia(url: string, expectedMime: string, env: NodeJS.ProcessEnv | AiClientEnv = process.env): Promise<FetchedMedia> {
  const response = await fetchWithTimeout(url, mediaHeaders(url, env));
  if (!response.ok) throw new Error(`media fetch failed with ${response.status}`);
  const length = Number(response.headers.get("content-length") ?? "0");
  if (length > MAX_MEDIA_BYTES) throw new Error("media too large");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_MEDIA_BYTES || bytes.byteLength === 0) throw new Error("media size unsupported");
  const mime = response.headers.get("content-type")?.split(";")[0] || expectedMime;
  return { bytes, mime, dataUrl: `data:${mime};base64,${base64(bytes)}` };
}

/**
 * Optional media understanding. Without AI configuration the engine still runs;
 * callers receive the polite fallback and can type wishes as plain text.
 */
export function createAiMediaUnderstanding(options: {
  env?: AiClientEnv & NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
} = {}): MediaUnderstandingPort | null {
  const client = createAiClient({ env: options.env, fetchImpl: options.fetchImpl });
  if (!client) return null;
  const env = options.env ?? process.env;
  return {
    async understand(media) {
      const fetched = await fetchInboundMedia(media.url, media.mime, env);
      const kind = media.kind.toLowerCase();
      const mime = fetched.mime.toLowerCase();
      if (kind === "image" || mime.startsWith("image/")) {
        return describeImage(client, fetched.dataUrl);
      }
      if (kind === "audio" || kind === "voice" || mime.startsWith("audio/") || mime === "video/mp4") {
        return client.transcribe({ bytes: fetched.bytes, mime: fetched.mime });
      }
      return null;
    }
  };
}
