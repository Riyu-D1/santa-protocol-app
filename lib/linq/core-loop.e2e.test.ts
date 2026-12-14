import { afterEach, describe, expect, it, vi } from "vitest";
import { closeDuePolls, handleEvent, type ConductorDependencies } from "../agents/conductor";
import type { AiReplyInput, ConductorAiTelemetry } from "../agents/conductor/ai-reply";
import { copy } from "../agents/conductor/copy";
import type { IdeaRequest, ScoutIdea } from "../agents/giftscout/types";
import {
  createInterviewer,
  factsFromWish,
  VISION_PROMPT,
  type InterviewerAi,
  type ReplyRequest as InterviewerReplyRequest
} from "../agents/interviewer";
import { isInterviewComplete } from "../agents/interviewer/extract";
import { reveal as runSantaReveal } from "../agents/santa";
import { isMockPayment, markDemoPaid, type PaymentView } from "../agents/treasurer";
import { TEST_MODE_PAYMENT_TEXT } from "../agents/treasurer/copy";
import { agentRuns, assignments, games, giftIdeas, payments, players, polls, wishes } from "../db";
import type { InternalEvent, OutboundIntent } from "../types";
import type { LinqClient, LinqMessageContent } from "./client";
import { deliverIntents } from "./deliver-intents";
import { createGameChat } from "./groups";
import { flushOutbox, send } from "./outbound";
import { createPoll } from "./polls";
import { processWebhookPayload } from "./processor";
import { MockMemoryDatabaseClient } from "./testing/memory-db";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function mockTelemetry(model: string, latencyMs: number) {
  return {
    provider: "nebius" as const,
    model,
    latencyMs,
    tokensPerSec: 64,
    promptTokens: 24,
    completionTokens: 12,
    at: new Date().toISOString()
  };
}

