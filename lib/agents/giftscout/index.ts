import { assignments, games, giftIdeas, wishes, type DatabaseClient } from "../../db";
import type { GiftIdea, Wish } from "../../types";
import { enforceBudget, generateIdeas as defaultGenerateIdeas } from "./ideas";
import { composeGiftScoutMessage } from "./message";
import { giftScoutReply, type ReplyRequest, type ReplyResult } from "./reply";
import { applyW6Sandbox } from "./sandbox";
import { recordWorkshopEvent } from "../../workshop/record";
import type { IdeaGenerator, IdeaRequest } from "./types";

export { enforceGiftMessage, formatGiftIdeasMessage, formatPrice } from "./format";
export { composeGiftScoutMessage } from "./message";
export { clearReplyTelemetry, giftScoutReply, lastReplyTelemetry, NEBIUS_REPLY_TIMEOUT_MS } from "./reply";
export type { ScoutIdea } from "./types";

export class GiftScoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GiftScoutError";
  }
}

export interface SuggestOptions {
  client?: DatabaseClient;
  generateIdeas?: IdeaGenerator;
  reply?: (request: ReplyRequest) => Promise<ReplyResult | null>;
}

function mergeWishes(rows: Wish[], budgetMinor: number, currency: string): IdeaRequest {
  const likes: string[] = [];
  const dislikes: string[] = [];
  const notes: string[] = [];
  let visionSummary: string | null = null;
  const sizes: Record<string, unknown> = {};

  for (const row of rows) {
    for (const like of row.likes) if (!likes.includes(like)) likes.push(like);
    for (const dislike of row.dislikes) if (!dislikes.includes(dislike)) dislikes.push(dislike);
    if (row.notes) notes.push(row.notes);
    if (!visionSummary && row.vision_summary) visionSummary = row.vision_summary;
    Object.assign(sizes, row.sizes_json);
  }

  return {
    budgetMinor,
    currency: currency.toLowerCase(),
    likes,
    dislikes,
    notes: notes.length > 0 ? notes.join(" ") : null,
    sizes,
    visionSummary
  };
}

async function receiverForGiver(gameId: string, giverId: string, client?: DatabaseClient): Promise<string | null> {
  const rows = await assignments.listByGame(gameId, client);
  return rows.find((row) => row.giver_id === giverId)?.receiver_id ?? null;
}

export async function suggest(gameId: string, giverId: string, options: SuggestOptions = {}): Promise<GiftIdea[]> {
  const client = options.client;
  const game = await games.getById(gameId, client);
  if (!game) throw new GiftScoutError("Gift scout could not find that game.");

  const receiverId = await receiverForGiver(gameId, giverId, client);
  if (!receiverId) throw new GiftScoutError("Gift scout has no assignment for this giver yet.");

  const wishRows = (await wishes.listByPlayer(receiverId, client)).filter((row) => row.game_id === gameId);
  const request = mergeWishes(wishRows, game.budget_minor, game.currency);
  const generate = options.generateIdeas ?? defaultGenerateIdeas;
  const drafted = await generate(request);
  const capped = enforceBudget(drafted, request);
  const listed = await applyW6Sandbox(capped, game.budget_minor, game.currency);

  const withinBudget = listed.filter((idea) => idea.est_price_minor <= game.budget_minor).slice(0, 5);
  if (withinBudget.length < 3) {
    throw new GiftScoutError("Gift scout could not fill three ideas inside the budget.");
  }

  const saved = await giftIdeas.createMany(
    withinBudget.map((idea) => ({
      game_id: gameId,
      receiver_id: receiverId,
      giver_id: giverId,
      title: idea.title,
      why: idea.why,
      est_price_minor: idea.est_price_minor,
      currency: game.currency.toLowerCase(),
      url: idea.url,
      source: idea.source,
      is_mock: idea.is_mock
    })),
    client
  );
  await recordWorkshopEvent({
    gameId,
    agent: "giftscout",
    kind: "search",
    count: saved.length,
    client
  });
  await composeGiftScoutMessage(saved, options.reply ?? giftScoutReply).catch(() => {
    console.info("giftscout.reply provider=mock reason=reply_error");
  });
  return saved;
}
