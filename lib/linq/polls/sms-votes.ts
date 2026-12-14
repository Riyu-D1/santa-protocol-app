import type { Poll, PollOption } from "../../types";

/**
 * SMS text voting fallback for the budget poll (iMessage polls are tap-only,
 * so SMS-only players otherwise cannot vote at all), plus the logical vote
 * model that keeps the two channels consistent.
 *
 * Model (additive per-option metadata, no migration):
 * - `remote_votes`: the physical iMessage tally, refreshed by exact Linq
 *   tallies or the delta fallback. Legacy rows have no metadata; their `votes`
 *   are treated as anonymous remote votes.
 * - `linq_voter_player_ids`: tracked PHYSICAL iMessage vote positions, moved
 *   by poll.vote.added/removed webhooks.
 * - `sms_voter_player_ids`: logical SMS vote positions.
 * - `excluded_player_ids`: players whose physical iMessage ballot must not
 *   count — because their later text vote overrode it, or because they left
 *   the game while the poll was still open.
 *
 * Latest channel wins per player, in event order: a text vote overrides the
 * player's earlier tap; a tap overrides their earlier text vote (the text
 * position is consumed and does not resurrect on untap).
 *
 * Effective votes per option:
 *   anonymous remote ballots (max(0, remote_votes - tracked physical linq voters))
 *   + tracked linq voters who are not excluded
 *   + SMS voters.
 *
 * Exact-tally reconciliation is limited by Linq being anonymous: ballots cast
 * before tracking (or whose webhooks were missed) can only ever appear in the
 * anonymous term, never attributed to a player.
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

export function linqVotersOf(option: PollOption): string[] {
  return (option as { linq_voter_player_ids?: string[] }).linq_voter_player_ids ?? [];
}

export function excludedVotersOf(option: PollOption): string[] {
  return (option as { excluded_player_ids?: string[] }).excluded_player_ids ?? [];
}

/** Physical iMessage tally. Legacy rows have no metadata at all, and their
 * `votes` carried only the iMessage tally, so the fallback is exact. */
export function remoteVotesOf(option: PollOption): number {
  return option.remote_votes ?? option.votes;
}

function recount(option: PollOption): number {
  const physicalTracked = linqVotersOf(option).length;
  const anonymous = Math.max(0, remoteVotesOf(option) - physicalTracked);
  const excluded = new Set(excludedVotersOf(option));
  const logicalLinq = linqVotersOf(option).filter((id) => !excluded.has(id)).length;
  return anonymous + logicalLinq + smsVotersOf(option).length;
}

function finalise(option: PollOption): PollOption {
  const votes = recount(option);
  const linqVoters = linqVotersOf(option);
  const smsVoters = smsVotersOf(option);
  const excluded = excludedVotersOf(option);
  if (linqVoters.length === 0 && smsVoters.length === 0 && excluded.length === 0) {
    // Nothing tracked: keep the legacy row shape exactly (votes only, no
    // metadata keys), so polls untouched by the new paths are unchanged.
    const {
      remote_votes: _remote,
      sms_voter_player_ids: _sms,
      ...rest
    } = option;
    void _remote;
    void _sms;
    const stripped = { ...rest } as Record<string, unknown>;
    delete stripped.linq_voter_player_ids;
    delete stripped.excluded_player_ids;
    return { ...(stripped as unknown as PollOption), votes };
  }
  return {
    ...option,
    votes,
    remote_votes: remoteVotesOf(option),
    linq_voter_player_ids: linqVoters,
    sms_voter_player_ids: smsVoters,
    excluded_player_ids: excluded
  } as PollOption;
}

function mapOptions(options: readonly PollOption[], mutate: (option: PollOption) => PollOption): PollOption[] {
  return options.map((option) => finalise(mutate(option)));
}

function withoutPlayer(ids: readonly string[], playerId: string): string[] {
  return ids.filter((id) => id !== playerId);
}

function withPlayer(ids: readonly string[], playerId: string): string[] {
  return ids.includes(playerId) ? [...ids] : [...ids, playerId];
}

/**
 * Records (or moves) one player's SMS vote. Latest channel wins: the player's
 * tracked iMessage ballots everywhere become excluded, their SMS position
 * moves to the chosen option. Idempotent for repeat delivery.
 */
