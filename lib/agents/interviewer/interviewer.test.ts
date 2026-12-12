import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseClient, DbFilter, SelectManyOptions } from "../../db/client";
import { agentRuns } from "../../db/agent-runs";
import { games } from "../../db/games";
import { players } from "../../db/players";
import { wishes } from "../../db/wishes";
import type { EventMedia } from "../../types";
import { extractWishFacts, isInterviewComplete, nextTopic } from "./extract";
import extractionFixture from "./fixtures/extraction.MOCK.json";
import formatFixture from "./fixtures/message-format.MOCK.json";
import { countEmoji, enforceMessageRules, finishBubble, splitSentences } from "./format";
import type { InterviewerAi } from "./ai-adapter";
import { createInterviewer, InterviewerError } from "./interview";
import { bubbleText } from "./messages";
import { recordedIntents, resetRecordedIntents } from "./outbound-stub";
import type { ReplyRequest, ReplyResult } from "./reply-adapter";

type RowData = Record<string, unknown>;

const ALLOWED_EMOJI = ["🎅", "🎁", "🤫", "✅", "🎄"];

function applyDefaults(table: string, row: RowData): RowData {
  const now = new Date().toISOString();
  const withIds: RowData = { ...row };
  if (table !== "webhook_events") withIds.id ??= randomUUID();
  withIds.created_at ??= now;
  withIds.updated_at ??= now;

  if (table === "games") {
    withIds.state ??= "DRAFT";
    withIds.budget_minor ??= 0;
    withIds.currency ??= "usd";
    withIds.rules_json ??= {};
    withIds.is_demo ??= false;
    withIds.ref_code ??= randomUUID();
    withIds.organiser_player_id ??= null;
    withIds.exchange_date ??= null;
    withIds.join_deadline ??= null;
    withIds.group_chat_id ??= null;
    withIds.budget_poll_message_id ??= null;
    withIds.referred_by_game_id ??= null;
  }
  if (table === "players") {
    withIds.state ??= "JOINED";
    withIds.is_outside_user ??= true;
    withIds.dm_chat_id ??= null;
    withIds.consented_at ??= null;
  }
  if (table === "wishes") {
    withIds.likes ??= [];
    withIds.dislikes ??= [];
    withIds.sizes_json ??= {};
    withIds.notes ??= null;
    withIds.raw_ref ??= null;
    withIds.vision_summary ??= null;
  }
  if (table === "agent_runs") {
    withIds.input_ref ??= null;
    withIds.output_summary ??= null;
    withIds.model ??= null;
    withIds.latency_ms ??= null;
    withIds.error ??= null;
  }
  return withIds;
}

class MemoryDatabaseClient implements DatabaseClient {
  private readonly tables = new Map<string, RowData[]>();

  private rows(table: string): RowData[] {
    const rows = this.tables.get(table) ?? [];
    this.tables.set(table, rows);
    return rows;
  }

  async insert(table: string, values: object): Promise<unknown> {
    const row = applyDefaults(table, { ...values });
    this.rows(table).push(row);
    return structuredClone(row);
  }

  async insertMany(table: string, values: object[]): Promise<unknown[]> {
    const inserted: unknown[] = [];
    for (const value of values) inserted.push(await this.insert(table, value));
    return inserted;
  }

  async selectById(table: string, id: string): Promise<unknown | null> {
    return this.rows(table).find((row) => row.id === id) ?? null;
  }

  async selectOneBy(table: string, column: string, value: string | number | boolean): Promise<unknown | null> {
    return this.rows(table).find((row) => row[column] === value) ?? null;
  }

  async selectMany(table: string, options: SelectManyOptions = {}): Promise<unknown[]> {
    const matches = this.rows(table).filter((row) =>
      (options.filters ?? []).every((filter) => matchesFilter(row, filter))
    );
    if (options.orderBy) {
      const { column, ascending = true } = options.orderBy;
      matches.sort((left, right) => {
        const compared = String(left[column] ?? "").localeCompare(String(right[column] ?? ""));
        return ascending ? compared : -compared;
      });
    }
    return matches.slice(0, options.limit ?? matches.length).map((row) => structuredClone(row));
  }

  async updateById(table: string, id: string, patch: object): Promise<unknown | null> {
    return this.updateByColumn(table, "id", id, patch);
  }

  async updateByColumn(
    table: string,
    column: string,
    value: string | number | boolean,
    patch: object
  ): Promise<unknown | null> {
    const row = this.rows(table).find((candidate) => candidate[column] === value);
    if (!row) return null;
    Object.assign(row, patch, { updated_at: new Date().toISOString() });
    return structuredClone(row);
  }

