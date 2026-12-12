import type { EnvSource } from "../config";
import { requireEnv } from "../config";
import { createTranscriptionClient, toTranscriptionClient } from "./clients";
import { AiRequestError, assertServer } from "./errors";
import { defaultAiLogger, elapsedMs, writeAiLog, type AiLogger } from "./log";
import { knownSecrets, safeErrorMessage } from "./mask";
import type { TranscriptionClient } from "./types";

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

const MIME_EXTENSIONS: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/flac": "flac"
};

export interface TranscribeOptions {
  env?: EnvSource;
  logger?: AiLogger;
  client?: TranscriptionClient;
  model?: string;
  fetchImpl?: typeof fetch;
  maxAudioBytes?: number;
}

function extensionFor(url: string, mime: string): string {
  const fromMime = MIME_EXTENSIONS[mime];
  if (fromMime) return fromMime;
  try {
    const match = /\.([a-z0-9]{2,5})$/i.exec(new URL(url).pathname);
    const ext = match?.[1]?.toLowerCase();
    if (ext && ["mp3", "m4a", "mp4", "wav", "webm", "ogg", "flac", "mpeg", "mpga"].includes(ext)) {
      if (ext === "mpeg" || ext === "mpga") return "mp3";
      if (ext === "mp4") return "m4a";
      return ext;
    }
  } catch {
    // The URL was already checked, so a parse failure falls through to mp3.
  }
  return "mp3";
}

async function fetchAudioFile(url: string, fetchImpl: typeof fetch, maxAudioBytes: number): Promise<File> {
  let response: Response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    throw new AiRequestError("transcribe", safeErrorMessage(error));
  }
  if (!response.ok) {
    throw new AiRequestError("transcribe", `Could not fetch audio (${response.status})`);
  }

  const bytes = await response.arrayBuffer();
  if (bytes.byteLength === 0) throw new AiRequestError("transcribe", "Audio file was empty");
  if (bytes.byteLength > maxAudioBytes) {
    throw new AiRequestError("transcribe", "Audio file is larger than the transcription limit");
  }

  const mime = (response.headers.get("content-type") ?? "audio/mpeg").split(";")[0]?.trim().toLowerCase() || "audio/mpeg";
  const extension = extensionFor(url, mime);
  return new File([bytes], `voice-note.${extension}`, { type: mime });
}

export async function transcribe(audioUrl: string, options: TranscribeOptions = {}): Promise<string> {
  assertServer("transcribe");
  const url = audioUrl.trim();
  if (!/^https?:\/\//i.test(url)) {
    throw new AiRequestError("transcribe", "Audio input must be an http(s) URL");
  }

  const env = options.env ?? process.env;
  const logger = options.logger ?? defaultAiLogger;
  let model = options.model;
  let client = options.client;
  let secrets = knownSecrets(env.OPENAI_API_KEY);

  if (!client) {
    const openai = createTranscriptionClient(env, options.fetchImpl);
    secrets = knownSecrets(env.OPENAI_API_KEY, openai.apiKey);
    client = toTranscriptionClient(openai);
  }
  if (!model) model = requireEnv(["OPENAI_TRANSCRIBE_MODEL"], env).OPENAI_TRANSCRIBE_MODEL;

  const started = performance.now();
  try {
    const file = await fetchAudioFile(url, options.fetchImpl ?? fetch, options.maxAudioBytes ?? MAX_AUDIO_BYTES);
    const text = (await client.transcribe(file, model)).trim();
    if (!text) throw new AiRequestError("transcribe", "Transcription was empty");
    writeAiLog(logger, { op: "transcribe", model, latencyMs: elapsedMs(started), summary: text }, secrets);
    return text;
  } catch (error) {
    const message = error instanceof AiRequestError ? error.message : safeErrorMessage(error, secrets);
    writeAiLog(
      logger,
      { op: "transcribe", model: model ?? "unknown", latencyMs: elapsedMs(started), summary: message, error: message },
      secrets
    );
    if (error instanceof AiRequestError) throw error;
    throw new AiRequestError("transcribe", message);
  }
}
