import { afterEach, describe, expect, it, vi } from "vitest";
import { closeDuePolls, handleEvent, recoverOpenGames, type ConductorDependencies } from "../agents/conductor";
import { copy } from "../agents/conductor/copy";
import { createInterviewer, type ReplyRequest as InterviewerReplyRequest } from "../agents/interviewer";
import { assignments, games, players, polls } from "../db";
import type { InternalEvent, OutboundIntent } from "../types";
import type { LinqClient, LinqMessageContent } from "./client";
import { deliverIntents } from "./deliver-intents";
import { createGameChat } from "./groups";
import { send } from "./outbound";
import { createPoll } from "./polls";
import { processWebhookPayload } from "./processor";
import { MockMemoryDatabaseClient } from "./testing/memory-db";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function messagePayload(input: { eventId: string; messageId: string; chatId: string; handle: string; text: string }) {
  return {
    event_type: "message.received",
    event_id: input.eventId,
    data: {
      id: input.messageId,
      chat: { id: input.chatId, is_group: false },
      sender_handle: { handle: input.handle },
      parts: [{ type: "text", value: input.text }]
    }
  };
}

function pollVotePayload(input: { eventId: string; pollMessageId: string; optionId: string; handle: string; chatId: string }) {
  return {
    event_type: "poll.vote.added",
    event_id: input.eventId,
    data: {
      message_id: input.pollMessageId,
      option_id: input.optionId,
      sender_handle: { handle: input.handle },
      chat: { id: input.chatId, is_group: true }
    }
  };
}

function textOf(intent: OutboundIntent): string {
  return intent.parts.map((part) => (part.type === "text" ? String(part.value ?? "") : "")).join("\n");
}

const telemetry = () => ({
  provider: "nebius" as const,
  model: "mock-model",
  latencyMs: 1,
  tokensPerSec: 1,
  promptTokens: 1,
  completionTokens: 1,
  at: new Date().toISOString()
});

const handles = ["+15550000001", "+15550000002", "+15550000003"];
const dmChats = ["dm-1", "dm-2", "dm-3"];

function setup(options: { failCreatePoll?: boolean } = {}) {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://example.com");
  vi.stubEnv("DEMO_MODE", "true");
  vi.stubEnv("NEBIUS_API_KEY", "");
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubEnv("LINQ_REHEARSAL", "false");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("MOCK network is disabled");
    })
  );
  const db = new MockMemoryDatabaseClient();
  const tally = new Map([
    ["opt-10", 0],
    ["opt-20", 0],
    ["opt-30", 0]
  ]);
  let failPoll = options.failCreatePoll === true;
  let counter = 0;
  const linq = {
    createChat: vi.fn(async (input: Parameters<LinqClient["createChat"]>[0]) => {
      void input;
      return { chatId: "group-instant", messageId: "group-opening" };
    }),
    updateChat: vi.fn(async (chatId: string, input: { display_name?: string }) => {
      void chatId;
      void input;
    }),
    sendMessage: vi.fn(async (chatId: string, message: LinqMessageContent) => {
      void chatId;
      void message;
      counter += 1;
      return { messageId: `out-${counter}` };
    }),
    createPoll: vi.fn(async (chatId: string, opts: string[], key: string) => {
      void chatId;
      void opts;
      void key;
      if (failPoll) throw new Error("MOCK createPoll outage");
      return { messageId: "poll-instant", optionIds: ["opt-10", "opt-20", "opt-30"] };
    }),
    getPoll: vi.fn(async (messageId: string) => {
      void messageId;
      return [...tally.entries()].map(([option_id, votes]) => ({ option_id, votes }));
    })
  } satisfies Pick<LinqClient, "createChat" | "updateChat" | "sendMessage" | "createPoll" | "getPoll">;

  const intents: OutboundIntent[] = [];
  const outboundSend = async (intent: OutboundIntent) => {
    intents.push(intent);
    return send(intent, { db, linq, flush: true });
  };
  const interviewer = createInterviewer({
    client: db,
    ai: { describeImage: vi.fn(async () => ({ summary: "MOCK", tags: [] })), transcribe: vi.fn(async () => "MOCK") },
    reply: vi.fn(async (input: InterviewerReplyRequest) => {
      const prompt = input.messages.at(-1)?.content ?? "";
      return { text: /Draft:\s*([\s\S]*)$/.exec(prompt)?.[1]?.trim() || "MOCK question 🎁", telemetry: telemetry() };
    }),
    deliver: (list) => deliverIntents(list, { db, outboundSend })
  });
  const conductorReply = vi.fn(async () => ({ text: "MOCK answer", telemetry: telemetry() }));
  const conductorDeps: ConductorDependencies = {
    db,
    outboundSend,
    reply: conductorReply,
    createGameChat: (gameId, playerIds, openingText) =>
      createGameChat(gameId, playerIds, openingText, { db, linq, fromNumber: "+15550000000" }),
    createPoll: (chatId, question, opts, deps) => createPoll(chatId, question, opts, { linq, skipQuestion: deps?.skipQuestion }),
    startInterview: interviewer.startInterview
  };
  const processorDeps = {
    db,
    conductor: (event: InternalEvent) => handleEvent(event, conductorDeps),
    interviewer: interviewer.handleDm,
    outboundSend,
    reply: conductorReply,
    track: vi.fn(),
    demoMode: true,
    linq
  };
  return { db, linq, tally, intents, conductorDeps, processorDeps, setFailPoll: (value: boolean) => (failPoll = value) };
}

