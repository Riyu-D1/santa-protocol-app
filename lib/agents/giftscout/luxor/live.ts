import "server-only";

import { LuxorSandbox, type CreateOptions } from "@luxorai/sandbox";
import { z } from "zod";
import { giftScoutInputSchema } from "./input";
import {
  GIFT_SCOUT_INPUT_PATH,
  GIFT_SCOUT_OUTPUT_PATH,
  GIFT_SCOUT_SCRIPT_PATH,
  GIFT_SCOUT_SEARCH_SCRIPT
} from "./script";
import {
  giftScoutCurrencies,
  LUXOR_LIVE_LABEL,
  type GiftScoutInput,
  type GiftScoutListing,
  type GiftScoutRunResult,
  type GiftScoutStep,
  type GiftScoutStepName
} from "./types";

export const LUXOR_HARD_TIMEOUT_MS = 45_000;
const SESSION_MAX_DURATION_MS = 120_000;
const TERMINATE_BUDGET_MS = 5_000;

interface ExecResultLike {
  status: string;
  exitCode: number;
  stdout: Uint8Array;
  stderr: Uint8Array;
}

export interface LuxorSessionLike {
  id: string;
  writeFile(path: string, data: string | Uint8Array): Promise<void>;
  readFile(path: string): Promise<Uint8Array>;
  exec(
    command: string,
    options: { args: string[]; timeoutMs?: number; signal?: AbortSignal; maxOutputBytes?: number }
  ): Promise<ExecResultLike>;
  close(): Promise<void>;
}

export interface LuxorClientLike {
  create(options: CreateOptions): Promise<LuxorSessionLike>;
}

export interface LiveGiftScoutOptions {
  clientFactory?: () => LuxorClientLike;
  /** Test hook for a shorter timeout. Values above the 45 second hard cap are clamped. */
  timeoutMs?: number;
}

class StepFailure extends Error {
  readonly step: GiftScoutStepName;
  readonly exitCode?: number;
  readonly stderrSummary?: string;
  readonly timedOut: boolean;

  constructor(
    step: GiftScoutStepName,
    message: string,
    options: { exitCode?: number; stderrSummary?: string; timedOut?: boolean } = {}
  ) {
    super(message);
    this.name = "StepFailure";
    this.step = step;
    this.exitCode = options.exitCode;
    this.stderrSummary = options.stderrSummary;
    this.timedOut = options.timedOut ?? false;
  }
}

const scriptListingSchema = z.object({
  title: z.string().min(1).max(140),
  price: z.number().finite().positive(),
  currency: z.enum(giftScoutCurrencies),
  merchant: z.string().min(1).max(120),
  url: z.string().url().max(500).refine((value) => value.startsWith("https://"), "listing URL must use HTTPS"),
  reason: z.string().min(1).max(300),
  matchScore: z.number().finite(),
  source: z.string().min(1).max(100)
});

const scriptOutputSchema = z.object({
  schemaVersion: z.literal(1),
  runtime: z
    .object({
      node: z.string().max(80),
      platform: z.string().max(40),
      arch: z.string().max(40),
      hostname: z.string().max(120)
    })
    .passthrough(),
  search: z
    .object({
      queries: z.array(z.string().max(80)).max(6),
      positiveTokens: z.array(z.string().max(80)).max(12),
      negativeTokens: z.array(z.string().max(80)).max(12),
      remoteResultCount: z.number().int().nonnegative(),
      dataSource: z.string().max(160),
      rateSource: z.string().max(160),
      networkErrors: z.array(z.string().max(160)).max(3)
    })
    .passthrough(),
  listings: z.array(scriptListingSchema).min(1).max(3)
});

type ScriptOutput = z.infer<typeof scriptOutputSchema>;

