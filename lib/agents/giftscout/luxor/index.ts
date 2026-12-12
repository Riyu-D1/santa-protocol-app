import {
  LUXOR_CREATE_INPUT,
  loadLuxorClient,
  terminateLeakedSession,
  type LuxorSearchClient,
  type LuxorSearchSession
} from "./client";
import { applyListings, parseSandboxOutput, UK_SHOP_SEARCH } from "./parse";
import {
  SANDBOX_QUERIES_PATH,
  SANDBOX_RESULTS_PATH,
  SANDBOX_RUNNER,
  SANDBOX_RUNNER_PATH,
  SANDBOX_SCREENSHOT_PATH,
  SANDBOX_SCRIPT_PATH,
  SANDBOX_SEARCH_SCRIPT
} from "./search-script";
import type { ScoutIdea } from "../types";

export const LUXOR_HARD_TIMEOUT_MS = 45_000;

export interface FindRealListingsOptions {
  wishProfileKey?: string;
  client?: LuxorSearchClient;
  apiKey?: string | null;
  timeoutMs?: number;
  simulated?: boolean;
  log?: (line: string) => void;
}

const cache = new Map<string, ScoutIdea[]>();

export function clearListingCache(): void {
  cache.clear();
}

function profileLabel(key: string): string {
  let hash = 0;
  for (const char of key) hash = (Math.imul(31, hash) + char.charCodeAt(0)) >>> 0;
  return hash.toString(16);
}

function emit(log: ((line: string) => void) | undefined, payload: Record<string, unknown>): void {
  const line = `giftscout.luxor ${JSON.stringify(payload)}`;
  (log ?? console.info)(line);
}

function readApiKey(explicit: string | null | undefined): string | null {
  if (explicit !== undefined) return explicit;
  const value = process.env.LUXOR_API_KEY?.trim();
  return value ? value : null;
}

function keyAccepted(apiKey: string | null): apiKey is string {
  return typeof apiKey === "string" && (apiKey.startsWith("lx_") || apiKey.startsWith("tk_"));
}

function plainIdeas(ideas: ScoutIdea[], currency: string): ScoutIdea[] {
  const code = currency.toLowerCase();
  return ideas.map((idea) => ({
    ...idea,
    currency: code,
    url: null,
    source: "llm"
  }));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`luxor timeout during ${label}`)), Math.max(0, ms));
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : "luxor error";
  return message.replace(/\b(?:lx|tk)_[A-Za-z0-9_-]+/g, "redacted").slice(0, 180);
}

function cloneIdeas(ideas: ScoutIdea[]): ScoutIdea[] {
  return ideas.map((idea) => ({ ...idea }));
}

export async function findRealListings(
  ideas: ScoutIdea[],
  budgetMinor: number,
  currency: string,
  options: FindRealListingsOptions = {}
): Promise<ScoutIdea[]> {
  const plain = plainIdeas(ideas, currency);
  const profile = options.wishProfileKey;
  if (profile && cache.has(profile)) {
    emit(options.log, { event: "cache", profile: profileLabel(profile) });
    return cloneIdeas(cache.get(profile) ?? plain);
  }
  if (plain.length === 0) return plain;

  const apiKey = readApiKey(options.apiKey);
  if (!keyAccepted(apiKey)) {
    emit(options.log, {
      event: "fallback",
      reason: "missing_api_key",
      sessionId: null,
      opened: [],
      screenshotPath: null,
      note: "plain ideas with url null"
    });
    return plain;
  }

  const timeoutMs = options.timeoutMs ?? LUXOR_HARD_TIMEOUT_MS;
  const started = Date.now();
  const remaining = () => timeoutMs - (Date.now() - started);
  let session: LuxorSearchSession | null = null;
  let createPromise: Promise<LuxorSearchSession> | null = null;

  try {
    const client = options.client ?? (await withTimeout(loadLuxorClient(apiKey), remaining(), "sdk"));
    if (!client) {
      emit(options.log, {
        event: "fallback",
        reason: "sdk_missing",
        sessionId: null,
        opened: [],
        screenshotPath: null,
        note: "plain ideas with url null"
      });
      return plain;
    }

    createPromise = client.create(LUXOR_CREATE_INPUT);
    session = await withTimeout(createPromise, remaining(), "create");
    emit(options.log, { event: "session", sessionId: session.id });

    const queries = {
      queries: plain.map((idea) => idea.title),
      shopSearch: UK_SHOP_SEARCH
    };
    await withTimeout(session.writeFile(SANDBOX_QUERIES_PATH, JSON.stringify(queries)), remaining(), "write");
    await withTimeout(session.writeFile(SANDBOX_SCRIPT_PATH, SANDBOX_SEARCH_SCRIPT), remaining(), "write");
    await withTimeout(session.writeFile(SANDBOX_RUNNER_PATH, SANDBOX_RUNNER), remaining(), "write");
    const exec = await withTimeout(
      session.exec("bash", [SANDBOX_RUNNER_PATH], Math.max(1, remaining())),
      remaining(),
      "exec"
    );
    const stdout = exec.stdout || (await session.readFile(SANDBOX_RESULTS_PATH));
    const output = parseSandboxOutput(stdout);
    if (!output) throw new Error("luxor search returned no json");

    const screenshotPath = output.screenshotPath ?? SANDBOX_SCREENSHOT_PATH;
    emit(options.log, {
      event: "search",
      sessionId: session.id,
      opened: output.opened,
      screenshotPath
    });

    const matched = applyListings(plain, output, budgetMinor, currency).map((idea) => {
      if (options.simulated) return { ...idea, is_mock: true };
      if (idea.url) return { ...idea, is_mock: false };
      return idea;
    });
    if (profile) cache.set(profile, cloneIdeas(matched));
    return matched;
  } catch (error) {
    await terminateLeakedSession(error);
    const reason = safeError(error).includes("timeout") ? "timeout" : "error";
    emit(options.log, {
      event: "fallback",
      reason,
      sessionId: session?.id ?? null,
      opened: [],
      screenshotPath: session ? SANDBOX_SCREENSHOT_PATH : null,
      note: "plain ideas with url null",
      error: safeError(error)
    });
    return plain;
  } finally {
    if (session) {
      await session.terminate().catch(() => undefined);
    } else if (createPromise) {
      createPromise
        .then((late) => late.terminate())
        .catch(() => undefined);
    }
  }
}
