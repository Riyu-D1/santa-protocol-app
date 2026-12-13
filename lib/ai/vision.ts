import type { AiClient } from "./client";

/** Ask the configured vision model for a short wishlist-safe image description. */
export async function describeImage(client: AiClient, imageDataUrl: string): Promise<string> {
  if (!client.config.visionModel) throw new Error("AI_VISION_MODEL is not configured");
  const output = await client.chat({
    model: client.config.visionModel,
    maxTokens: 60,
    costCapCents: 5,
    messages: [
      {
        role: "system",
        content: "Describe the gift or object in at most 20 plain words. No links, no people identification, no prices, no extra prose."
      },
      {
        role: "user",
        content: [
          { type: "text", text: "Wishlist item description, maximum 20 words:" },
          { type: "image_url", image_url: { url: imageDataUrl } }
        ]
      }
    ]
  });
  return output.replace(/\s+/g, " ").trim().split(" ").slice(0, 20).join(" ");
}
