import { NotImplementedError } from "../types";

export interface ImageDescription {
  summary: string;
  tags: string[];
}

export async function describeImage(imageUrlOrBase64: string, prompt: string): Promise<ImageDescription> {
  void imageUrlOrBase64;
  void prompt;
  throw new NotImplementedError("lib/ai", "describeImage");
}

export async function transcribe(audioUrl: string): Promise<string> {
  void audioUrl;
  throw new NotImplementedError("lib/ai", "transcribe");
}