export function redactLuxorSecrets(text: string): string {
  let redacted = text;
  const key = process.env.LUXOR_API_KEY;
  if (key) redacted = redacted.split(key).join("[redacted]");
  return redacted.replace(/\b(?:lx|tk)_[A-Za-z0-9][A-Za-z0-9_-]*\b/g, "[redacted]");
}

function errorMessage(error: unknown): string {
  return redactLuxorSecrets(error instanceof Error ? error.message : String(error));
}

function summarise(text: string, maxLength = 220): string {
  const compact = redactLuxorSecrets(text).replace(/\s+/g, " ").trim();
  return compact.length > maxLength ? `${compact.slice(0, maxLength - 1)}…` : compact;
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function remainingMs(deadline: number): number {
  return deadline - Date.now();
}

async function bounded<T>(
  step: GiftScoutStepName,
  timeoutMs: number,
  work: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  if (timeoutMs <= 0) {
    throw new StepFailure(step, `Timed out before ${step.replaceAll("_", " ")} could finish.`, { timedOut: true });
  }

  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(
        new StepFailure(step, `Timed out after ${Math.round(timeoutMs)} ms during ${step.replaceAll("_", " ")}.`, {
          timedOut: true
        })
      );
    }, timeoutMs);
  });

  const workPromise = work(controller.signal);
  workPromise.catch(() => undefined);
  try {
    return await Promise.race([workPromise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normaliseStepFailure(error: unknown, step: GiftScoutStepName): StepFailure {
  if (error instanceof StepFailure) {
    return new StepFailure(step, errorMessage(error), {
      exitCode: error.exitCode,
      stderrSummary: error.stderrSummary ? summarise(error.stderrSummary) : undefined,
      timedOut: error.timedOut
    });
  }
  return new StepFailure(step, errorMessage(error));
}

async function recordStep<T>(
  steps: GiftScoutStep[],
  deadline: number,
  name: GiftScoutStepName,
  command: string,
  work: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const started = Date.now();
  try {
    const value = await bounded(name, remainingMs(deadline), work);
    steps.push({ name, status: "ok", durationMs: Date.now() - started, command });
    return value;
  } catch (error) {
    const failure = normaliseStepFailure(error, name);
    steps.push({
      name,
      status: "failed",
      durationMs: Date.now() - started,
      command,
      exitCode: failure.exitCode,
      detail: summarise(failure.stderrSummary ?? failure.message)
    });
    throw failure;
  }
}

function parseScriptOutput(bytes: Uint8Array, input: GiftScoutInput): { output: ScriptOutput; listings: GiftScoutListing[] } {
  if (bytes.byteLength > 64_000) throw new Error("result JSON was larger than the 64,000 byte safety limit");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(decode(bytes));
  } catch (error) {
    throw new Error(`result file was not valid JSON: ${errorMessage(error)}`);
  }

  const parsed = scriptOutputSchema.safeParse(parsedJson);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`result JSON failed validation at ${issue?.path.join(".") || "root"}: ${issue?.message || "invalid shape"}`);
  }

  const listings = parsed.data.listings
    .filter((listing) => listing.currency === input.currency && listing.price <= input.budget)
    .slice(0, 3);
  if (listings.length !== 3) {
    throw new Error(`expected 3 listings under ${input.budget} ${input.currency}; received ${listings.length}`);
  }
  return { output: parsed.data, listings };
}

async function terminateSession(
  session: LuxorSessionLike | undefined,
  steps: GiftScoutStep[],
  deadline: number
): Promise<StepFailure | undefined> {
  const started = Date.now();
  if (!session) {
    steps.push({
      name: "terminate",
      status: "skipped",
      durationMs: 0,
      command: "session.close",
      detail: "No session was created."
    });
    return undefined;
  }

  try {
    await bounded("terminate", Math.min(TERMINATE_BUDGET_MS, Math.max(1, remainingMs(deadline))), async () => session.close());
    steps.push({ name: "terminate", status: "ok", durationMs: Date.now() - started, command: "session.close" });
    return undefined;
  } catch (error) {
    const failure = normaliseStepFailure(error, "terminate");
    steps.push({
      name: "terminate",
      status: "failed",
      durationMs: Date.now() - started,
      command: "session.close",
      detail: summarise(failure.message)
    });
    return failure;
  }
}

