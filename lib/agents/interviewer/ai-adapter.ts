import { describeImage, transcribe, type ImageDescription } from "../../ai";

/**
 * LABEL: adapter over the stubbed `lib/ai` signatures.
 * `lib/ai` has no `structured()` helper yet, so wish extraction stays in `extract.ts`.
 * Vision and audio still go through `describeImage` and `transcribe`.
 */
export interface InterviewerAi {
  describeImage(imageUrlOrBase64: string, prompt: string): Promise<ImageDescription>;
  transcribe(audioUrl: string): Promise<string>;
}

export const VISION_PROMPT = [
  "Describe this image for a Secret Santa wish list.",
  "Summarise objects, colours, sizes and styles the sender might want.",
  "Do not name other people.",
  "Do not guess who is buying the gift."
].join(" ");

export const defaultAi: InterviewerAi = {
  describeImage: (imageUrlOrBase64, prompt) => describeImage(imageUrlOrBase64, prompt),
  transcribe: (audioUrl) => transcribe(audioUrl)
};