  async count(table: string, filters: DbFilter[] = []): Promise<number> {
    return this.rows(table).filter((row) => filters.every((filter) => matchesFilter(row, filter))).length;
  }
}

function matchesFilter(row: RowData, filter: DbFilter): boolean {
  const actual = row[filter.column];
  const expected = filter.value;
  if (filter.operator === "eq") return actual === expected;
  if (filter.operator === "not_null") return actual !== null && actual !== undefined;
  if (typeof actual !== "string" && typeof actual !== "number") return false;
  if (typeof expected !== "string" && typeof expected !== "number") return false;
  if (filter.operator === "lt") return actual < expected;
  if (filter.operator === "lte") return actual <= expected;
  if (filter.operator === "gt") return actual > expected;
  return actual >= expected;
}

function assertBubble(text: string): void {
  expect(splitSentences(text).length).toBeLessThanOrEqual(2);
  expect(text.length).toBeLessThanOrEqual(160);
  expect(countEmoji(text)).toBeLessThanOrEqual(1);
  expect(text).not.toMatch(/\*\*|__|\[.+\]\(.+\)|^#/m);
  for (const emoji of text.match(/\p{Extended_Pictographic}\uFE0F?/gu) ?? []) {
    expect(ALLOWED_EMOJI).toContain(emoji.replace("\uFE0F", ""));
  }
  expect(text).not.toMatch(/\bcolor\b/i);
  expect(text).not.toMatch(/\bfavorite\b/i);
  expect(text).not.toMatch(/your santa is/i);
  expect(text).not.toMatch(/\bSam\b/);
  expect(text).not.toMatch(/\+447700900222/);
}

async function seed(client: MemoryDatabaseClient, dmChatId: string | null = "mock-dm-chat") {
  const game = await games.create({ code: `MOCK${randomUUID().slice(0, 4)}`, name: "MOCK game" }, client);
  const player = await players.create(
    {
      game_id: game.id,
      handle: "+447700900111",
      display_name: "MOCK Rowan",
      dm_chat_id: dmChatId,
      joined_via: "manual"
    },
    client
  );
  await players.create(
    {
      game_id: game.id,
      handle: "+447700900222",
      display_name: "Sam Rivera",
      dm_chat_id: "mock-other-chat",
      joined_via: "manual"
    },
    client
  );
  return { game, player };
}

const MOCK_TELEMETRY: ReplyResult["telemetry"] = {
  provider: "nebius",
  model: "MOCK-nebius",
  latencyMs: 12,
  tokensPerSec: 80,
  promptTokens: 20,
  completionTokens: 8,
  at: "2026-12-12T00:00:00.000Z"
};

function echoReply(text?: string): (input: ReplyRequest) => Promise<ReplyResult> {
  return async (input) => {
    const content = input.messages.at(-1)?.content ?? "";
    const marker = "\nDraft: ";
    const draft = content.slice(content.lastIndexOf(marker) + marker.length);
    return { text: text ?? draft, telemetry: MOCK_TELEMETRY };
  };
}

function interviewerFor(client: MemoryDatabaseClient, ai?: InterviewerAi, reply = echoReply()) {
  return createInterviewer({ client, ai, reply });
}

describe("[MOCK] interviewer", () => {
  beforeEach(() => {
    resetRecordedIntents();
  });

  it("extracts likes, dislikes, sizes, colours and no-gos from the MOCK fixture", () => {
    const full = extractWishFacts(extractionFixture.fullText, null);
    expect(full.likes).toEqual(extractionFixture.fullTextExpected.likes);
    expect(full.dislikes).toEqual(extractionFixture.fullTextExpected.dislikes);
    expect(full.sizes).toEqual(extractionFixture.fullTextExpected.sizes);
    expect(full.colours).toEqual(extractionFixture.fullTextExpected.colours);
    expect(full.noGos).toEqual(extractionFixture.fullTextExpected.noGos);
    expect(isInterviewComplete(full)).toBe(true);

    const labelled = extractWishFacts(extractionFixture.labelled, null);
    expect(labelled.likes).toEqual(extractionFixture.labelledExpected.likes);
    expect(labelled.dislikes).toEqual(extractionFixture.labelledExpected.dislikes);
    expect(labelled.sizes).toEqual(extractionFixture.labelledExpected.sizes);
    expect(labelled.colours).toEqual(extractionFixture.labelledExpected.colours);
    expect(labelled.noGos).toEqual(extractionFixture.labelledExpected.noGos);
  });

  it("enforces message format rules from the MOCK fixture", () => {
    for (const testCase of formatFixture.cases) {
      const actual =
        "forbidden" in testCase && testCase.forbidden
          ? finishBubble(testCase.draft, testCase.forbidden)
          : enforceMessageRules(testCase.draft);
      expect(actual, testCase.name).toBe(testCase.expected);
      assertBubble(actual);
    }
  });

  it("keeps the persona prompt inside this folder", () => {
    const prompt = readFileSync(new URL("./prompt.md", import.meta.url), "utf8");
    expect(prompt).toMatch(/Interviewer/);
    expect(prompt).toMatch(/never name other players/i);
    expect(prompt).toMatch(/at most 2 sentences/i);
    expect(prompt).toMatch(/British English/);
    expect(prompt).toMatch(/🎅 🎁 🤫 ✅ 🎄/);
    expect(prompt).toMatch(/no markdown/i);
    expect(prompt).toMatch(/STOP/);
  });

  it("does not import Linq or assignments", () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const imports = readdirSync(dir)
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .flatMap((name) => readFileSync(join(dir, name), "utf8").split("\n"))
      .filter((line) => line.startsWith("import"));
    expect(imports.join("\n")).not.toContain("linq");
    expect(imports.join("\n")).not.toContain("assignments");
  });

  it("starts a private DM about the player's own wishes and returns intents", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const reply = vi.fn(echoReply());
    const { startInterview } = interviewerFor(client, undefined, reply);

    const intents = await startInterview(game.id, player.id);

    expect(reply).toHaveBeenCalledTimes(2);
    expect(reply.mock.calls[0]?.[0].system).toMatch(/never name other players/i);
    expect(reply.mock.calls[0]?.[0].maxTokens).toBe(120);
    expect(reply.mock.calls[0]?.[0].messages[0]?.content).toContain("Draft: ");

    expect(intents).toHaveLength(2);
    expect(recordedIntents().map((intent) => intent.idempotencyKey)).toEqual(
      intents.map((intent) => intent.idempotencyKey)
    );
    expect(bubbleText(intents[0])).toContain("Santa Protocol · Interviewer");
    expect(bubbleText(intents[1])).not.toContain("Santa Protocol · Interviewer");
    expect(intents.map(bubbleText).join(" ")).toMatch(/your own wishes/i);
    expect(intents.map(bubbleText).join(" ")).toMatch(/STOP/);
    expect(intents.map(bubbleText).join(" ")).toMatch(/likes/i);
    expect(intents.map(bubbleText).join(" ")).toMatch(/no-gos/i);
    for (const intent of intents) {
      expect(intent.agent).toBe("interviewer");
      expect(intent.chatId).toBe("mock-dm-chat");
      expect(intent.gameId).toBe(game.id);
      expect(intent.effect).toBeUndefined();
      expect(intent.idempotencyKey).toMatch(
        new RegExp(`^game:${game.id}:interviewer:(intro|ask|ready):${player.id}$`)
      );
      assertBubble(bubbleText(intent));
    }
  });

  it("asks the missing topics, saves the wish, and stops after no-gos", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const { handleDm } = interviewerFor(client);

    const likes = await handleDm(game.id, player.id, "I love wool jumpers and dark chocolate", []);
    expect(likes.profile.likes).toEqual(["wool jumpers", "dark chocolate"]);
    expect(likes.profile.source).toBe("text");
    expect(bubbleText(likes.intents[0])).toMatch(/rather not receive/i);

    const dislikes = await handleDm(game.id, player.id, "I hate scented candles", []);
    expect(dislikes.profile.dislikes).toEqual(["scented candles"]);
    expect(bubbleText(dislikes.intents[0])).toMatch(/sizes or colours/i);

    const sizes = await handleDm(game.id, player.id, "medium, colour navy", []);
    expect(sizes.profile.sizes_json).toMatchObject({ sizes: ["medium"], colours: ["navy"] });
    expect(bubbleText(sizes.intents[0])).toMatch(/no-gos/i);

    const done = await handleDm(game.id, player.id, "No gift cards", []);
    expect(done.profile.notes).toBe("No-gos: gift cards");
    expect(done.profile.source).toBe("text");
    expect(isInterviewComplete(extractWishFacts("", null))).toBe(false);
    expect(bubbleText(done.intents[0])).toMatch(/that's plenty/i);
    expect((await players.getById(player.id, client))?.state).toBe("INTERVIEWED");
    expect(await wishes.listByPlayer(player.id, client)).toHaveLength(1);
    for (const intent of [likes, dislikes, sizes, done].flatMap((turn) => turn.intents)) assertBubble(bubbleText(intent));
  });

  it("skips sizes when the wishes are not something you wear", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const { handleDm } = interviewerFor(client);

    const likes = await handleDm(game.id, player.id, "I love mystery novels", []);
    expect(nextTopic({ likes: likes.profile.likes, dislikes: [], sizes: [], colours: [], noGos: [], answered: ["likes"] })).toBe(
      "dislikes"
    );
    const dislikes = await handleDm(game.id, player.id, "I hate horror films", []);
    expect(bubbleText(dislikes.intents[0])).toMatch(/no-gos/i);
    expect(bubbleText(dislikes.intents[0])).not.toMatch(/sizes or colours/i);
  });

  it("saves a photo wish from a MOCK vision summary", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const describeImage = vi.fn(async () => ({
      summary: `${extractionFixture.visionSummary} Reach me on +447700900999.`,
      tags: ["MOCK", "scarf"]
    }));
    const transcribe = vi.fn(async () => "unused");
    const { handleDm } = interviewerFor(client, { describeImage, transcribe });
    const media: EventMedia[] = [{ url: "https://example.com/MOCK-scarf.jpg", mime: "image/jpeg", kind: "image" }];

    const turn = await handleDm(game.id, player.id, "this is the sort of thing", media);

    expect(describeImage).toHaveBeenCalledOnce();
    expect(describeImage).toHaveBeenCalledWith(media[0].url, expect.stringMatching(/do not name other people/i));
    expect(transcribe).not.toHaveBeenCalled();
    expect(turn.profile.source).toBe("photo");
    expect(turn.profile.vision_summary).toContain("MOCK navy wool scarf");
    expect(turn.profile.likes).toContain("navy wool scarf");
    expect(turn.profile.sizes_json).toMatchObject({ sizes: ["medium"], colours: ["navy"], no_gos: ["sequins"] });
    const runs = await agentRuns.listByGame(game.id, client);
    expect(runs.at(-1)?.model).toBe("MOCK-nebius");
    expect(runs.at(-1)?.output_summary).toContain("provider=nebius model=MOCK-nebius latencyMs=12 tok/s=80");
    expect(runs.at(-1)?.output_summary).not.toContain("+447700900999");
    expect(runs.at(-1)?.output_summary).toContain("+447…99");
    assertBubble(bubbleText(turn.intents[0]));
  });

  it("transcribes a voice note and extracts the same way", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const describeImage = vi.fn(async () => ({ summary: "unused", tags: [] }));
    const transcribe = vi.fn(async () => extractionFixture.voiceTranscript);
    const { handleDm } = interviewerFor(client, { describeImage, transcribe });
    const media: EventMedia[] = [{ url: "https://example.com/MOCK-note.m4a", mime: "audio/mp4", kind: "voice_note" }];

    const turn = await handleDm(game.id, player.id, "", media);

    expect(transcribe).toHaveBeenCalledWith(media[0].url);
    expect(describeImage).not.toHaveBeenCalled();
    expect(turn.profile.source).toBe("voice");
    expect(turn.profile.likes).toEqual(["board games"]);
    expect(turn.profile.dislikes).toEqual(["noisy toys"]);
    expect(turn.profile.notes).toBe("No-gos: plastic tat");
    expect((await players.getById(player.id, client))?.state).toBe("INTERVIEWED");
    expect(bubbleText(turn.intents[0])).toMatch(/that's plenty/i);
  });

  it("respects STOP and LEAVE without another question", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const { handleDm, startInterview } = interviewerFor(client);

    const stopped = await handleDm(game.id, player.id, "STOP", []);
    expect((await players.getById(player.id, client))?.state).toBe("LEFT");
    expect(bubbleText(stopped.intents[0])).toMatch(/you're out/i);
    expect(bubbleText(stopped.intents[0])).not.toMatch(/\?/);
    assertBubble(bubbleText(stopped.intents[0]));

    const again = await handleDm(game.id, player.id, "I love socks", []);
    expect(again.intents).toEqual([]);
    expect(await startInterview(game.id, player.id)).toEqual([]);

    const other = await seed(client);
    const left = await interviewerFor(client).handleDm(other.game.id, other.player.id, "Leave!", []);
    expect((await players.getById(other.player.id, client))?.state).toBe("LEFT");
    expect(bubbleText(left.intents[0])).toMatch(/you're out/i);
  });

  it("enforces format rules on the model reply, not the draft", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const messy = formatFixture.cases[0];
    const { handleDm } = interviewerFor(client, undefined, echoReply(messy.draft));

    const turn = await handleDm(game.id, player.id, "I love wool jumpers", []);

    expect(bubbleText(turn.intents[0])).toBe(messy.expected);
    assertBubble(bubbleText(turn.intents[0]));
  });

  it("refuses to open a DM when the player has no chat yet", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client, null);
    await expect(interviewerFor(client).startInterview(game.id, player.id)).rejects.toBeInstanceOf(InterviewerError);
  });
});