function formatStep(step: GiftScoutStepName): string {
  return step.replaceAll("_", " ");
}

function buildSuccessExplanation(input: GiftScoutInput, output: ScriptOutput, sessionId: string): string {
  const positives = output.search.positiveTokens.slice(0, 4).join(", ") || "the general wish";
  const negatives = output.search.negativeTokens.slice(0, 3).join(", ");
  const negativeClause = negatives ? ` and penalised ${negatives}` : "";
  return redactLuxorSecrets(
    `Luxor created one isolated Linux sandbox (${sessionId}), wrote a fixed Node.js search script and a JSON input file, ` +
      `ran the script directly with node (no shell), read the JSON result back and terminated the sandbox. Inside the VM ` +
      `(${output.runtime.node}, ${output.runtime.platform}/${output.runtime.arch}) it searched for ${positives}${negativeClause}, ` +
      `then chose the three highest-scoring listings still under ${input.budget} ${input.currency}. Product data came from ` +
      `${output.search.dataSource}; prices are estimates to check before buying.`
  );
}

function buildFailureExplanation(failure: StepFailure, steps: GiftScoutStep[]): string {
  const terminate = steps.find((step) => step.name === "terminate");
  const cleanup =
    terminate?.status === "ok"
      ? "The session was terminated in cleanup."
      : terminate?.status === "skipped"
        ? "No session existed to terminate."
        : "Cleanup also failed; inspect the terminate step.";
  const exit = failure.exitCode === undefined ? "no exit code" : `exit code ${failure.exitCode}`;
  const stderr = failure.stderrSummary ? ` stderr summary: ${failure.stderrSummary}` : "";
  return redactLuxorSecrets(
    `Luxor could not finish the Gift Scout run. First failure: ${formatStep(failure.step)}, ${exit}.${stderr} ` +
      `${failure.message} ${cleanup}`
  );
}

function logRun(sessionId: string | null, steps: GiftScoutStep[], durationMs: number): void {
  const commands = steps
    .filter((step) => step.command)
    .map((step) => ({
      command: step.command,
      status: step.status,
      exitCode: step.exitCode ?? null,
      durationMs: step.durationMs
    }));
  console.info(`[luxor-giftscout] ${JSON.stringify({ sessionId, commands, durationMs })}`);
}

