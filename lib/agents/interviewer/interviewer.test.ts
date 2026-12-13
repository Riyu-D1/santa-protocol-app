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

function questionCount(text: string): number {
  return text.match(/\?/g)?.length ?? 0;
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

  it("marks casual noncommittal answers as answered without storing fake preferences", () => {
    const answers = [
      "idk",
      "I don't know",
      "dunno",
      "not sure",
      "no clue",
      "whatever",
      "anything",
      "surprise me",
      "up to you",
      "no preference",
      "don't mind",
      "meh",
      "I guess",
      "kind of",
      "maybe not"
    ];

    for (const answer of answers) {
      const facts = extractWishFacts(answer, "likes");
      expect(facts.answered, answer).toEqual(["likes"]);
      expect(facts.likes, answer).toEqual([]);
      expect(facts.dislikes, answer).toEqual([]);
      expect(facts.noGos, answer).toEqual([]);
    }
  });

  it("covers skip variants without storing them as wishes", () => {
    for (const answer of ["skip", "skip this", "skip this question", "pass", "next question", "can we skip this one"]) {
      const facts = extractWishFacts(answer, "nogos");
      expect(facts.answered, answer).toEqual(["nogos"]);
      expect(facts.noGos, answer).toEqual([]);
    }
  });

  it("understands trailing uncertainty without turning it into a no-go", () => {
    for (const answer of ["no idea what I want", "I don't know what I want", "idk what I want", "no idea what to get"]) {
      const facts = extractWishFacts(answer, "likes");
      expect(facts.answered, answer).toEqual(["likes"]);
      expect(facts.likes, answer).toEqual([]);
      expect(facts.noGos, answer).toEqual([]);
    }
  });

  it("marks casual answers as answered for whichever topic is pending", () => {
    const cases = [
      ["idk", "likes"],
      ["anything", "dislikes"],
      ["no preference", "sizes"],
      ["surprise me", "nogos"]
    ] as const;

    for (const [answer, topic] of cases) {
      const facts = extractWishFacts(answer, topic);
      expect(facts.answered, answer).toEqual([topic]);
      expect(facts.likes, answer).toEqual([]);
      expect(facts.dislikes, answer).toEqual([]);
      expect(facts.noGos, answer).toEqual([]);
    }
  });

  it("keeps real preferences in mixed and hedged answers", () => {
    const mixed = extractWishFacts("idk, maybe socks", "likes");
    expect(mixed.likes).toEqual(["socks"]);
    expect(mixed.answered).toEqual(["likes"]);

    for (const answer of [
      "maybe socks",
      "I guess socks",
      "kind of like socks",
      "sort of socks",
      "I think I love socks",
      "I don't know what I want, maybe socks",
      "I don't know what I want but maybe socks",
      "dunno but maybe socks",
      "I have no idea what I want but maybe socks"
    ]) {
      expect(extractWishFacts(answer, "likes").likes, answer).toEqual(["socks"]);
    }

    const labelled = extractWishFacts("likes: idk, maybe socks", "likes");
    expect(labelled.likes).toEqual(["socks"]);
    expect(labelled.answered).toEqual(["likes"]);

    const mixedWithCue = extractWishFacts("idk, maybe socks. I hate candles", "likes");
    expect(mixedWithCue.likes).toEqual(["socks"]);
    expect(mixedWithCue.dislikes).toEqual(["candles"]);

    const emptyCue = extractWishFacts("no-gos: idk", "nogos");
    expect(emptyCue.noGos).toEqual([]);
    expect(emptyCue.answered).toEqual(["nogos"]);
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
    expect(prompt).toMatch(/draw is already done/i);
    expect(prompt).toMatch(/one question/i);
    expect(prompt).toMatch(/concrete example/i);
    expect(prompt).toMatch(/No preference noted/);
    expect(prompt).toMatch(/Gift Scout uses the list secretly next/i);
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

  it("opens with clear interview instructions and a likes-only example question", async () => {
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

    const opening = bubbleText(intents[0]);
    const firstQuestion = bubbleText(intents[1]);
    expect(opening).toContain("Santa Protocol · Interviewer");
    expect(opening).toMatch(/interview is starting/i);
    expect(opening).toMatch(/Secret Santa draw is already done/i);
    expect(questionCount(opening)).toBe(0);

    expect(firstQuestion).not.toContain("Santa Protocol · Interviewer");
    expect(firstQuestion).toMatch(/one question at a time/i);
    expect(firstQuestion).toMatch(/short answers are fine/i);
    expect(firstQuestion).toContain("'skip'");
    expect(firstQuestion).toMatch(/STOP leaves/);
    expect(firstQuestion).toMatch(/what do you like/i);
    expect(firstQuestion).toMatch(/socks/);
    expect(firstQuestion).toMatch(/coffee/);
    expect(firstQuestion).toMatch(/anything/);
    expect(firstQuestion).not.toMatch(/\bdislikes?\b|\bsizes?\b|\bcolours?\b|\bno-gos?\b/i);
    expect(questionCount(firstQuestion)).toBe(1);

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

  it("uses deterministic opening copy when AI drops the interview-start facts", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const { startInterview } = interviewerFor(client, undefined, echoReply("Welcome! Let's chat."));

    const intents = await startInterview(game.id, player.id);
    const opening = bubbleText(intents[0]);
    const firstQuestion = bubbleText(intents[1]);

    expect(opening).toMatch(/interview is starting/i);
    expect(opening).toMatch(/Secret Santa draw is already done/i);
    expect(firstQuestion).toMatch(/one question at a time/i);
    expect(firstQuestion).toMatch(/socks, coffee or anything/);
    for (const intent of intents) assertBubble(bubbleText(intent));
  });

  it("asks one example question at a time, confirms answers, and explains completion", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const { handleDm } = interviewerFor(client);

    const likes = await handleDm(game.id, player.id, "I love wool jumpers and dark chocolate", []);
    const likesBubble = bubbleText(likes.intents[0]);
    expect(likes.profile.likes).toEqual(["wool jumpers", "dark chocolate"]);
    expect(likes.profile.source).toBe("text");
    expect(likesBubble).toMatch(/^Saved: wool jumpers, dark chocolate\./);
    expect(likesBubble).toMatch(/rather not receive/i);
    expect(likesBubble).toMatch(/scented candles/);
    expect(questionCount(likesBubble)).toBe(1);

    const dislikes = await handleDm(game.id, player.id, "I hate scented candles", []);
    const dislikesBubble = bubbleText(dislikes.intents[0]);
    expect(dislikes.profile.dislikes).toEqual(["scented candles"]);
    expect(dislikesBubble).toMatch(/^Saved: not scented candles\./);
    expect(dislikesBubble).toMatch(/size or colour/i);
    expect(dislikesBubble).toMatch(/medium or navy/);
    expect(questionCount(dislikesBubble)).toBe(1);

    const sizes = await handleDm(game.id, player.id, "medium, colour navy", []);
    const sizesBubble = bubbleText(sizes.intents[0]);
    expect(sizes.profile.sizes_json).toMatchObject({ sizes: ["medium"], colours: ["navy"] });
    expect(sizesBubble).toMatch(/^Saved: size medium, colour navy\./);
    expect(sizesBubble).toMatch(/hard no-gos/i);
    expect(sizesBubble).toMatch(/gift cards or edible treats/);
    expect(questionCount(sizesBubble)).toBe(1);

    const done = await handleDm(game.id, player.id, "No gift cards", []);
    const doneBubble = bubbleText(done.intents[0]);
    expect(done.profile.notes).toBe("No-gos: gift cards");
    expect(done.profile.source).toBe("text");
    expect(isInterviewComplete(extractWishFacts("", null))).toBe(false);
    expect(doneBubble).toMatch(/^Saved: no gift cards\./);
    expect(doneBubble).toContain("The draw is already done");
    expect(doneBubble).toContain("Gift Scout uses your list secretly next");
    expect(doneBubble).toContain("Santa reveals once everyone's interviews and payments are done");
    expect(questionCount(doneBubble)).toBe(0);
    expect((await players.getById(player.id, client))?.state).toBe("INTERVIEWED");
    expect(await wishes.listByPlayer(player.id, client)).toHaveLength(1);
    for (const intent of [likes, dislikes, sizes, done].flatMap((turn) => turn.intents)) assertBubble(bubbleText(intent));
  });

  it("confirms the short answer 'socks' before the next single question", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const { handleDm } = interviewerFor(client);

    const turn = await handleDm(game.id, player.id, "socks", []);
    const bubble = bubbleText(turn.intents[0]);

    expect(turn.profile.likes).toEqual(["socks"]);
    expect(bubble).toMatch(/^Saved: socks\./);
    expect(bubble).toMatch(/rather not receive/i);
    expect(questionCount(bubble)).toBe(1);
    assertBubble(bubble);
  });

  it("treats 'idk' and 'anything' as no preference rather than fake likes", async () => {
    for (const answer of ["idk", "anything"]) {
      const client = new MemoryDatabaseClient();
      const { game, player } = await seed(client);
      const { handleDm } = interviewerFor(client);

      const turn = await handleDm(game.id, player.id, answer, []);
      const bubble = bubbleText(turn.intents[0]);

      expect(turn.profile.likes, answer).toEqual([]);
      expect(turn.profile.dislikes, answer).toEqual([]);
      expect(turn.profile.sizes_json, answer).toMatchObject({ answered: ["likes"] });
      expect(bubble, answer).toMatch(/^No preference noted\./);
      expect(bubble, answer).toMatch(/rather not receive/i);
      assertBubble(bubble);
    }
  });

  it("stores only socks from the mixed answer 'idk, maybe socks'", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const { handleDm } = interviewerFor(client);

    const turn = await handleDm(game.id, player.id, "idk, maybe socks", []);
    const bubble = bubbleText(turn.intents[0]);

    expect(turn.profile.likes).toEqual(["socks"]);
    expect(turn.profile.likes).not.toContain("idk");
    expect(turn.profile.likes).not.toContain("maybe socks");
    expect(bubble).toMatch(/^Saved: socks\./);
    assertBubble(bubble);
  });

  it("moves on after a skip variant with a no-preference confirmation", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const { handleDm } = interviewerFor(client);

    const turn = await handleDm(game.id, player.id, "skip this", []);
    const bubble = bubbleText(turn.intents[0]);

    expect(turn.profile.likes).toEqual([]);
    expect(turn.profile.sizes_json).toMatchObject({ answered: ["likes"] });
    expect(bubble).toMatch(/^No preference noted\./);
    expect(bubble).toMatch(/rather not receive/i);
    assertBubble(bubble);
  });

  it("still completes when every relevant topic gets a casual answer or skip", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const { handleDm } = interviewerFor(client);

    await handleDm(game.id, player.id, "idk", []);
    const dislikes = await handleDm(game.id, player.id, "whatever", []);
    expect(bubbleText(dislikes.intents[0])).toMatch(/hard no-gos/i);
    const done = await handleDm(game.id, player.id, "skip please", []);
    const bubble = bubbleText(done.intents[0]);

    expect(done.profile.likes).toEqual([]);
    expect(done.profile.dislikes).toEqual([]);
    expect(done.profile.sizes_json).toMatchObject({ no_gos: [], answered: ["likes", "dislikes", "nogos"] });
    expect((await players.getById(player.id, client))?.state).toBe("INTERVIEWED");
    expect(bubble).toMatch(/^No preference noted\./);
    expect(bubble).toContain("Gift Scout uses your list secretly next");
    assertBubble(bubble);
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
    expect(bubbleText(dislikes.intents[0])).not.toMatch(/size or colour/i);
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
    expect(bubbleText(turn.intents[0])).toContain("The draw is already done");
    expect(bubbleText(turn.intents[0])).toContain("Gift Scout uses your list secretly next");
    assertBubble(bubbleText(turn.intents[0]));
  });

  it("falls back to text-only extraction and records the error when vision fails", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const describeImage = vi.fn(async () => {
      throw new Error("MOCK vision down");
    });
    const transcribe = vi.fn(async () => "unused");
    const { handleDm } = interviewerFor(client, { describeImage, transcribe });
    const media: EventMedia[] = [{ url: "https://example.com/MOCK-broken.jpg", mime: "image/jpeg", kind: "image" }];

    const turn = await handleDm(game.id, player.id, "socks", media);

    expect(turn.profile.likes).toEqual(["socks"]);
    expect(turn.profile.source).toBe("text");
    expect(turn.profile.vision_summary).toBeNull();
    const runs = await agentRuns.listByGame(game.id, client);
    expect(runs.at(-1)?.error).toContain("vision_failed");
    expect(runs.at(-1)?.output_summary).toContain("media_fallback=photo");
    expect(bubbleText(turn.intents[0])).toMatch(/^Saved: socks\./);
    assertBubble(bubbleText(turn.intents[0]));
  });

  it("falls back to text-only extraction and records the error when transcription fails", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const describeImage = vi.fn(async () => ({ summary: "unused", tags: [] }));
    const transcribe = vi.fn(async () => {
      throw new Error("MOCK transcription down");
    });
    const { handleDm } = interviewerFor(client, { describeImage, transcribe });
    const media: EventMedia[] = [{ url: "https://example.com/MOCK-broken.m4a", mime: "audio/mp4", kind: "voice_note" }];

    const turn = await handleDm(game.id, player.id, "I love board games", media);

    expect(turn.profile.likes).toEqual(["board games"]);
    expect(turn.profile.source).toBe("text");
    const runs = await agentRuns.listByGame(game.id, client);
    expect(runs.at(-1)?.error).toContain("transcription_failed");
    expect(runs.at(-1)?.output_summary).toContain("media_fallback=voice");
    assertBubble(bubbleText(turn.intents[0]));
  });

  it("keeps the media webhook alive and re-asks when there is no readable text", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const describeImage = vi.fn(async () => {
      throw new Error("MOCK vision down");
    });
    const transcribe = vi.fn(async () => "unused");
    const { handleDm } = interviewerFor(client, { describeImage, transcribe });
    const media: EventMedia[] = [{ url: "https://example.com/MOCK-broken.jpg", mime: "image/jpeg", kind: "image" }];

    const turn = await handleDm(game.id, player.id, "", media);
    const bubble = bubbleText(turn.intents[0]);

    expect(turn.profile.likes).toEqual([]);
    expect(turn.profile.sizes_json).toMatchObject({ answered: [] });
    expect(bubble).toMatch(/^I couldn't read that photo\./);
    expect(bubble).toMatch(/what do you like/i);
    expect(questionCount(bubble)).toBe(1);
    const runs = await agentRuns.listByGame(game.id, client);
    expect(runs.at(-1)?.error).toContain("vision_failed");
    assertBubble(bubble);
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

  it("keeps faithful polished wording but enforces message format rules", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const faithfulButMessy =
      "**Got it, socks are saved.** What would you rather not receive, for example scented candles?";
    const { handleDm } = interviewerFor(client, undefined, echoReply(faithfulButMessy));

    const turn = await handleDm(game.id, player.id, "socks", []);

    expect(bubbleText(turn.intents[0])).toBe(
      "Got it, socks are saved. What would you rather not receive, for example scented candles?"
    );
    assertBubble(bubbleText(turn.intents[0]));
  });

  it("uses the deterministic draft when AI output is nonsense or loses question examples", async () => {
    for (const weakOutput of [
      "blorp flimflam",
      "What would you rather not receive?",
      "Saved: socks. What would you rather not receive? Scented candles."
    ]) {
      const client = new MemoryDatabaseClient();
      const { game, player } = await seed(client);
      const reply = vi.fn(echoReply(weakOutput));
      const { handleDm } = interviewerFor(client, undefined, reply);

      const turn = await handleDm(game.id, player.id, "socks", []);
      const bubble = bubbleText(turn.intents[0]);

      expect(reply, weakOutput).toHaveBeenCalledOnce();
      expect(bubble, weakOutput).toMatch(/^Saved: socks\./);
      expect(bubble, weakOutput).toMatch(/rather not receive/i);
      expect(bubble, weakOutput).toMatch(/scented candles or novelty mugs/);
      assertBubble(bubble);
    }
  });

  it("uses the deterministic draft when the AI reply throws", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const throwingReply = vi.fn(async () => {
      throw new Error("MOCK AI down");
    });
    const { handleDm } = interviewerFor(client, undefined, throwingReply);

    const turn = await handleDm(game.id, player.id, "socks", []);
    const bubble = bubbleText(turn.intents[0]);

    expect(throwingReply).toHaveBeenCalledOnce();
    expect(bubble).toMatch(/^Saved: socks\./);
    expect(bubble).toMatch(/scented candles or novelty mugs/);
    assertBubble(bubble);
  });

  it("uses deterministic completion copy when AI output drops the next-step timing", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client);
    const { handleDm } = interviewerFor(client, undefined, echoReply("All done, cheers!"));

    await handleDm(game.id, player.id, "mystery novels", []);
    await handleDm(game.id, player.id, "none", []);
    const done = await handleDm(game.id, player.id, "none", []);
    const bubble = bubbleText(done.intents[0]);

    expect(bubble).toMatch(/^No preference noted\./);
    expect(bubble).toContain("The draw is already done");
    expect(bubble).toContain("Gift Scout uses your list secretly next");
    expect(bubble).toContain("Santa reveals once everyone's interviews and payments are done");
    expect(questionCount(bubble)).toBe(0);
    assertBubble(bubble);
  });

  it("refuses to open a DM when the player has no chat yet", async () => {
    const client = new MemoryDatabaseClient();
    const { game, player } = await seed(client, null);
    await expect(interviewerFor(client).startInterview(game.id, player.id)).rejects.toBeInstanceOf(InterviewerError);
  });
});