export function applySmsVote(options: readonly PollOption[], optionId: string, playerId: string): PollOption[] | null {
  if (!options.some((option) => option.option_id === optionId)) return null;
  return mapOptions(options, (option) => ({
    ...option,
    sms_voter_player_ids:
      option.option_id === optionId
        ? withPlayer(withoutPlayer(smsVotersOf(option), playerId), playerId)
        : withoutPlayer(smsVotersOf(option), playerId),
    excluded_player_ids: withPlayer(excludedVotersOf(option), playerId)
  }));
}

/**
 * Applies one iMessage poll.vote webhook to the tracked physical positions.
 * An added tap is the player's latest channel: it clears their SMS position
 * and un-excludes their physical ballot. A removal just lifts the position.
 */
export function applyLinqVote(options: readonly PollOption[], optionId: string, playerId: string, op: "add" | "remove"): PollOption[] {
  return mapOptions(options, (option) => {
    if (op === "remove") {
      // A removal applies only to the option it names: vote moves emit an add
      // for the new option and a remove for the old one, and the remove can
      // arrive after the add (at-least-once delivery). Stripping every option
      // here would forget the replacement tap and double-count the player.
      if (option.option_id !== optionId) return option;
      return { ...option, linq_voter_player_ids: withoutPlayer(linqVotersOf(option), playerId) };
    }
    return {
      ...option,
      linq_voter_player_ids:
        option.option_id === optionId
          ? withPlayer(withoutPlayer(linqVotersOf(option), playerId), playerId)
          : withoutPlayer(linqVotersOf(option), playerId),
      sms_voter_player_ids: withoutPlayer(smsVotersOf(option), playerId),
      excluded_player_ids: withoutPlayer(excludedVotersOf(option), playerId)
    };
  });
}

/**
 * Withdraws one player's logical votes when they leave while the poll is open:
 * SMS positions are removed and any physical iMessage ballot becomes excluded.
 * Their physical ballot may still exist in Linq; it simply no longer counts.
 */
export function applyVoteWithdrawal(options: readonly PollOption[], playerId: string): PollOption[] {
  return mapOptions(options, (option) => ({
    ...option,
    sms_voter_player_ids: withoutPlayer(smsVotersOf(option), playerId),
    excluded_player_ids: withPlayer(excludedVotersOf(option), playerId)
  }));
}

/**
 * Tracks a LEFT player's physical tap without giving it logical weight: the
 * position is recorded in `linq_voter_player_ids` so exact-tally reconciliation
 * subtracts it from the anonymous count, but the player is kept in
 * `excluded_player_ids` so their effective vote is zero. SMS positions are
 * never touched — leaving already stripped them, and a tap must not revive
 * or remove them.
 */
export function applyLinqVoteForExcluded(options: readonly PollOption[], optionId: string, playerId: string, op: "add" | "remove"): PollOption[] {
  return mapOptions(options, (option) => {
    if (op === "add") {
      return {
        ...option,
        linq_voter_player_ids:
          option.option_id === optionId
            ? withPlayer(withoutPlayer(linqVotersOf(option), playerId), playerId)
            : withoutPlayer(linqVotersOf(option), playerId),
        excluded_player_ids: withPlayer(excludedVotersOf(option), playerId)
      };
    }
    if (option.option_id !== optionId) return option;
    return {
      ...option,
      linq_voter_player_ids: withoutPlayer(linqVotersOf(option), playerId),
      excluded_player_ids: withPlayer(excludedVotersOf(option), playerId)
    };
  });
}

/** Sets the physical iMessage tally from an exact Linq reconciliation. */
export function withExactRemoteVotes(options: readonly PollOption[], tally: ReadonlyMap<string, number>): PollOption[] {
  return mapOptions(options, (option) => {
    const exact = tally.get(option.option_id);
    if (exact === undefined) return option;
    return { ...option, remote_votes: exact };
  });
}

/** Delta fallback for the physical tally when no exact reconciliation exists. */
export function adjustRemoteVotes(options: readonly PollOption[], optionId: string, delta: number): PollOption[] {
  return mapOptions(options, (option) =>
    option.option_id === optionId ? { ...option, remote_votes: Math.max(0, remoteVotesOf(option) + delta) } : option
  );
}

export function pollIsOpen(poll: Pick<Poll, "result_option_id" | "closes_at">, now: Date): boolean {
  return !poll.result_option_id && new Date(poll.closes_at).getTime() > now.getTime();
}
