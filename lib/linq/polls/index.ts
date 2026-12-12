import { NotImplementedError, type CreatePollResult } from "../../types";

export async function createPoll(chatId: string, question: string, options: string[]): Promise<CreatePollResult> {
  void chatId;
  void question;
  void options;
  throw new NotImplementedError("lib/linq/polls", "createPoll");
}