function messagePayload(input: {
  eventId: string;
  messageId: string;
  chatId: string;
  group?: boolean;
  handle: string;
  text: string;
  media?: Array<{ url: string; mime_type: string }>;
}) {
  return {
    event_type: "message.received",
    event_id: input.eventId,
    data: {
      id: input.messageId,
      chat: { id: input.chatId, is_group: input.group === true },
      sender_handle: { handle: input.handle },
      parts: [
        { type: "text", value: input.text },
        ...(input.media ?? []).map((media) => ({ type: "media", url: media.url, mime_type: media.mime_type }))
      ]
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

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) throw new Error(`Missing ${label}`);
  return value;
}

function textFromIntent(intent: OutboundIntent): string {
  return intent.parts
    .filter((part) => part.type === "text" && typeof part.value === "string")
    .map((part) => part.value)
    .join("\n");
}

describe("[MOCK] temporary end-to-end W1 loop", () => {
  it("runs the full game offline with mocked AI, poll votes, gift ideas, demo payments and reveal", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://example.com");
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("NEBIUS_API_KEY", "");
    vi.stubEnv("NEBIUS_MODEL_ID", "");
    vi.stubEnv("NEBIUS_TEXT_MODEL", "");
    vi.stubEnv("NEBIUS_VISION_MODEL", "");
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("OPENAI_MODEL", "");
    vi.stubEnv("OPENAI_TRANSCRIBE_MODEL", "");
    vi.stubEnv("LINQ_REHEARSAL", "false");
    vi.stubEnv("LUXOR_API_KEY", "");
    vi.stubEnv("LUXOR_MODE", "mock");
    const networkFetch = vi.fn(async () => {
      throw new Error("MOCK network is disabled in the core loop e2e");
    });
    vi.stubGlobal("fetch", networkFetch);

    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "E2E", name: "MOCK e2e", state: "OPEN", is_demo: true, budget_minor: 3000 }, db);
    const sent: Array<{ chatId: string; message: LinqMessageContent }> = [];
    const createChatInputs: Array<Parameters<LinqClient["createChat"]>[0]> = [];
    const updateChatInputs: Array<{ chatId: string; input: { display_name?: string } }> = [];
    const createPollCalls: Array<{ chatId: string; options: string[]; idempotencyKey: string }> = [];
    const getPollMessageIds: string[] = [];
    const remotePollTally = new Map([
      ["opt-10", 0],
      ["opt-20", 0],
      ["opt-30", 0]
    ]);
    let messageCounter = 0;
    const linq = {
      createChat: vi.fn(async (input: Parameters<LinqClient["createChat"]>[0]) => {
        createChatInputs.push(input);
        return { chatId: "group-e2e", messageId: "group-opening-message" };
      }),
      updateChat: vi.fn(async (chatId: string, input: { display_name?: string }) => {
        updateChatInputs.push({ chatId, input });
      }),
      sendMessage: vi.fn(async (chatId: string, message: LinqMessageContent) => {
        sent.push({ chatId, message });
        messageCounter += 1;
        return { messageId: `linq-out-${messageCounter}` };
      }),
      createPoll: vi.fn(async (chatId: string, options: string[], idempotencyKey: string) => {
        createPollCalls.push({ chatId, options, idempotencyKey });
        return { messageId: "poll-e2e", optionIds: ["opt-10", "opt-20", "opt-30"] };
      }),
      getPoll: vi.fn(async (messageId: string) => {
        getPollMessageIds.push(messageId);
        return [...remotePollTally.entries()].map(([option_id, votes]) => ({ option_id, votes }));
      })
    } satisfies Pick<LinqClient, "createChat" | "updateChat" | "sendMessage" | "createPoll" | "getPoll">;

    const attemptedIntents: OutboundIntent[] = [];
    const outboundSend = async (intent: OutboundIntent) => {
      attemptedIntents.push(intent);
      return send(intent, { db, linq, flush: true });
    };

    const describeImageMock = vi.fn(async () => ({ summary: "MOCK navy wool jumper", tags: ["mock", "navy", "wool"] }));
    const transcribeMock = vi.fn(async () => "MOCK transcript");
    const interviewerAi: InterviewerAi = { describeImage: describeImageMock, transcribe: transcribeMock };
    const interviewerReply = vi.fn(async (input: InterviewerReplyRequest) => {
      const prompt = input.messages.at(-1)?.content ?? "";
      const draft = /Draft:\s*([\s\S]*)$/.exec(prompt)?.[1]?.trim() || "Tell me what you'd love to unwrap. 🎁";
      return { text: draft, telemetry: mockTelemetry("mock-interviewer-nebius", 12) };
    });
    const interviewer = createInterviewer({
      client: db,
      ai: interviewerAi,
      reply: interviewerReply,
      deliver: (intents) => deliverIntents(intents, { db, outboundSend })
    });

    const giftIdeaRequests: IdeaRequest[] = [];
    const generateIdeasMock = vi.fn(async (request: IdeaRequest): Promise<ScoutIdea[]> => {
      giftIdeaRequests.push(request);
      const interest = request.likes.find((like) => like !== "wool jumpers") ?? "small treat";
      return [
        {
          title: "MOCK wool jumper",
          why: "MOCK: it matches the wool jumper wish.",
          est_price_minor: 1799,
          currency: request.currency,
          url: null,
          source: "llm",
          is_mock: true
        },
        {
          title: `MOCK ${interest}`,
          why: `MOCK: it uses their ${interest} wish.`,
          est_price_minor: 899,
          currency: request.currency,
          url: null,
          source: "llm",
          is_mock: true
        },
        {
          title: "MOCK navy scarf",
          why: "MOCK: it fits the navy colour note.",
          est_price_minor: 1899,
          currency: request.currency,
          url: null,
          source: "llm",
          is_mock: true
        }
      ];
    });
    const giftScoutReplyMock = vi.fn(
      async (input: {
        system: string;
        messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
        maxTokens?: number;
      }) => ({
        text: input.messages.at(-1)?.content.split("\n").slice(1).join("\n") || "1. MOCK idea, $17.99",
        telemetry: mockTelemetry("mock-giftscout-nebius", 9)
      })
    );

    const conductorReplyInputs: AiReplyInput[] = [];
    const conductorReply = vi.fn(async (input: AiReplyInput) => {
      conductorReplyInputs.push(input);
      return {
        text: "The poll closes at the deadline. Text STOP to leave.",
        telemetry: mockTelemetry("mock-conductor-nebius", 31)
      };
    });
    const conductorTelemetry: ConductorAiTelemetry[] = [];
    let playerStatesAtReveal: string[] = [];
    const conductorDeps: ConductorDependencies = {
      db,
      outboundSend,
      reply: conductorReply,
      createGameChat: (gameId, playerIds, openingText) =>
        createGameChat(gameId, playerIds, openingText, { db, linq, fromNumber: "+15550000000" }),
      createPoll: (chatId, question, options, deps) => createPoll(chatId, question, options, { linq, skipQuestion: deps?.skipQuestion }),
      startInterview: interviewer.startInterview,
      scoutGenerateIdeas: generateIdeasMock,
      scoutReply: giftScoutReplyMock,
      onTelemetry: (telemetry) => conductorTelemetry.push(telemetry),
      reveal: async (gameId, revealDeps) => {
        playerStatesAtReveal = (await players.listByGame(gameId, db)).map((player) => player.state);
        await runSantaReveal(gameId, revealDeps ?? { db, send: outboundSend });
      }
    };
    const conductorEvents: InternalEvent[] = [];
    const conductor = async (event: InternalEvent) => {
      conductorEvents.push(event);
      await handleEvent(event, conductorDeps);
    };
    const processorDeps = {
      db,
      conductor,
      interviewer: interviewer.handleDm,
      outboundSend,
      reply: conductorReply,
      track: vi.fn(),
      demoMode: true,
      linq
    };

    const hostHandle = "+15550000001";
    const friendHandles = ["+15550000002", "+15550000003"];
    const handles = [hostHandle, ...friendHandles];
    const chatIds = ["dm-host", "dm-friend-1", "dm-friend-2"];
    const joinPayloads = handles.map((handle, index) =>
      messagePayload({
        eventId: `join-${index}`,
        messageId: `join-message-${index}`,
        chatId: chatIds[index],
        handle,
        text: "JOIN E2E"
      })
    );

    await processWebhookPayload(joinPayloads[0], processorDeps);
    const hostPlayer = must(await players.getByGameAndHandle(game.id, hostHandle, db), "host player");
    let currentGame = must(await games.getById(game.id, db), "game after host join");
    expect(currentGame.organiser_player_id).toBe(hostPlayer.id);
    expect(hostPlayer).toMatchObject({ state: "CONSENTED", dm_chat_id: "dm-host", joined_via: "sms_link" });
    expect(hostPlayer.consented_at).toEqual(expect.any(String));

    for (const payload of joinPayloads.slice(1)) await processWebhookPayload(payload, processorDeps);
    const joinedPlayers = await Promise.all(handles.map(async (handle) => must(await players.getByGameAndHandle(game.id, handle, db), `player ${handle}`)));
    currentGame = must(await games.getById(game.id, db), "game after all joins");
    expect(currentGame).toMatchObject({ state: "POLLING", group_chat_id: "group-e2e", organiser_player_id: hostPlayer.id });
    expect(joinedPlayers).toHaveLength(3);
    expect(joinedPlayers.map((player) => player.state)).toEqual(["CONSENTED", "CONSENTED", "CONSENTED"]);
    expect(joinedPlayers.map((player) => player.dm_chat_id)).toEqual(chatIds);
    expect(joinedPlayers.map((player) => player.display_name)).toEqual(["Elf0001", "Elf0002", "Elf0003"]);
    expect(new Set(joinedPlayers.map((player) => player.id)).size).toBe(3);
    expect(conductorEvents.filter((event) => event.type === "player.joined")).toHaveLength(3);
    const joinIntents = attemptedIntents.filter((intent) => intent.idempotencyKey.includes(":conductor:join:"));
    expect(joinIntents).toHaveLength(3);
    expect(joinIntents.map((intent) => intent.chatId).sort()).toEqual([...chatIds].sort());
    expect(createChatInputs).toHaveLength(1);
    expect(createChatInputs[0].to).toEqual(expect.arrayContaining(handles));
    expect(JSON.stringify(createChatInputs[0].message)).not.toContain("http");
    expect(updateChatInputs).toEqual([{ chatId: "group-e2e", input: { display_name: "Santa Protocol E2E" } }]);
    expect(createPollCalls).toEqual([{ chatId: "group-e2e", options: ["$10", "$20", "$30"], idempotencyKey: expect.any(String) }]);
    expect(db.rows("polls")).toHaveLength(1);

    await processWebhookPayload(
      messagePayload({
        eventId: "group-question-1",
        messageId: "group-question-message-1",
        chatId: "group-e2e",
        group: true,
        handle: friendHandles[0],
        text: "When does the poll close?"
      }),
      processorDeps
    );
    expect(conductorReplyInputs).toHaveLength(1);
    expect(conductorReplyInputs[0].messages).toEqual([{ role: "user", content: "When does the poll close?" }]);
    expect(conductorTelemetry).toHaveLength(1);
    expect(conductorTelemetry[0]).toMatchObject({ provider: "nebius", model: "mock-conductor-nebius", latencyMs: 31 });
    const answerIntent = must(
      attemptedIntents.find((intent) => intent.idempotencyKey.includes(":conductor:group-answer:")),
      "conductor group answer intent"
    );
    expect(answerIntent.chatId).toBe("group-e2e");
    expect(textFromIntent(answerIntent)).toBe("The poll closes at the deadline. Text STOP to leave.");
    expect(db.rows("outbox").some((row) => String(row.idempotency_key).includes(":conductor:group-answer:"))).toBe(true);

    for (const [index, player] of joinedPlayers.entries()) {
      remotePollTally.set("opt-20", must(remotePollTally.get("opt-20"), "opt-20 tally") + 1);
      await processWebhookPayload(
        pollVotePayload({
          eventId: `vote-${index}`,
          pollMessageId: "poll-e2e",
          optionId: "opt-20",
          handle: player.handle,
          chatId: "group-e2e"
        }),
        processorDeps
      );
    }
    const pollAfterVotes = must((await polls.listByGame(game.id, db))[0], "budget poll after votes");
    expect(getPollMessageIds).toEqual(["poll-e2e", "poll-e2e", "poll-e2e"]);
    expect(pollAfterVotes.options_json).toEqual([
      { option_id: "opt-10", text: "$10", votes: 0 },
      expect.objectContaining({ option_id: "opt-20", text: "$20", votes: 3, remote_votes: 3 }),
      { option_id: "opt-30", text: "$30", votes: 0 }
    ]);
    // Every tap is tracked as a physical iMessage position for channel hygiene.
    expect(pollAfterVotes.options_json[1].linq_voter_player_ids).toHaveLength(3);
    const voteEvents = conductorEvents.filter((event) => event.type === "poll.vote");
    expect(voteEvents).toHaveLength(3);
    expect(voteEvents.every((event) => event.option_id === "opt-20" && event.op === "add")).toBe(true);

    // The last vote closes the poll in the same request; the cron backstop then has nothing to do.
    currentGame = must(await games.getById(game.id, db), "game after the last vote");
    expect(currentGame.state).toBe("INTERVIEWING");
    const closed = await closeDuePolls({ ...conductorDeps, now: () => new Date(Date.now() + 11 * 60_000) });
    expect(closed).toBe(0);
    currentGame = must(await games.getById(game.id, db), "game after poll close");
    const closedPoll = must((await polls.listByGame(game.id, db))[0], "closed budget poll");
    expect(closedPoll.result_option_id).toBe("opt-20");
    expect(currentGame).toMatchObject({ state: "INTERVIEWING", budget_minor: 2000 });

    const assignmentRows = await assignments.listByGame(game.id, db);
    const playerIds = joinedPlayers.map((player) => player.id).sort();
    expect(assignmentRows).toHaveLength(3);
    expect(assignmentRows.map((assignment) => assignment.giver_id).sort()).toEqual(playerIds);
    expect(assignmentRows.map((assignment) => assignment.receiver_id).sort()).toEqual(playerIds);
    expect(assignmentRows.every((assignment) => assignment.giver_id !== assignment.receiver_id)).toBe(true);
    expect(new Set(assignmentRows.map((assignment) => assignment.seed)).size).toBe(1);

    const distinctiveLikes = ["dark chocolate", "sci-fi novels", "coffee beans"];
    const answersByPlayer = distinctiveLikes.map((like) => [
      `I love wool jumpers and ${like}`,
      "I hate scented candles",
      "medium, colour navy",
      "No gift cards"
    ]);
    for (const [playerIndex, player] of joinedPlayers.entries()) {
      for (const [answerIndex, answer] of answersByPlayer[playerIndex].entries()) {
        await processWebhookPayload(
          messagePayload({
            eventId: `dm-answer-${playerIndex}-${answerIndex}`,
            messageId: `dm-answer-message-${playerIndex}-${answerIndex}`,
            chatId: player.dm_chat_id ?? chatIds[playerIndex],
            handle: player.handle,
            text: answer,
            media:
              playerIndex === 0 && answerIndex === 0
                ? [{ url: "https://example.com/mock-wish.jpg", mime_type: "image/jpeg" }]
                : undefined
          }),
          processorDeps
        );
      }
    }

    currentGame = must(await games.getById(game.id, db), "game after interviews");
    // Demo payments are marked received at once, so the game carries straight on to the reveal.
    expect(currentGame.state).toBe("REVEALED");
    const wishRows = await wishes.listByGame(game.id, db);
    expect(wishRows).toHaveLength(3);
    for (const [playerIndex, player] of joinedPlayers.entries()) {
      const wish = must(wishRows.find((row) => row.player_id === player.id), `wish for ${player.id}`);
      expect(isInterviewComplete(factsFromWish(wish))).toBe(true);
      expect(wish.likes).toEqual(expect.arrayContaining(["wool jumpers", distinctiveLikes[playerIndex]]));
      expect(wish.dislikes).toContain("scented candles");
      expect(wish.sizes_json.answered).toEqual(expect.arrayContaining(["likes", "dislikes", "sizes", "nogos"]));
      expect(wish.sizes_json.sizes).toContain("medium");
      expect(wish.sizes_json.colours).toContain("navy");
      expect(wish.notes).toContain("gift cards");
    }
    const hostWish = must(wishRows.find((row) => row.player_id === hostPlayer.id), "host wish");
    expect(hostWish.source).toBe("photo");
    expect(hostWish.vision_summary).toContain("MOCK navy wool jumper");
    expect(describeImageMock).toHaveBeenCalledWith("https://example.com/mock-wish.jpg", VISION_PROMPT);
    expect(describeImageMock).toHaveBeenCalledTimes(1);
    expect(transcribeMock).not.toHaveBeenCalled();
    expect((await players.listByGame(game.id, db)).map((player) => player.state)).toEqual(["REVEALED", "REVEALED", "REVEALED"]);
    expect(interviewerReply).toHaveBeenCalledTimes(18);
    const interviewerRuns = (await agentRuns.listByGame(game.id, db)).filter((row) => row.agent === "interviewer");
    expect(interviewerRuns).toHaveLength(15);
    expect(interviewerRuns.every((row) => row.model === "mock-interviewer-nebius" && row.error === null)).toBe(true);
    expect(interviewerRuns.every((row) => row.output_summary?.includes("provider=nebius"))).toBe(true);

    expect(generateIdeasMock).toHaveBeenCalledTimes(3);
    expect(giftScoutReplyMock).toHaveBeenCalledTimes(3);
    expect(giftIdeaRequests.every((request) => request.budgetMinor === 2000 && request.currency === "usd")).toBe(true);
    expect(giftIdeaRequests.every((request) => request.likes.includes("wool jumpers"))).toBe(true);
    const giftRows = await giftIdeas.listByGame(game.id, db);
    expect(giftRows).toHaveLength(9);
    expect(giftRows.every((row) => row.is_mock && row.title.startsWith("MOCK"))).toBe(true);
    expect(giftRows.every((row) => row.est_price_minor <= 2000 && row.currency === "usd")).toBe(true);
    expect(distinctiveLikes.every((like) => giftRows.some((row) => row.title === `MOCK ${like}`))).toBe(true);
    expect(
      giftRows.every((row) =>
        assignmentRows.some((assignment) => assignment.giver_id === row.giver_id && assignment.receiver_id === row.receiver_id)
      )
    ).toBe(true);
    const scoutIntents = attemptedIntents.filter((intent) => intent.agent === "giftscout");
    expect(scoutIntents).toHaveLength(3);
    for (const player of joinedPlayers) {
      const intent = scoutIntents.find((row) => row.idempotencyKey === `game:${game.id}:giftscout:ideas:${player.id}`);
      expect(intent).toBeDefined();
      expect(intent?.chatId).toBe(player.dm_chat_id);
      expect(textFromIntent(must(intent, "giftscout intent"))).toContain("MOCK");
    }

    const potRows = await payments.listByGame(game.id, db);
    expect(potRows).toHaveLength(3);
    expect(potRows.every((payment) => payment.purpose === "pot" && payment.status === "succeeded" && typeof payment.paid_at === "string")).toBe(true);
    expect(potRows.every((payment) => isMockPayment(payment) && (payment.linq_payment_request_id ?? "").startsWith("MOCK:"))).toBe(true);
    expect(
      potRows.every(
        (payment) => payment.checkout_url === null && typeof payment.card_message_id === "string" && payment.card_message_id.length > 0
      )
    ).toBe(true);
    expect(potRows.reduce((sum, payment) => sum + payment.amount_minor, 0)).toBe(2000);
    expect(potRows.every((payment) => payment.amount_minor > 0 && payment.currency === "usd")).toBe(true);

    const treasurerIntents = attemptedIntents.filter((intent) => intent.agent === "treasurer");
    expect(treasurerIntents).toHaveLength(3);
    for (const player of joinedPlayers) {
      const intent = treasurerIntents.filter((row) => row.chatId === player.dm_chat_id);
      expect(intent.map(textFromIntent)).toEqual([TEST_MODE_PAYMENT_TEXT]);
    }
    expect(treasurerIntents.some((intent) => intent.experience || intent.parts.some((part) => part.type === "link"))).toBe(false);

    // Demo pot rows are already paid, so a late mark-paid or success event changes nothing.
    const readyNotifications: Array<{ type: string; game_id: string }> = [];
    const paymentViews: PaymentView[] = [];
    for (const payment of potRows) {
      paymentViews.push(
        await markDemoPaid(payment.id, {
          client: db,
          demoMode: true,
          notifyConductor: async (event) => {
            readyNotifications.push(event);
          }
        })
      );
      await handleEvent(
        { type: "payment.succeeded", game_id: game.id, player_id: payment.player_id, payment_id: payment.id },
        conductorDeps
      );
    }
    expect(paymentViews).toHaveLength(3);
    expect(paymentViews.every((view) => view.label === "MOCK" && view.demo_mode && !view.money_moved)).toBe(true);
    expect(readyNotifications).toEqual([]);
    expect((await payments.listByGame(game.id, db)).every((payment) => payment.status === "succeeded" && typeof payment.paid_at === "string")).toBe(true);
    expect(playerStatesAtReveal).toHaveLength(3);
    expect(playerStatesAtReveal.every((state) => state === "PAID")).toBe(true);

    for (const offset of [120_000, 240_000]) {
      await flushOutbox({ db, linq, now: () => new Date(Date.now() + offset), limit: 30 });
      if (!db.rows("outbox").some((row) => row.status === "queued")) break;
    }

    currentGame = must(await games.getById(game.id, db), "game after reveal");
    expect(currentGame.state).toBe("REVEALED");
    expect((await players.listByGame(game.id, db)).map((player) => player.state)).toEqual(["REVEALED", "REVEALED", "REVEALED"]);
    const keys = attemptedIntents.map((intent) => intent.idempotencyKey);
    const teaseIndex = keys.indexOf(`game:${game.id}:santa:tease`);
    const confettiIndex = keys.indexOf(`game:${game.id}:santa:group-confetti`);
    const revealDmIndexes: number[] = [];
    const playersById = new Map(joinedPlayers.map((player) => [player.id, player]));
    for (const assignment of assignmentRows) {
      const giver = must(playersById.get(assignment.giver_id), "reveal giver");
      const receiver = must(playersById.get(assignment.receiver_id), "reveal receiver");
      const revealIndex = keys.indexOf(`game:${game.id}:santa:reveal-dm:${giver.id}`);
      revealDmIndexes.push(revealIndex);
      const revealIntent = attemptedIntents[revealIndex];
      expect(revealIndex).toBeGreaterThan(teaseIndex);
      expect(revealIntent.chatId).toBe(giver.dm_chat_id);
      expect(textFromIntent(revealIntent)).toBe(copy.santaRevealDm(receiver.display_name));
    }
    expect(teaseIndex).toBeGreaterThanOrEqual(0);
    expect(revealDmIndexes.every((index) => index >= 0)).toBe(true);
    expect(confettiIndex).toBeGreaterThan(Math.max(...revealDmIndexes));
    const shareIndexes = joinedPlayers.map((player) => keys.indexOf(`game:${game.id}:santa:share:${player.id}`));
    expect(shareIndexes.every((index) => index > confettiIndex)).toBe(true);
    const confettiIntent = attemptedIntents[confettiIndex];
    expect(confettiIntent.effect).toEqual({ name: "confetti", type: "screen" });
    const shareUrl = `https://example.com/?ref=${encodeURIComponent(game.ref_code)}`;
    for (const player of joinedPlayers) {
      const shareIntent = attemptedIntents[keys.indexOf(`game:${game.id}:santa:share:${player.id}`)];
      expect(shareIntent.chatId).toBe(player.dm_chat_id);
      expect(textFromIntent(shareIntent)).toContain(shareUrl);
    }
    expect(sent.some((row) => row.chatId === "group-e2e" && row.message.effect?.name === "confetti")).toBe(true);

    const outboxRows = db.rows("outbox");
    expect(outboxRows.length).toBe(attemptedIntents.length);
    expect(new Set(outboxRows.map((row) => row.idempotency_key)).size).toBe(outboxRows.length);
    expect(outboxRows.every((row) => row.status === "sent")).toBe(true);
    expect(linq.sendMessage).toHaveBeenCalledTimes(outboxRows.length);
    expect(sent).toHaveLength(outboxRows.length);

    const guardianRows = db.rows("guardian_events");
    expect(guardianRows.some((row) => row.intended_chat_id === "pending-group")).toBe(true);
    expect(guardianRows).toHaveLength(attemptedIntents.length + 1);
    expect(guardianRows.every((row) => row.verdict === "allowed")).toBe(true);
    expect(guardianRows.every((row) => String(row.intended_text_hash).length > 0)).toBe(true);

    const playerCountBeforeDuplicate = (await players.listByGame(game.id, db)).length;
    const outboxCountBeforeDuplicate = outboxRows.length;
    const sendCountBeforeDuplicate = sent.length;
    const joinIntentCountBeforeDuplicate = attemptedIntents.filter((intent) => intent.idempotencyKey.includes(":conductor:join:")).length;
    const joinedEventCountBeforeDuplicate = conductorEvents.filter((event) => event.type === "player.joined").length;
    await processWebhookPayload(joinPayloads[0], processorDeps);
    expect((await players.listByGame(game.id, db)).length).toBe(playerCountBeforeDuplicate);
    expect(db.rows("outbox")).toHaveLength(outboxCountBeforeDuplicate);
    expect(sent).toHaveLength(sendCountBeforeDuplicate);
    expect(attemptedIntents.filter((intent) => intent.idempotencyKey.includes(":conductor:join:"))).toHaveLength(joinIntentCountBeforeDuplicate);
    expect(conductorEvents.filter((event) => event.type === "player.joined")).toHaveLength(joinedEventCountBeforeDuplicate);
    expect(must(await players.getByGameAndHandle(game.id, hostHandle, db), "host after duplicate join").state).toBe("REVEALED");
    expect(networkFetch).not.toHaveBeenCalled();
  });
});