async function joinAll(ctx: ReturnType<typeof setup>, code: string) {
  for (const [index, handle] of handles.entries()) {
    await processWebhookPayload(
      messagePayload({ eventId: `join-${index}`, messageId: `join-msg-${index}`, chatId: dmChats[index], handle, text: `JOIN ${code}` }),
      ctx.processorDeps
    );
  }
}

describe("[MOCK] instant progress from texts alone", () => {
  it("A: the third JOIN creates the group and sends the budget poll in the same request", async () => {
    const ctx = setup();
    const game = await games.create({ code: "INSTA", name: "MOCK instant", state: "OPEN", is_demo: true }, ctx.db);
    await joinAll(ctx, "INSTA");

    const current = await games.getById(game.id, ctx.db);
    expect(current).toMatchObject({ state: "POLLING", group_chat_id: "group-instant", budget_poll_message_id: "poll-instant" });
    const gamePolls = await polls.listByGame(game.id, ctx.db);
    expect(gamePolls).toHaveLength(1);
    expect(gamePolls[0]).toMatchObject({ purpose: "budget", linq_message_id: "poll-instant", result_option_id: null });
    expect(ctx.linq.createPoll).toHaveBeenCalledTimes(1);
    const intro = ctx.intents.find((intent) => intent.idempotencyKey === `game:${game.id}:conductor:budget-poll-question`);
    expect(intro?.chatId).toBe("group-instant");
    expect(textOf(intro as OutboundIntent)).toBe(copy.pollIntro);
    expect(ctx.linq.sendMessage).toHaveBeenCalledWith("group-instant", expect.anything());
  });

  it("B: the last vote closes the poll, draws and starts interviews in the same request", async () => {
    const ctx = setup();
    const game = await games.create({ code: "VOTE", name: "MOCK votes", state: "OPEN", is_demo: true }, ctx.db);
    await joinAll(ctx, "VOTE");
    expect((await games.getById(game.id, ctx.db))?.state).toBe("POLLING");
    const joined = await players.listByGame(game.id, ctx.db);
    expect(joined).toHaveLength(3);

    const votes = ["opt-30", "opt-20", "opt-30"];
    for (const [index, player] of joined.entries()) {
      ctx.tally.set(votes[index], (ctx.tally.get(votes[index]) ?? 0) + 1);
      await processWebhookPayload(
        pollVotePayload({ eventId: `vote-${index}`, pollMessageId: "poll-instant", optionId: votes[index], handle: player.handle, chatId: "group-instant" }),
        ctx.processorDeps
      );
      if (index === 1) {
        expect((await games.getById(game.id, ctx.db))?.state).toBe("POLLING");
        expect((await polls.listByGame(game.id, ctx.db))[0].result_option_id).toBeNull();
        expect(await assignments.countByGame(game.id, ctx.db)).toBe(0);
      }
    }

    const poll = (await polls.listByGame(game.id, ctx.db))[0];
    expect(poll.result_option_id).toBe("opt-30");
    expect(await games.getById(game.id, ctx.db)).toMatchObject({ state: "INTERVIEWING", budget_minor: 3000 });
    const pairs = await assignments.listByGame(game.id, ctx.db);
    const ids = joined.map((player) => player.id).sort();
    expect(pairs).toHaveLength(3);
    expect(pairs.every((pair) => pair.giver_id !== pair.receiver_id)).toBe(true);
    expect(pairs.map((pair) => pair.giver_id).sort()).toEqual(ids);
    expect(pairs.map((pair) => pair.receiver_id).sort()).toEqual(ids);
    for (const player of joined) {
      const dm = ctx.intents.find((intent) => intent.agent === "interviewer" && intent.idempotencyKey.endsWith(`:${player.id}`));
      expect(dm?.chatId).toBe(player.dm_chat_id);
    }
    expect(ctx.linq.sendMessage.mock.calls.filter(([chatId]) => dmChats.includes(chatId)).length).toBeGreaterThanOrEqual(6);

    const later = () => new Date(Date.now() + 11 * 60_000);
    expect(await closeDuePolls({ ...ctx.conductorDeps, now: later })).toBe(0);
    expect(await recoverOpenGames(ctx.conductorDeps)).toBe(0);
    expect((await games.getById(game.id, ctx.db))?.state).toBe("INTERVIEWING");
  });

  it("C: a createPoll failure on the third JOIN leaves the game OPEN for recoverOpenGames", async () => {
    const ctx = setup({ failCreatePoll: true });
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const game = await games.create({ code: "RETRY", name: "MOCK retry", state: "OPEN", is_demo: true }, ctx.db);
    await expect(joinAll(ctx, "RETRY")).resolves.toBeUndefined();

    expect(ctx.linq.createPoll).toHaveBeenCalledTimes(1);
    expect((await games.getById(game.id, ctx.db))?.state).toBe("OPEN");
    expect(await polls.listByGame(game.id, ctx.db)).toHaveLength(0);
    expect(errors.mock.calls.some(([line]) => String(line).startsWith(`conductor.budgetPoll failed game=${game.id}`))).toBe(true);

    ctx.setFailPoll(false);
    expect(await recoverOpenGames(ctx.conductorDeps)).toBe(1);
    expect(await games.getById(game.id, ctx.db)).toMatchObject({ state: "POLLING", group_chat_id: "group-instant" });
    expect(await polls.listByGame(game.id, ctx.db)).toHaveLength(1);
    expect(ctx.linq.createPoll).toHaveBeenCalledTimes(2);
    expect(ctx.linq.createChat).toHaveBeenCalledTimes(1);
  });
});