export async function runLiveGiftScout(rawInput: GiftScoutInput, options: LiveGiftScoutOptions = {}): Promise<GiftScoutRunResult> {
  const input = giftScoutInputSchema.parse(rawInput);
  const hardTimeoutMs = Math.max(1, Math.min(options.timeoutMs ?? LUXOR_HARD_TIMEOUT_MS, LUXOR_HARD_TIMEOUT_MS));
  const runStarted = Date.now();
  const deadline = runStarted + hardTimeoutMs;
  const steps: GiftScoutStep[] = [];
  const clientFactory = options.clientFactory ?? (() => new LuxorSandbox());
  let session: LuxorSessionLike | undefined;
  let firstFailure: StepFailure | undefined;
  let output: ScriptOutput | undefined;
  let listings: GiftScoutListing[] = [];

  try {
    const client = clientFactory();
    let createAbandoned = false;
    const createOptions: CreateOptions = {
      name: "santa-gift-scout",
      cpuCores: 2,
      memoryMb: 4096,
      allowInbound: false,
      allowOutbound: true,
      maxDurationMs: SESSION_MAX_DURATION_MS,
      waitTimeoutMs: Math.min(30_000, Math.max(1, remainingMs(deadline))),
      metadata: { app: "santa-protocol" }
    };
    const createPromise = client.create(createOptions);
    createPromise
      .then((lateSession) => {
        if (createAbandoned) void lateSession.close().catch(() => undefined);
      })
      .catch(() => undefined);

    try {
      session = await recordStep(steps, deadline, "create_sandbox", "LuxorSandbox.create", async () => createPromise);
    } catch (error) {
      if (error instanceof StepFailure && error.timedOut) createAbandoned = true;
      throw error;
    }

    if (!session) throw new StepFailure("create_sandbox", "Luxor returned no session handle.");
    const activeSession = session;

    await recordStep(steps, deadline, "write_script", `session.writeFile(${GIFT_SCOUT_SCRIPT_PATH})`, async () =>
      activeSession.writeFile(GIFT_SCOUT_SCRIPT_PATH, GIFT_SCOUT_SEARCH_SCRIPT)
    );

    const inputJson = JSON.stringify({ wish: input.wish, budget: input.budget, currency: input.currency });
    await recordStep(steps, deadline, "write_input", `session.writeFile(${GIFT_SCOUT_INPUT_PATH})`, async () =>
      activeSession.writeFile(GIFT_SCOUT_INPUT_PATH, inputJson)
    );

    const execResult = await recordStep(steps, deadline, "exec_search", `node ${GIFT_SCOUT_SCRIPT_PATH}`, async (signal) => {
      const result = await activeSession.exec("node", {
        args: [GIFT_SCOUT_SCRIPT_PATH],
        timeoutMs: Math.max(1, remainingMs(deadline) - TERMINATE_BUDGET_MS),
        signal,
        maxOutputBytes: 8_192
      });
      if (result.status !== "SUCCEEDED" || result.exitCode !== 0) {
        const stderrText = decode(result.stderr).trim();
        const stderr = summarise(stderrText || `no stderr; status ${result.status}`);
        throw new StepFailure(
          "exec_search",
          `Search command ended with status ${result.status} and exit code ${result.exitCode}.`,
          { exitCode: result.exitCode, stderrSummary: stderr, timedOut: result.status === "TIMED_OUT" }
        );
      }
      return result;
    });
    const completedExecStep = [...steps].reverse().find((step) => step.name === "exec_search");
    if (completedExecStep) completedExecStep.exitCode = execResult.exitCode;

    const parsed = await recordStep(steps, deadline, "read_results", `session.readFile(${GIFT_SCOUT_OUTPUT_PATH})`, async () => {
      const bytes = await activeSession.readFile(GIFT_SCOUT_OUTPUT_PATH);
      return parseScriptOutput(bytes, input);
    });
    output = parsed.output;
    listings = parsed.listings;
  } catch (error) {
    const fallbackStep = steps.find((step) => step.status === "failed")?.name ?? "create_sandbox";
    firstFailure = normaliseStepFailure(error, fallbackStep);
  } finally {
    const terminateFailure = await terminateSession(session, steps, deadline);
    if (!firstFailure && terminateFailure) firstFailure = terminateFailure;
    logRun(session?.id ?? null, steps, Date.now() - runStarted);
  }

  if (firstFailure) {
    const explanation = buildFailureExplanation(firstFailure, steps);
    return {
      mode: "live",
      label: LUXOR_LIVE_LABEL,
      sessionId: session?.id ?? null,
      steps,
      listings: [],
      explanation,
      error: {
        step: firstFailure.step,
        message: redactLuxorSecrets(firstFailure.message),
        exitCode: firstFailure.exitCode,
        stderrSummary: firstFailure.stderrSummary ? summarise(firstFailure.stderrSummary) : undefined
      }
    };
  }

  if (!session || !output) {
    throw new Error("Luxor run finished without output or failure; this should be impossible");
  }

  return {
    mode: "live",
    label: LUXOR_LIVE_LABEL,
    sessionId: session.id,
    steps,
    listings,
    explanation: buildSuccessExplanation(input, output, session.id)
  };
}
