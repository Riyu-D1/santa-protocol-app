import { enforceGiftMessage, formatGiftIdeasMessage, formatPrice } from "./format";
import { giftScoutReply, giftScoutSystemPrompt, type ReplyRequest, type ReplyResult } from "./reply";

export async function composeGiftScoutMessage(
  ideas: Array<{ title: string; est_price_minor: number; currency: string }>,
  reply: (request: ReplyRequest) => Promise<ReplyResult | null> = giftScoutReply
): Promise<string> {
  const fallback = formatGiftIdeasMessage(ideas);
  if (ideas.length === 0) return fallback;

  const facts = ideas
    .slice(0, 3)
    .map((idea, index) => `${index + 1}. ${idea.title}, ${formatPrice(idea.est_price_minor, idea.currency)}`)
    .join("\n");
  const result = await reply({
    system: giftScoutSystemPrompt(),
    messages: [
      {
        role: "user",
        content: `Write one iMessage bubble in a warm Father Christmas voice, using these ideas and these prices exactly. No links.\n${facts}`
      }
    ]
  });
  if (!result?.text) {
    console.info("giftscout.reply provider=mock reason=no_model");
    return fallback;
  }
  return enforceGiftMessage(result.text, ideas);
}
