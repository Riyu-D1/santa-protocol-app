/**
 * Black-box full-game rehearsal runner.
 *
 * This script drives a target Next.js server only through its HTTP API and
 * verifies the resulting rows through Supabase. It is deliberately careful
 * about output: no secrets, complete phone numbers, wishlist text, message
 * bodies, or assignment pairs are printed.
 *
 * Usage:
 *   pnpm rehearse [--url http://localhost:3000] [--keep]
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z, type ZodType } from "zod";
import { signLinqWebhookBodyForTest } from "../lib/linq/signature";
import type { AgentName, GameState } from "../lib/types/enums";
import {
  agentRunSchema,
  assignmentSchema,
  gameSchema,
  giftIdeaSchema,
  guardianEventSchema,
  messageSchema,
  outboxSchema,
  paymentSchema,
  playerSchema,
  pollSchema,
  webhookEventSchema,
  wishSchema,
  type AgentRun,
  type Assignment,
  type Game,
  type GiftIdea,
  type GuardianEvent,
  type Message,
  type OutboxMessage,
  type Payment,
  type Player,
  type Poll,
  type WebhookEvent,
  type Wish
} from "../lib/types/database";

const DEFAULT_BASE_URL = "http://localhost:3000";
const WEBHOOK_PROCESS_TIMEOUT_MS = 90_000;
const WEBHOOK_POLL_INTERVAL_MS = 500;
const HTTP_TIMEOUT_MS = 60_000;
const CRON_TIMEOUT_MS = 60_000;
const STATE_WAIT_TIMEOUT_MS = 10_000;
const GIFT_SCOUT_WAIT_TIMEOUT_MS = 5_000;
const GIFT_SCOUT_OUTBOUND_WAIT_TIMEOUT_MS = 3_000;

const HOST_HANDLE = "+15550100000";
const FRIEND_HANDLES = ["+15550100001", "+15550100002", "+15550100003"] as const;
const ALL_HANDLES = [HOST_HANDLE, ...FRIEND_HANDLES] as const;

const REQUIRED_ENV_NAMES = [
  "LINQ_WEBHOOK_SECRET",
  "ADMIN_TOKEN",
  "CRON_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY"
] as const;

type RequiredEnvName = (typeof REQUIRED_ENV_NAMES)[number];
type RequiredEnv = Record<RequiredEnvName, string>;
type SupabaseServiceClient = SupabaseClient;
const gameIdRowSchema = z.object({ id: z.string() }).strict();

const GAME_STATE_ORDER: readonly GameState[] = [
  "DRAFT",
  "OPEN",
  "POLLING",
  "LOCKED",
  "DRAWN",
  "INTERVIEWING",
  "COLLECTING",
  "READY",
  "REVEALED",
  "CLOSED"
];

interface CliOptions {
  baseUrl: string;
  keep: boolean;
  help: boolean;
}

interface RehearsalContext {
  options: CliOptions;
  runId: string;
  env: RequiredEnv | null;
  supabase: SupabaseServiceClient | null;
  gameId: string | null;
  gameCode: string | null;
  eventCounter: number;
  trackedEventIds: Set<string>;
}

type BeatResult = "PASS" | "FAIL" | "SKIP";

interface BeatRow {
  beat: string;
  result: BeatResult;
  ms: number;
  agents: string;
  detail: string;
}

class BeatError extends Error {
  constructor(readonly safeDetail: string) {
    super(safeDetail);
    this.name = "BeatError";
  }
}

function fail(detail: string): never {
  throw new BeatError(detail);
}

function usage(): string {
  return [
    "Usage: pnpm rehearse [--url http://localhost:3000] [--keep]",
    "",
    "Options:",
    "  --url <url>  Target server base URL (default http://localhost:3000)",
    "  --keep       Keep rehearsal rows for inspection instead of cleaning them up"
  ].join("\n");
}

function parseArgs(argv: string[]): CliOptions {
  let baseUrl = DEFAULT_BASE_URL;
  let keep = false;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (arg === "--keep") {
      keep = true;
      continue;
    }
    if (arg === "--url") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("missing-url-value");
      baseUrl = value;
      index += 1;
      continue;
    }
    if (arg.startsWith("--url=")) {
      baseUrl = arg.slice("--url=".length);
      continue;
    }
    throw new Error("unknown-argument");
  }

  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("bad-protocol");
    if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error("bad-url-shape");
    baseUrl = parsed.toString().replace(/\/+$/, "");
  } catch {
    throw new Error("invalid-url");
  }

  return { baseUrl, keep, help };
}

function parseEnvValue(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return "";
  const quote = trimmed[0];
  if (quote === "'" || quote === '"') {
    let end = -1;
    for (let index = 1; index < trimmed.length; index += 1) {
      if (trimmed[index] === quote && trimmed[index - 1] !== "\\") {
        end = index;
        break;
      }
    }
    if (end > 0) {
      const inner = trimmed.slice(1, end);
      if (quote === "'") return inner;
      return inner
        .replace(/\\n/g, "\n")
        .replace(/\\r/g, "\r")
        .replace(/\\t/g, "\t")
        .replace(/\\"/g, '"')
        .replace(/\\'/g, "'")
        .replace(/\\\\/g, "\\");
    }
  }
  return trimmed.replace(/\s+#.*$/, "").trim();
}

function parseEnvFile(content: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const line of content.split(/\r?\n/)) {
    const cleaned = line.trim();
    if (!cleaned || cleaned.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(cleaned);
    if (!match) continue;
    entries.set(match[1], parseEnvValue(match[2]));
  }
  return entries;
}

function loadLocalEnvFiles(): void {
  const scriptDirectory = dirname(fileURLToPath(import.meta.url));
  const repositoryRoot = dirname(scriptDirectory);
  const shellProvidedKeys = new Set(Object.keys(process.env));

  for (const fileName of [".env", ".env.local"] as const) {
    const path = join(repositoryRoot, fileName);
    if (!existsSync(path)) continue;
    const entries = parseEnvFile(readFileSync(path, "utf8"));
    for (const [key, value] of entries) {
      if (!(REQUIRED_ENV_NAMES as readonly string[]).includes(key)) continue;
      // The real process environment always wins. Because .env.local is read
      // after .env, it can still replace a value that came only from .env.
      if (!shellProvidedKeys.has(key)) process.env[key] = value;
    }
  }
}

function readRequiredEnv(): RequiredEnv {
  const missing: string[] = [];
  const values = {} as RequiredEnv;
  for (const name of REQUIRED_ENV_NAMES) {
    const value = process.env[name]?.trim();
    if (!value) {
      missing.push(name);
      continue;
    }
    values[name] = value;
  }
  if (missing.length > 0) {
    fail(`missing required environment variables: ${missing.join(", ")}. For a credential-free local rehearsal of the game engine, use pnpm rehearse:local instead.`);
  }
  return values;
}

function maskHandle(handle: string): string {
  if (handle.length <= 9) return "+•••";
  return `${handle.slice(0, 5)}•••${handle.slice(-4)}`;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function elapsedMs(started: number): number {
  return Math.max(0, Math.round(performance.now() - started));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function addRow(rows: BeatRow[], row: BeatRow): void {
  rows.push(row);
}

async function runBeat(
  rows: BeatRow[],
  beat: string,
  agents: string,
  operation: () => Promise<string>
): Promise<boolean> {
  const started = performance.now();
  try {
    const detail = await operation();
    addRow(rows, { beat, result: "PASS", ms: elapsedMs(started), agents, detail });
    return true;
  } catch (error) {
    const detail = error instanceof BeatError ? error.safeDetail : "unexpected error";
    addRow(rows, { beat, result: "FAIL", ms: elapsedMs(started), agents, detail });
    return false;
  }
}

function addNotReached(rows: BeatRow[], beat: string, agents: string): false {
  addRow(rows, {
    beat,
    result: "FAIL",
    ms: 0,
    agents,
    detail: "not reached (earlier beat failed)"
  });
  return false;
}

function tableCell(value: string): string {
  return value.replace(/[|\r\n]+/g, " ").trim() || "-";
}

function printTable(rows: BeatRow[], overallOk: boolean): void {
  console.log("");
  console.log("| beat | result | ms | agents | detail |");
  console.log("|---|---|---:|---|---|");
  for (const row of rows) {
    console.log(
      `| ${tableCell(row.beat)} | ${row.result} | ${row.ms} | ${tableCell(row.agents)} | ${tableCell(row.detail)} |`
    );
  }
  console.log("");
  console.log(
    "Notes: host-start is a poll-close proxy because no START command exists. Payments are MOCK demo payments; no money moved."
  );
  console.log(`Overall: ${overallOk ? "PASS" : "FAIL"}`);
}

async function fetchJson(
  context: RehearsalContext,
  path: string,
  init: RequestInit,
  label: string,
  timeoutMs = HTTP_TIMEOUT_MS
): Promise<{ status: number; json: unknown | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${context.options.baseUrl}${path}`, {
      ...init,
      signal: controller.signal
    });
  } catch {
    clearTimeout(timer);
    throw new BeatError(`${label} request failed`);
  }

  try {
    const text = await response.text();
    if (!text) return { status: response.status, json: null };
    try {
      return { status: response.status, json: JSON.parse(text) as unknown };
    } catch {
      throw new BeatError(`${label} response was not JSON`);
    }
  } catch (error) {
    if (error instanceof BeatError) throw error;
    throw new BeatError(`${label} response could not be read`);
  } finally {
    clearTimeout(timer);
  }
}

function requireEnv(context: RehearsalContext): RequiredEnv {
  if (!context.env) fail("environment is not initialised");
  return context.env;
}

function requireSupabase(context: RehearsalContext): SupabaseServiceClient {
  if (!context.supabase) fail("database client is not initialised");
  return context.supabase;
}

function requireGameId(context: RehearsalContext): string {
  if (!context.gameId) fail("demo game is not initialised");
  return context.gameId;
}

function parseRows<Output>(schema: ZodType<Output>, value: unknown, table: string): Output[] {
  const parsed = z.array(schema).safeParse(value ?? []);
  if (!parsed.success) throw new BeatError(`unexpected database shape (${table})`);
  return parsed.data;
}

function parseRow<Output>(schema: ZodType<Output>, value: unknown, table: string): Output | null {
  if (value === null || value === undefined) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BeatError(`unexpected database shape (${table})`);
  return parsed.data;
}

async function readGame(context: RehearsalContext, gameId: string): Promise<Game | null> {
  const { data, error } = await requireSupabase(context).from("games").select("*").eq("id", gameId).maybeSingle();
  if (error) throw new BeatError("database read failed (games)");
  return parseRow(gameSchema, data, "games");
}

async function listGameRows<Output>(
  context: RehearsalContext,
  table: string,
  schema: ZodType<Output>,
  gameId: string
): Promise<Output[]> {
  const { data, error } = await requireSupabase(context).from(table).select("*").eq("game_id", gameId);
  if (error) throw new BeatError(`database read failed (${table})`);
  return parseRows(schema, data, table);
}

async function listPlayers(context: RehearsalContext, gameId: string): Promise<Player[]> {
  return listGameRows(context, "players", playerSchema, gameId);
}

async function listAssignments(context: RehearsalContext, gameId: string): Promise<Assignment[]> {
  return listGameRows(context, "assignments", assignmentSchema, gameId);
}

async function listWishes(context: RehearsalContext, gameId: string): Promise<Wish[]> {
  return listGameRows(context, "wishes", wishSchema, gameId);
}

async function listPayments(context: RehearsalContext, gameId: string): Promise<Payment[]> {
  return listGameRows(context, "payments", paymentSchema, gameId);
}

async function listPolls(context: RehearsalContext, gameId: string): Promise<Poll[]> {
  return listGameRows(context, "polls", pollSchema, gameId);
}

async function listOutbox(context: RehearsalContext, gameId: string): Promise<OutboxMessage[]> {
  return listGameRows(context, "outbox", outboxSchema, gameId);
}

async function listMessages(context: RehearsalContext, gameId: string): Promise<Message[]> {
  return listGameRows(context, "messages", messageSchema, gameId);
}

async function listGuardianEvents(context: RehearsalContext, gameId: string): Promise<GuardianEvent[]> {
  return listGameRows(context, "guardian_events", guardianEventSchema, gameId);
}

async function listAgentRuns(context: RehearsalContext, gameId: string): Promise<AgentRun[]> {
  return listGameRows(context, "agent_runs", agentRunSchema, gameId);
}

async function listGiftIdeas(context: RehearsalContext, gameId: string): Promise<GiftIdea[]> {
  return listGameRows(context, "gift_ideas", giftIdeaSchema, gameId);
}

async function readWebhookEvent(context: RehearsalContext, eventId: string): Promise<WebhookEvent | null> {
  const { data, error } = await requireSupabase(context)
    .from("webhook_events")
    .select("*")
    .eq("event_id", eventId)
    .maybeSingle();
  if (error) throw new BeatError("database read failed (webhook_events)");
  return parseRow(webhookEventSchema, data, "webhook_events");
}

async function waitForCondition(
  check: () => Promise<boolean>,
  timeoutMs: number,
  intervalMs = WEBHOOK_POLL_INTERVAL_MS
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    if (await check()) return true;
    await sleep(intervalMs);
  }
  return false;
}

function stateAtLeast(state: GameState, target: GameState): boolean {
  return GAME_STATE_ORDER.indexOf(state) >= GAME_STATE_ORDER.indexOf(target);
}

function outboxAgent(row: OutboxMessage): string | null {
  const agent = row.payload_json.agent;
  return typeof agent === "string" ? agent : null;
}

function hasOutboundEvidence(outboxRows: OutboxMessage[], messages: Message[], agent: AgentName): boolean {
  return (
    outboxRows.some((row) => outboxAgent(row) === agent) ||
    messages.some((row) => row.direction === "out" && row.agent === agent)
  );
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function wishLooksComplete(wish: Wish): boolean {
  const answered = stringArray(wish.sizes_json.answered);
  const noGos = stringArray(wish.sizes_json.no_gos);
  const sizes = stringArray(wish.sizes_json.sizes);
  const colours = stringArray(wish.sizes_json.colours);
  return (
    wish.likes.length > 0 &&
    wish.dislikes.length > 0 &&
    noGos.length > 0 &&
    (sizes.length > 0 || colours.length > 0) &&
    ["likes", "dislikes", "sizes", "nogos"].every((topic) => answered.includes(topic))
  );
}

async function setupPreflight(context: RehearsalContext): Promise<string> {
  const env = readRequiredEnv();
  context.env = env;
  let supabaseUrl: URL;
  try {
    supabaseUrl = new URL(env.SUPABASE_URL);
  } catch {
    fail("SUPABASE_URL is not a valid URL");
  }
  if (supabaseUrl.protocol !== "https:" && supabaseUrl.protocol !== "http:") {
    fail("SUPABASE_URL must use http or https");
  }
  context.supabase = createClient(supabaseUrl.toString(), env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });

  const health = await fetchJson(context, "/api/health", { method: "GET" }, "health", 10_000);
  if (health.status !== 200) fail(`health preflight failed (HTTP ${health.status})`);
  const healthBody = isRecord(health.json) ? health.json : null;
  if (healthBody?.rehearsal !== true) {
    fail("target is not in rehearsal mode; start it with LINQ_REHEARSAL=true");
  }

  const demo = await fetchJson(
    context,
    "/api/demo/start",
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.ADMIN_TOKEN}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ name: rehearsalGameName(context.runId) })
    },
    "demo start"
  );
  if (demo.status === 401) fail("demo start unauthorised; check ADMIN_TOKEN");
  if (demo.status === 403) fail("demo start forbidden; check DEMO_MODE on the target");
  if (demo.status !== 200) fail(`demo start rejected (HTTP ${demo.status})`);

  const body = isRecord(demo.json) ? demo.json : null;
  const gameBody = body && isRecord(body.game) ? body.game : null;
  const gameId = typeof gameBody?.id === "string" ? gameBody.id : null;
  const gameCode = typeof gameBody?.code === "string" ? gameBody.code : null;
  if (body?.ok !== true || !gameId || !gameCode) fail("demo start response was invalid");
  context.gameId = gameId;
  context.gameCode = gameCode;

  const game = await readGame(context, gameId);
  if (!game || game.code !== gameCode || game.state !== "OPEN" || game.is_demo !== true) {
    fail("demo game row was missing or invalid after creation");
  }
  return "rehearsal mode confirmed; demo game created";
}

async function waitForWebhookProcessed(context: RehearsalContext, eventId: string): Promise<void> {
  const deadline = Date.now() + WEBHOOK_PROCESS_TIMEOUT_MS;
  while (Date.now() <= deadline) {
    const row = await readWebhookEvent(context, eventId);
    if (row?.status === "processed") return;
    if (row?.status === "failed") fail("webhook processing failed");
    await sleep(WEBHOOK_POLL_INTERVAL_MS);
  }
  fail("webhook processing timed out");
}

async function postSignedWebhook(context: RehearsalContext, eventId: string, payload: unknown): Promise<void> {
  const env = requireEnv(context);
  context.trackedEventIds.add(eventId);
  const rawBody = JSON.stringify(payload);
  const timestampSeconds = Math.floor(Date.now() / 1000);
  const signature = signLinqWebhookBodyForTest(rawBody, eventId, timestampSeconds, env.LINQ_WEBHOOK_SECRET);

  const response = await fetchJson(
    context,
    "/api/linq/webhook",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-id": eventId,
        "webhook-timestamp": String(timestampSeconds),
        "webhook-signature": signature
      },
      body: rawBody
    },
    "webhook"
  );
  if (response.status === 401) fail("webhook signature rejected; check LINQ_WEBHOOK_SECRET");
  if (response.status !== 200) fail(`webhook rejected (HTTP ${response.status})`);
  const body = isRecord(response.json) ? response.json : null;
  if (body?.ok !== true) fail("webhook response was not ok");
  await waitForWebhookProcessed(context, eventId);
}

function nextEventId(context: RehearsalContext, kind: string): { eventId: string; messageId: string } {
  context.eventCounter += 1;
  const suffix = `${kind}-${context.eventCounter}`;
  return {
    eventId: `${context.runId}-evt-${suffix}`,
    messageId: `${context.runId}-msg-${suffix}`
  };
}

async function postTextMessageWebhook(
  context: RehearsalContext,
  input: { handle: string; chatId: string; text: string; group?: boolean }
): Promise<void> {
  const ids = nextEventId(context, "message");
  const payload = {
    event_type: "message.received",
    event_id: ids.eventId,
    data: {
      id: ids.messageId,
      chat: { id: input.chatId, is_group: input.group === true },
      sender_handle: { handle: input.handle },
      parts: [{ type: "text", value: input.text }]
    }
  };
  await postSignedWebhook(context, ids.eventId, payload);
}

async function postPollVoteWebhook(
  context: RehearsalContext,
  input: { handle: string; chatId: string; pollMessageId: string; optionId: string }
): Promise<void> {
  const ids = nextEventId(context, "vote");
  const payload = {
    event_type: "poll.vote.added",
    event_id: ids.eventId,
    data: {
      message_id: input.pollMessageId,
      option_id: input.optionId,
      sender_handle: { handle: input.handle },
      chat: { id: input.chatId, is_group: true }
    }
  };
  await postSignedWebhook(context, ids.eventId, payload);
}

function fakeDmChatId(context: RehearsalContext, index: number): string {
  return `${context.runId}-dm-${index}`;
}

function rehearsalGameName(runId: string): string {
  return `MOCK Rehearsal ${runId}`;
}

async function hostJoinBeat(context: RehearsalContext): Promise<string> {
  const gameId = requireGameId(context);
  if (!context.gameCode) fail("demo game code is missing");
  await postTextMessageWebhook(context, {
    handle: HOST_HANDLE,
    chatId: fakeDmChatId(context, 0),
    text: `JOIN ${context.gameCode}`
  });

  const [players, game, outboxRows] = await Promise.all([
    listPlayers(context, gameId),
    readGame(context, gameId),
    listOutbox(context, gameId)
  ]);
  const host = players.find((player) => player.handle === HOST_HANDLE);
  if (!host) fail("host player row was not created");
  if (!game || game.organiser_player_id !== host.id) fail("host is not the game organiser");
  if (host.state !== "CONSENTED") fail("host player did not reach CONSENTED");
  if (host.dm_chat_id !== fakeDmChatId(context, 0)) fail("host DM chat id is not the rehearsal chat id");
  const joinOutbound = outboxRows.some(
    (row) => outboxAgent(row) === "conductor" && row.idempotency_key.includes(`:conductor:join:${host.id}`)
  );
  if (!joinOutbound) fail("conductor join outbound intent is missing");
  return `organiser ${maskHandle(HOST_HANDLE)}; conductor join outbound recorded`;
}

async function friendsJoinBeat(context: RehearsalContext): Promise<string> {
  const gameId = requireGameId(context);
  if (!context.gameCode) fail("demo game code is missing");
  for (const [friendIndex, handle] of FRIEND_HANDLES.entries()) {
    await postTextMessageWebhook(context, {
      handle,
      chatId: fakeDmChatId(context, friendIndex + 1),
      text: `JOIN ${context.gameCode}`
    });
  }

  const [players, game, polls, outboxRows, messages] = await Promise.all([
    listPlayers(context, gameId),
    readGame(context, gameId),
    listPolls(context, gameId),
    listOutbox(context, gameId),
    listMessages(context, gameId)
  ]);
  if (players.length !== ALL_HANDLES.length) fail(`expected 4 players, found ${players.length}`);
  if (!players.every((player) => (player.dm_chat_id ?? "").startsWith(`${context.runId}-dm-`))) {
    fail("not every player uses a rehearsal-scoped DM chat id");
  }
  if (!game || game.state !== "POLLING") fail("game did not reach POLLING");
  if (!game.group_chat_id) fail("group chat id is missing");
  const budgetPoll = polls.find((poll) => poll.purpose === "budget");
  if (!budgetPoll) fail("budget poll row is missing");
  if (game.budget_poll_message_id !== budgetPoll.linq_message_id) fail("game does not reference the budget poll");

  const joinOutboundCount = players.filter((player) =>
    outboxRows.some(
      (row) => outboxAgent(row) === "conductor" && row.idempotency_key.includes(`:conductor:join:${player.id}`)
    )
  ).length;
  if (joinOutboundCount !== ALL_HANDLES.length) {
    fail(`conductor join outbound rows missing for ${ALL_HANDLES.length - joinOutboundCount} players`);
  }
  const pollOutbound =
    outboxRows.some((row) => outboxAgent(row) === "conductor" && row.idempotency_key.includes(":conductor:budget-poll-question")) ||
    messages.some((row) => row.direction === "out" && row.agent === "conductor" && row.kind === "poll");
  if (!pollOutbound) fail("conductor budget poll outbound evidence is missing");
  return "4 players joined; game is POLLING with a budget poll";
}

async function budgetVotesBeat(context: RehearsalContext): Promise<string> {
  const gameId = requireGameId(context);
  const [players, initialPolls, initialGame] = await Promise.all([
    listPlayers(context, gameId),
    listPolls(context, gameId),
    readGame(context, gameId)
  ]);
  const poll = initialPolls.find((row) => row.purpose === "budget");
  if (!poll) fail("budget poll row is missing");
  if (!initialGame?.group_chat_id) fail("group chat id is missing");
  const secondOption = poll.options_json[1];
  if (!secondOption || secondOption.text !== "$20") fail("second budget option is not $20");

  for (const player of players) {
    await postPollVoteWebhook(context, {
      handle: player.handle,
      chatId: initialGame.group_chat_id,
      pollMessageId: poll.linq_message_id,
      optionId: secondOption.option_id
    });
  }

  const pollsAfterVotes = await listPolls(context, gameId);
  const votedPoll = pollsAfterVotes.find((row) => row.id === poll.id);
  const localTally = votedPoll?.options_json.find((option) => option.option_id === secondOption.option_id)?.votes ?? 0;
  if (localTally !== ALL_HANDLES.length) fail(`local $20 tally expected 4, found ${localTally}`);

  const past = new Date(Date.now() - 1_000).toISOString();
  const { error: closeError } = await requireSupabase(context)
    .from("polls")
    .update({ closes_at: past })
    .eq("id", poll.id)
    .eq("game_id", gameId);
  if (closeError) throw new BeatError("database update failed (polls.closes_at)");

  const env = requireEnv(context);
  const cron = await fetchJson(
    context,
    "/api/cron/tick",
    {
      method: "GET",
      headers: { authorization: `Bearer ${env.CRON_SECRET}` }
    },
    "cron tick",
    CRON_TIMEOUT_MS
  );
  if (cron.status === 401) fail("cron tick unauthorised; check CRON_SECRET");
  if (cron.status !== 200) fail(`cron tick failed (HTTP ${cron.status})`);
  if (!isRecord(cron.json) || cron.json.ok !== true) fail("cron tick response was not ok");

  const progressed = await waitForCondition(async () => {
    const current = await readGame(context, gameId);
    return current !== null && stateAtLeast(current.state, "LOCKED");
  }, STATE_WAIT_TIMEOUT_MS);
  if (!progressed) fail("game did not progress beyond POLLING");

  const [finalGame, finalPolls] = await Promise.all([readGame(context, gameId), listPolls(context, gameId)]);
  const closedPoll = finalPolls.find((row) => row.id === poll.id);
  if (!finalGame) fail("game row disappeared");
  if (finalGame.budget_minor !== 2000) fail(`budget_minor expected 2000, found ${finalGame.budget_minor}`);
  if (closedPoll?.result_option_id !== secondOption.option_id) fail("budget poll did not close on the $20 option");
  return "host-start proxy: 4 votes for $20; poll closed early and budget is 2000";
}

async function matchmakerBeat(context: RehearsalContext): Promise<string> {
  const gameId = requireGameId(context);
  const drawn = await waitForCondition(async () => {
    const rows = await listAssignments(context, gameId);
    return rows.length === ALL_HANDLES.length;
  }, STATE_WAIT_TIMEOUT_MS);
  if (!drawn) fail("timed out waiting for 4 assignments");

  const [assignments, players, game] = await Promise.all([
    listAssignments(context, gameId),
    listPlayers(context, gameId),
    readGame(context, gameId)
  ]);
  if (!game || !stateAtLeast(game.state, "DRAWN")) fail("game did not reach DRAWN");
  if (assignments.length !== ALL_HANDLES.length) fail(`expected 4 assignments, found ${assignments.length}`);

  const playerIds = new Set(players.map((player) => player.id));
  const givers = new Set(assignments.map((assignment) => assignment.giver_id));
  const receivers = new Set(assignments.map((assignment) => assignment.receiver_id));
  const noSelfAssignments = assignments.every((assignment) => assignment.giver_id !== assignment.receiver_id);
  const giverPermutation =
    givers.size === playerIds.size && [...givers].every((playerId) => playerIds.has(playerId));
  const receiverPermutation =
    receivers.size === playerIds.size && [...receivers].every((playerId) => playerIds.has(playerId));
  if (!noSelfAssignments) fail("at least one self assignment was created");
  if (!giverPermutation || !receiverPermutation) fail("assignments are not a complete receiver permutation");
  return "4 assignments; no self assignments; receiver permutation valid";
}

// MOCK: synthetic, deliberately non-overlapping interview answers. Distinct
// likes matter because the Guardian correctly treats identical wish text in
// another receiver's profile as private to that receiver.
const INTERVIEW_ANSWERS = [
  [
    "Likes: wool jumpers and dark chocolate",
    "Dislikes: scented candles",
    "Sizes: medium, colour navy",
    "No-gos: gift cards"
  ],
  [
    "Likes: flannel shirts and sci-fi novels",
    "Dislikes: novelty mugs",
    "Sizes: large, colour grey",
    "No-gos: perfumes"
  ],
  [
    "Likes: leather gloves and coffee beans",
    "Dislikes: loud socks",
    "Sizes: uk 8, colour brown",
    "No-gos: alcohol"
  ],
  [
    "Likes: knitted scarves and baking tools",
    "Dislikes: plastic ornaments",
    "Sizes: small, colour black",
    "No-gos: pet-themed items"
  ]
].map((lines) => lines.join("\n"));

async function interviewerBeat(context: RehearsalContext): Promise<string> {
  const gameId = requireGameId(context);
  const players = await listPlayers(context, gameId);
  const playersByHandle = new Map(players.map((player) => [player.handle, player]));

  for (const [handleIndex, handle] of ALL_HANDLES.entries()) {
    const player = playersByHandle.get(handle);
    if (!player?.dm_chat_id) fail("a player DM chat id is missing");
    const answer = INTERVIEW_ANSWERS[handleIndex];
    if (!answer) fail("interview fixture is missing for a player");
    await postTextMessageWebhook(context, {
      handle,
      chatId: player.dm_chat_id,
      text: answer
    });
  }

  const complete = await waitForCondition(async () => {
    const [game, wishes] = await Promise.all([readGame(context, gameId), listWishes(context, gameId)]);
    if (!game || game.state !== "COLLECTING") return false;
    return players.every((player) => {
      const wish = wishes.find((row) => row.player_id === player.id);
      return wish !== undefined && wishLooksComplete(wish);
    });
  }, WEBHOOK_PROCESS_TIMEOUT_MS);

  if (!complete) {
    const [game, wishes] = await Promise.all([readGame(context, gameId), listWishes(context, gameId)]);
    const completeCount = players.filter((player) => {
      const wish = wishes.find((row) => row.player_id === player.id);
      return wish !== undefined && wishLooksComplete(wish);
    }).length;
    fail(`wishes complete for ${completeCount}/4 players; game state is ${game?.state ?? "missing"}`);
  }

  const [outboxRows, agentRuns, finalPlayers] = await Promise.all([
    listOutbox(context, gameId),
    listAgentRuns(context, gameId),
    listPlayers(context, gameId)
  ]);
  if (!finalPlayers.every((player) => player.state === "INTERVIEWED")) {
    fail("not every player reached INTERVIEWED");
  }
  const playersWithOutbound = players.filter((player) =>
    outboxRows.some(
      (row) => outboxAgent(row) === "interviewer" && row.idempotency_key.includes(`:interviewer:`) && row.idempotency_key.includes(player.id)
    )
  ).length;
  if (playersWithOutbound !== ALL_HANDLES.length) fail("interviewer outbound intents are missing for at least one player");
  const playersWithRuns = players.filter((player) => {
    const count = agentRuns.filter((row) => row.agent === "interviewer" && row.input_ref === `player:${player.id}`).length;
    return count >= 2;
  }).length;
  if (playersWithRuns !== ALL_HANDLES.length) fail("interviewer agent rows are missing for at least one player");
  return "wishes complete for 4 players; game is COLLECTING; interviewer evidence present";
}

async function giftScoutBeat(context: RehearsalContext): Promise<string> {
  const gameId = requireGameId(context);
  const assignments = await listAssignments(context, gameId);
  if (assignments.length !== ALL_HANDLES.length) fail("cannot audit gift scout without 4 assignments");
  const expectedReceiverByGiver = new Map(assignments.map((assignment) => [assignment.giver_id, assignment.receiver_id]));

  let latestIdeas: GiftIdea[] = [];
  const ideasReady = await waitForCondition(async () => {
    latestIdeas = await listGiftIdeas(context, gameId);
    return assignments.every((assignment) => latestIdeas.some((idea) => idea.giver_id === assignment.giver_id));
  }, GIFT_SCOUT_WAIT_TIMEOUT_MS);

  if (!ideasReady) {
    const coveredGivers = new Set(latestIdeas.map((idea) => idea.giver_id)).size;
    fail(`gift ideas missing for ${ALL_HANDLES.length - coveredGivers}/4 givers; integration absent or incomplete`);
  }

  const giversWithTooFewIdeas = assignments.filter(
    (assignment) => latestIdeas.filter((idea) => idea.giver_id === assignment.giver_id).length < 3
  ).length;
  if (giversWithTooFewIdeas > 0) fail(`gift ideas incomplete for ${giversWithTooFewIdeas}/4 givers`);

  const invalidReferences = latestIdeas.filter(
    (idea) => expectedReceiverByGiver.get(idea.giver_id) !== idea.receiver_id
  ).length;
  if (invalidReferences > 0) fail("gift ideas violate assignment references");

  let giversWithOutbound = 0;
  await waitForCondition(async () => {
    const [outboxRows, messages, players] = await Promise.all([
      listOutbox(context, gameId),
      listMessages(context, gameId),
      listPlayers(context, gameId)
    ]);
    giversWithOutbound = assignments.filter((assignment) => {
      const giver = players.find((player) => player.id === assignment.giver_id);
      if (!giver?.dm_chat_id) return false;
      return (
        outboxRows.some((row) => outboxAgent(row) === "giftscout" && row.chat_id === giver.dm_chat_id) ||
        messages.some((row) => row.direction === "out" && row.agent === "giftscout" && row.chat_id === giver.dm_chat_id)
      );
    }).length;
    return giversWithOutbound === ALL_HANDLES.length;
  }, GIFT_SCOUT_OUTBOUND_WAIT_TIMEOUT_MS);
  if (giversWithOutbound !== ALL_HANDLES.length) {
    fail(`gift ideas exist but giftscout outbound rows are missing for ${ALL_HANDLES.length - giversWithOutbound} givers`);
  }
  return "gift ideas present for every giver; giftscout outbound recorded";
}

async function treasurerBeat(context: RehearsalContext): Promise<string> {
  const gameId = requireGameId(context);
  const [players, payments] = await Promise.all([listPlayers(context, gameId), listPayments(context, gameId)]);
  const activePlayers = players.filter((player) => player.state !== "LEFT");
  const potRows = payments.filter((payment) => payment.purpose === "pot");
  if (potRows.length !== activePlayers.length) {
    fail(`expected one pot payment per player, found ${potRows.length}`);
  }
  if (!activePlayers.every((player) => potRows.filter((payment) => payment.player_id === player.id).length === 1)) {
    fail("pot payment rows are not exactly one per player");
  }
  if (!potRows.every((payment) => payment.status === "requested")) fail("not all pot payments are requested");
  if (!potRows.every((payment) => (payment.linq_payment_request_id ?? "").startsWith("MOCK:"))) {
    fail("not all payment request ids are labelled MOCK");
  }
  if (!potRows.every((payment) => typeof payment.card_message_id === "string" && payment.card_message_id.length > 0)) {
    fail("treasurer payment outbound evidence is incomplete");
  }
  const potTotal = potRows.reduce((sum, payment) => sum + payment.amount_minor, 0);
  if (potTotal !== 2000) fail(`pot payment total expected 2000, found ${potTotal}`);

  const env = requireEnv(context);
  for (const payment of potRows) {
    const response = await fetchJson(
      context,
      "/api/payments/demo-mark-paid",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${env.ADMIN_TOKEN}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({ paymentId: payment.id })
      },
      "demo mark paid"
    );
    if (response.status === 401) fail("demo mark paid unauthorised; check ADMIN_TOKEN");
    if (response.status !== 200) fail(`demo mark paid rejected (HTTP ${response.status})`);
    const body = isRecord(response.json) ? response.json : null;
    if (body?.ok !== true || body.label !== "MOCK" || body.money_moved !== false) {
      fail("demo mark paid response was not a MOCK no-money receipt");
    }
  }

  const finalPayments = (await listPayments(context, gameId)).filter((payment) => payment.purpose === "pot");
  if (!finalPayments.every((payment) => payment.status === "succeeded" && typeof payment.paid_at === "string")) {
    fail("not all MOCK payments reached succeeded");
  }
  return `${potRows.length} MOCK demo payments marked paid; no money moved`;
}

function groupConfettiEffect(row: OutboxMessage): boolean {
  const effect = row.payload_json.effect;
  return isRecord(effect) && effect.name === "confetti" && effect.type === "screen";
}

async function revealBeat(context: RehearsalContext): Promise<string> {
  const gameId = requireGameId(context);
  const revealed = await waitForCondition(async () => {
    const game = await readGame(context, gameId);
    return game?.state === "REVEALED";
  }, WEBHOOK_PROCESS_TIMEOUT_MS);
  if (!revealed) fail("game did not reach REVEALED");

  const [players, outboxRows, messages] = await Promise.all([
    listPlayers(context, gameId),
    listOutbox(context, gameId),
    listMessages(context, gameId)
  ]);
  const activePlayers = players.filter((player) => player.state !== "LEFT");
  if (!activePlayers.every((player) => player.state === "REVEALED")) {
    fail("not every active player reached REVEALED");
  }

  const santaRows = outboxRows.filter((row) => outboxAgent(row) === "santa");
  const teasePresent = santaRows.some((row) => row.idempotency_key === `game:${gameId}:santa:tease`);
  const revealDmCount = santaRows.filter((row) => row.idempotency_key.startsWith(`game:${gameId}:santa:reveal-dm:`)).length;
  if (!teasePresent || revealDmCount !== ALL_HANDLES.length) fail("santa reveal outbound rows are incomplete");

  const effectInOutbox = santaRows.some(
    (row) => row.idempotency_key === `game:${gameId}:santa:group-confetti` && groupConfettiEffect(row)
  );
  const effectInMessages = messages.some(
    (row) => row.direction === "out" && row.agent === "santa" && row.kind === "effect"
  );
  if (!effectInOutbox && !effectInMessages) fail("santa group confetti effect evidence is missing");
  return "state REVEALED; 4 reveal DMs and group confetti recorded";
}

async function guardianAuditBeat(context: RehearsalContext): Promise<string> {
  const gameId = requireGameId(context);
  const [guardianRows, messages, outboxRows, giftIdeas] = await Promise.all([
    listGuardianEvents(context, gameId),
    listMessages(context, gameId),
    listOutbox(context, gameId),
    listGiftIdeas(context, gameId)
  ]);
  if (guardianRows.length === 0) fail("no guardian rows exist");

  const blockedGuardianRows = guardianRows.filter((row) => row.verdict === "blocked").length;
  const blockedMessageRows = messages.filter((row) => row.direction === "out" && row.guardian_verdict === "blocked").length;
  if (blockedGuardianRows > 0 || blockedMessageRows > 0) {
    fail(`unexpected blocked rows in happy path (guardian ${blockedGuardianRows}, messages ${blockedMessageRows})`);
  }

  const expectedAgents: AgentName[] = ["conductor", "interviewer", "treasurer", "santa"];
  if (giftIdeas.length > 0) expectedAgents.push("giftscout");
  const missingAgents = expectedAgents.filter((agent) => !hasOutboundEvidence(outboxRows, messages, agent));
  if (missingAgents.length > 0) fail(`missing outbound rows for agents: ${missingAgents.join(",")}`);
  return `${guardianRows.length} guardian rows; no blocked rows; outbound evidence for expected agents`;
}

async function findRehearsalGameIds(context: RehearsalContext): Promise<{ ids: string[]; lookupFailed: boolean }> {
  const ids = new Set<string>();
  if (context.gameId) ids.add(context.gameId);
  if (!context.supabase) return { ids: [...ids], lookupFailed: false };

  try {
    const { data, error } = await context.supabase
      .from("games")
      .select("id")
      .eq("name", rehearsalGameName(context.runId));
    if (error) return { ids: [...ids], lookupFailed: true };
    for (const row of parseRows(gameIdRowSchema, data, "games")) ids.add(row.id);
    return { ids: [...ids], lookupFailed: false };
  } catch {
    return { ids: [...ids], lookupFailed: true };
  }
}

async function cleanupRehearsal(context: RehearsalContext): Promise<string[]> {
  if (!context.supabase) return [];
  const failures = new Set<string>();
  const client = context.supabase;
  const lookup = await findRehearsalGameIds(context);
  if (lookup.lookupFailed) failures.add("games");

  async function deleteByGame(table: string, gameId: string): Promise<void> {
    try {
      const { error } = await client.from(table).delete().eq("game_id", gameId);
      if (error) failures.add(table);
    } catch {
      failures.add(table);
    }
  }

  // Children that reference players come first; players and then the game come last.
  for (const gameId of lookup.ids) {
    for (const table of [
      "gift_ideas",
      "payments",
      "assignments",
      "exclusions",
      "wishes",
      "agentcards",
      "agent_runs",
      "guardian_events",
      "messages",
      "polls",
      "outbox",
      "players"
    ] as const) {
      await deleteByGame(table, gameId);
    }
  }

  const eventIds = [...context.trackedEventIds];
  if (eventIds.length > 0) {
    try {
      const { error } = await client.from("webhook_events").delete().in("event_id", eventIds);
      if (error) failures.add("webhook_events");
    } catch {
      failures.add("webhook_events");
    }
  }

  if (lookup.ids.length > 0) {
    try {
      const { error } = await client.from("games").delete().in("id", lookup.ids);
      if (error) failures.add("games");
    } catch {
      failures.add("games");
    }
  }
  return [...failures];
}

const BEAT_ORDER: Array<{ beat: string; agents: string }> = [
  { beat: "setup/preflight", agents: "system" },
  { beat: "host JOIN", agents: "conductor" },
  { beat: "friends JOIN", agents: "conductor" },
  { beat: "budget votes/host-start proxy", agents: "conductor" },
  { beat: "matchmaker draw", agents: "matchmaker,conductor" },
  { beat: "interviewer answers", agents: "interviewer,conductor" },
  { beat: "gift scout", agents: "giftscout" },
  { beat: "treasurer demo payments", agents: "treasurer" },
  { beat: "reveal", agents: "santa" },
  { beat: "guardian/outbound audit", agents: "guardian,system" }
];

function fillMissingBeats(rows: BeatRow[]): void {
  for (const descriptor of BEAT_ORDER) {
    if (!rows.some((row) => row.beat === descriptor.beat)) addNotReached(rows, descriptor.beat, descriptor.agents);
  }
}

async function executeBeats(context: RehearsalContext, rows: BeatRow[]): Promise<void> {
  const setupOk = await runBeat(rows, "setup/preflight", "system", () => setupPreflight(context));
  const hostOk = setupOk
    ? await runBeat(rows, "host JOIN", "conductor", () => hostJoinBeat(context))
    : addNotReached(rows, "host JOIN", "conductor");
  const friendsOk = hostOk
    ? await runBeat(rows, "friends JOIN", "conductor", () => friendsJoinBeat(context))
    : addNotReached(rows, "friends JOIN", "conductor");
  const votesOk = friendsOk
    ? await runBeat(rows, "budget votes/host-start proxy", "conductor", () => budgetVotesBeat(context))
    : addNotReached(rows, "budget votes/host-start proxy", "conductor");
  const drawOk = votesOk
    ? await runBeat(rows, "matchmaker draw", "matchmaker,conductor", () => matchmakerBeat(context))
    : addNotReached(rows, "matchmaker draw", "matchmaker,conductor");
  const interviewerOk = drawOk
    ? await runBeat(rows, "interviewer answers", "interviewer,conductor", () => interviewerBeat(context))
    : addNotReached(rows, "interviewer answers", "interviewer,conductor");

  // Gift Scout is required for the overall result, but its absence must not
  // prevent the independent payment and reveal beats from being rehearsed.
  if (interviewerOk) {
    await runBeat(rows, "gift scout", "giftscout", () => giftScoutBeat(context));
  } else {
    addNotReached(rows, "gift scout", "giftscout");
  }

  const treasurerOk = interviewerOk
    ? await runBeat(rows, "treasurer demo payments", "treasurer", () => treasurerBeat(context))
    : addNotReached(rows, "treasurer demo payments", "treasurer");
  if (treasurerOk) {
    await runBeat(rows, "reveal", "santa", () => revealBeat(context));
  } else {
    addNotReached(rows, "reveal", "santa");
  }

  if (interviewerOk) {
    await runBeat(rows, "guardian/outbound audit", "guardian,system", () => guardianAuditBeat(context));
  } else {
    addNotReached(rows, "guardian/outbound audit", "guardian,system");
  }
}

async function run(): Promise<number> {
  let options: CliOptions;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch {
    console.error("Invalid rehearsal arguments.\n");
    console.error(usage());
    return 2;
  }
  if (options.help) {
    console.log(usage());
    return 0;
  }

  loadLocalEnvFiles();
  const context: RehearsalContext = {
    options,
    runId: `rehearsal-${Date.now().toString(36)}-${randomBytes(5).toString("hex")}`,
    env: null,
    supabase: null,
    gameId: null,
    gameCode: null,
    eventCounter: 0,
    trackedEventIds: new Set<string>()
  };
  const rows: BeatRow[] = [];

  try {
    try {
      await executeBeats(context, rows);
    } catch {
      addRow(rows, {
        beat: "runner",
        result: "FAIL",
        ms: 0,
        agents: "system",
        detail: "unexpected runner failure"
      });
    }
    fillMissingBeats(rows);
  } finally {
    const cleanupStarted = performance.now();
    if (options.keep) {
      addRow(rows, {
        beat: "cleanup",
        result: "SKIP",
        ms: elapsedMs(cleanupStarted),
        agents: "system",
        detail: "--keep supplied; rows retained"
      });
    } else {
      const failures = await cleanupRehearsal(context);
      addRow(rows, {
        beat: "cleanup",
        result: failures.length === 0 ? "PASS" : "FAIL",
        ms: elapsedMs(cleanupStarted),
        agents: "system",
        detail:
          failures.length === 0
            ? "game rows and tracked webhook events removed"
            : `CLEANUP FAIL in: ${Array.from(new Set(failures)).join(",")}`
      });
    }
  }

  const cleanupRow = rows.find((row) => row.beat === "cleanup");
  const requiredBeatsOk = BEAT_ORDER.every((descriptor) => rows.some((row) => row.beat === descriptor.beat && row.result === "PASS"));
  const runnerOk = !rows.some((row) => row.beat === "runner" && row.result !== "PASS");
  const cleanupOk = options.keep ? cleanupRow?.result === "SKIP" : cleanupRow?.result === "PASS";
  const overallOk = requiredBeatsOk && runnerOk && cleanupOk;
  printTable(rows, overallOk);
  return overallOk ? 0 : 1;
}

run()
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch(() => {
    // Last-resort privacy-preserving guard. Normal beat failures are reported
    // in the table; this only covers a failure before the table can print.
    console.error("rehearsal failed unexpectedly before reporting");
    process.exitCode = 1;
  });
