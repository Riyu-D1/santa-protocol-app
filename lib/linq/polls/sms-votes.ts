import type { Poll, PollOption } from "../../types";

/**
 * SMS text voting fallback for the budget poll (iMessage polls are tap-only,
 * so SMS-only players otherwise cannot vote at all).
 *
 * A group text counts as a vote only when the whole text is clearly exactly one
 * budget choice: the amount (`10`, `$10`, `ten`) or the ordinal (`option 1`).
 * Anything casual or ambiguous — extra words, questions, numbers matching no
 * option — must never become a vote, because the same chat carries conversation.
 */

const NUMBER_WORDS: Record<string, number> = {
  ten: 10,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50
};

function normaliseVoteText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s.!?,;:~*]+|[\s.!?,;:~*]+$/g, "");
}

function amountOfOptionText(text: string): number | null {
  const match = /(?:\$|£|€)?\s*(\d+(?:\.\d{2})?)/.exec(text);
  if (!match) return null;
  return Math.round(Number(match[1]) * 100);
}

export function parseBudgetVoteText(text: string, options: readonly Pick<PollOption, "option_id" | "text">[]): string | null {
  // A question is never a vote: "$30?" is someone asking about the budget, not
  // choosing it. Exclamations still count ("20!" is a choice said loudly).
  if (text.includes("?")) return null;
  const normalised = normaliseVoteText(text);
  if (!normalised || normalised.length > 20) return null;

  // Ordinal form: "option 1" / "option one" (1-based into the poll's ordering).
  const ordinalMatch = /^option\s+(\d+|one|two|three|four|five)$/.exec(normalised);
  if (ordinalMatch) {
    const word = ordinalMatch[1];
    const index = /^\d+$/.test(word)
      ? Number(word) - 1
      : ["one", "two", "three", "four", "five"].indexOf(word);
    return index >= 0 && index < options.length ? options[index].option_id : null;
  }

  // Amount form: exactly the number, optionally with one currency symbol.
  let amountMinor: number | null = null;
  const numericMatch = /^(?:\$|£|€)?\s*(\d{1,4})$/.exec(normalised);
  if (numericMatch) amountMinor = Number(numericMatch[1]) * 100;
  if (amountMinor === null && normalised in NUMBER_WORDS) amountMinor = NUMBER_WORDS[normalised] * 100;
  if (amountMinor === null) return null;

  const matches = options.filter((option) => amountOfOptionText(option.text) === amountMinor);
  // Zero or several matches is never a vote: the choice must be exactly one option.
  return matches.length === 1 ? matches[0].option_id : null;
}

export function smsVotersOf(option: PollOption): string[] {
  return option.sms_voter_player_ids ?? [];
}

/** Effective iMessage tally for an option, tolerating legacy rows without metadata. */
export function remoteVotesOf(option: PollOption): number {
  if (option.remote_votes !== undefined) return option.remote_votes;
  return Math.max(0, option.votes - smsVotersOf(option).length);
}

function finalise(option: PollOption, remoteVotes: number, smsVoters: string[]): PollOption {
  const votes = remoteVotes + smsVoters.length;
  if (smsVoters.length === 0) {
    // No SMS voters: keep the legacy row shape exactly (votes is the iMessage
    // tally, no metadata keys), so iMessage-only polls are byte-for-byte what
    // they were before text voting existed.
    const { remote_votes: _remote, sms_voter_player_ids: _sms, ...rest } = option;
    void _remote;
    void _sms;
    return { ...rest, votes };
  }
  return { ...option, votes, remote_votes: remoteVotes, sms_voter_player_ids: smsVoters };
}

function withRecountedVotes(option: PollOption): PollOption {
  return finalise(option, remoteVotesOf(option), smsVotersOf(option));
}

/**
 * Records (or moves) one player's SMS vote. One vote per player: the player id
 * is first removed from every option, then added to the chosen one, so repeats
 * are naturally idempotent and changes are allowed until the poll closes.
 */
export function applySmsVote(options: readonly PollOption[], optionId: string, playerId: string): PollOption[] | null {
  if (!options.some((option) => option.option_id === optionId)) return null;
  return options.map((option) => {
    const voters = smsVotersOf(option).filter((id) => id !== playerId);
    const next: PollOption = {
      ...option,
      remote_votes: remoteVotesOf(option),
      sms_voter_player_ids: option.option_id === optionId ? [...voters, playerId] : voters
    };
    return withRecountedVotes(next);
  });
}

/** Recomputes effective totals after the iMessage tally for an option changed. */
export function withRemoteVotes(option: PollOption, remoteVotes: number): PollOption {
  return withRecountedVotes({ ...option, remote_votes: remoteVotes });
}

export function pollIsOpen(poll: Pick<Poll, "result_option_id" | "closes_at">, now: Date): boolean {
  return !poll.result_option_id && new Date(poll.closes_at).getTime() > now.getTime();
}
