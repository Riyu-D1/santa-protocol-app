import { NotImplementedError, type EventMedia, type WishProfile } from "../../types";

export async function startInterview(gameId: string, playerId: string): Promise<void> {
  void gameId;
  void playerId;
  throw new NotImplementedError("lib/agents/interviewer", "startInterview");
}

export async function handleDm(gameId: string, playerId: string, text: string, media: EventMedia[]): Promise<WishProfile> {
  void gameId;
  void playerId;
  void text;
  void media;
  throw new NotImplementedError("lib/agents/interviewer", "handleDm");
}
