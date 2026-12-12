import type { GuardianAssignment, GuardianPlayer, GuardianWish } from './types';
import {
  escapeRegExp,
  isLetter,
  isLetterOrNumber,
  normaliseTerm,
  normaliseText,
  originalSpan,
  type NormalizedText,
  type TextRange,
} from './normalise';

export type MentionKind = 'name' | 'nickname' | 'handle' | 'fuzzy';

export interface PersonMention extends TextRange {
  readonly personId: string;
  readonly kind: MentionKind;
  readonly term: string;
  readonly exact: boolean;
  readonly originalStart: number;
  readonly originalEnd: number;
}

export interface WishMention extends TextRange {
  readonly playerId: string;
  readonly detail: string;
  readonly originalStart: number;
  readonly originalEnd: number;
}

export interface ContextPlayerRecords {
  readonly names?: Readonly<Record<string, string>>;
  readonly nicknames?: Readonly<Record<string, readonly string[]>>;
  readonly handles?: Readonly<Record<string, string>>;
}

export function playersFromContext(context: ContextPlayerRecords): GuardianPlayer[] {
  if (!context.names || typeof context.names !== 'object' || Array.isArray(context.names)) {
    return [];
  }
  return Object.entries(context.names).map(([playerId, displayName]) => ({
    playerId,
    displayName,
    nicknames: context.nicknames?.[playerId],
    handle: context.handles?.[playerId],
  }));
}

interface PersonTerm {
  readonly personId: string;
  readonly term: string;
  readonly kind: 'name' | 'nickname';
}

function termPattern(normalisedTerm: string): RegExp {
  const body = normalisedTerm
    .split(/\s+/)
    .filter(Boolean)
    .map(escapeRegExp)
    .join('\\s+');
  return new RegExp(body, 'gu');
}

function boundedMatch(text: string, start: number, end: number): boolean {
  return !isLetterOrNumber(text[start - 1]) && !isLetterOrNumber(text[end]);
}

function withOriginalSpan(
  normalised: NormalizedText,
  start: number,
  end: number,
): { originalStart: number; originalEnd: number } | null {
  const span = originalSpan(normalised, start, end);
  if (!span) {
    return null;
  }
  return { originalStart: span.start, originalEnd: span.end };
}

export function personTerms(players: readonly GuardianPlayer[]): PersonTerm[] {
  const terms: PersonTerm[] = [];
  const seen = new Set<string>();

  const addTerm = (personId: string, rawTerm: string | undefined, kind: 'name' | 'nickname') => {
    if (!rawTerm) {
      return;
    }
    const term = normaliseTerm(rawTerm);
    if (term.length < 2) {
      return;
    }
    const key = `${personId}\u0000${term}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    terms.push({ personId, term, kind });
  };

  for (const player of players) {
    addTerm(player.playerId, player.displayName, 'name');
    for (const part of normaliseTerm(player.displayName).split(/\s+/)) {
      addTerm(player.playerId, part, 'name');
    }
    for (const nickname of player.nicknames ?? []) {
      addTerm(player.playerId, nickname, 'nickname');
    }
  }

  return terms.sort((first, second) => second.term.length - first.term.length);
}

function scanExactTerms(
  normalised: NormalizedText,
  terms: readonly PersonTerm[],
): PersonMention[] {
  const mentions: PersonMention[] = [];
  for (const term of terms) {
    const regex = termPattern(term.term);
    for (const match of normalised.text.matchAll(regex)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (!boundedMatch(normalised.text, start, end)) {
        continue;
      }
      const span = withOriginalSpan(normalised, start, end);
      if (!span) {
        continue;
      }
      mentions.push({
        personId: term.personId,
        kind: term.kind,
        term: term.term,
        exact: true,
        start,
        end,
        ...span,
      });
    }
  }
  return mentions;
}

function digitStream(normalised: string): { digits: string; positions: number[] } {
  let digits = '';
  const positions: number[] = [];
  for (let index = 0; index < normalised.length; index += 1) {
    const character = normalised[index];
    if (character >= '0' && character <= '9') {
      digits += character;
      positions.push(index);
    }
  }
  return { digits, positions };
}

function scanHandles(
  normalised: NormalizedText,
  players: readonly GuardianPlayer[],
): PersonMention[] {
  const stream = digitStream(normalised.text);
  const mentions: PersonMention[] = [];

  for (const player of players) {
    const handleDigits = (player.handle ?? '').replace(/\D/g, '');
    if (handleDigits.length < 6 || stream.digits.length < handleDigits.length) {
      continue;
    }
    for (let digitIndex = 0; digitIndex <= stream.digits.length - handleDigits.length; digitIndex += 1) {
      if (!stream.digits.startsWith(handleDigits, digitIndex)) {
        continue;
      }
      const firstPosition = stream.positions[digitIndex];
      const lastPosition = stream.positions[digitIndex + handleDigits.length - 1];
      if (firstPosition === undefined || lastPosition === undefined) {
        continue;
      }
      const start = firstPosition;
      const end = lastPosition + 1;
      const span = withOriginalSpan(normalised, start, end);
      if (!span) {
        continue;
      }
      const originalStart =
        span.originalStart > 0 && normalised.original[span.originalStart - 1] === '+'
          ? span.originalStart - 1
          : span.originalStart;
      mentions.push({
        personId: player.playerId,
        kind: 'handle',
        term: handleDigits,
        exact: true,
        start,
        end,
        originalStart,
        originalEnd: span.originalEnd,
      });
    }
  }
  return mentions;
}

function sameLengthNearMisspelling(candidate: string, term: string): boolean {
  const candidateLetters = [...candidate];
  const termLetters = [...term];
  if (candidateLetters.length !== termLetters.length || termLetters.length < 4) {
    return false;
  }
  if (candidateLetters[0] !== termLetters[0]) {
    return false;
  }

  const differences: number[] = [];
  for (let index = 0; index < termLetters.length; index += 1) {
    if (candidateLetters[index] !== termLetters[index]) {
      differences.push(index);
    }
  }
  if (differences.length === 1) {
    return true;
  }
  if (differences.length !== 2) {
    return false;
  }
  const [first, second] = differences;
  return (
    second === first + 1 &&
    candidateLetters[first] === termLetters[second] &&
    candidateLetters[second] === termLetters[first]
  );
}

function scanFuzzyNames(
  normalised: NormalizedText,
  terms: readonly PersonTerm[],
): PersonMention[] {
  const singleWordTerms = terms.filter((term) => {
    return term.term.length >= 4 && !term.term.includes(' ') && [...term.term].every(isLetter);
  });
  if (singleWordTerms.length === 0) {
    return [];
  }

  const mentions: PersonMention[] = [];
  const tokenRegex = /\p{L}+/gu;
  for (const tokenMatch of normalised.text.matchAll(tokenRegex)) {
    const token = tokenMatch[0];
    const start = tokenMatch.index ?? 0;
    const end = start + token.length;
    for (const term of singleWordTerms) {
      if (token === term.term || !sameLengthNearMisspelling(token, term.term)) {
        continue;
      }
      const span = withOriginalSpan(normalised, start, end);
      if (!span) {
        continue;
      }
      mentions.push({
        personId: term.personId,
        kind: 'fuzzy',
        term: term.term,
        exact: false,
        start,
        end,
        ...span,
      });
    }
  }
  return mentions;
}

export function scanPersonMentions(
  text: string,
  players: readonly GuardianPlayer[],
): { normalised: NormalizedText; mentions: PersonMention[] } {
  const normalised = normaliseText(text);
  const terms = personTerms(players);
  const mentions = [
    ...scanExactTerms(normalised, terms),
    ...scanHandles(normalised, players),
    ...scanFuzzyNames(normalised, terms),
  ];
  mentions.sort((first, second) => first.start - second.start || second.end - first.end);
  return { normalised, mentions };
}

export function rangesOverlap(first: TextRange, second: TextRange): boolean {
  return first.start < second.end && second.start < first.end;
}

export function mentionInRange(mention: TextRange, range: TextRange): boolean {
  return mention.start < range.end && mention.end > range.start;
}

export function findPairMention(
  mentions: readonly PersonMention[],
  assignments: readonly GuardianAssignment[],
  range?: TextRange,
): GuardianAssignment | null {
  const relevant = range ? mentions.filter((mention) => mentionInRange(mention, range)) : mentions;
  for (const assignment of assignments) {
    const hasGiver = relevant.some((mention) => mention.personId === assignment.giver_id);
    const hasReceiver = relevant.some((mention) => mention.personId === assignment.receiver_id);
    if (hasGiver && hasReceiver) {
      return assignment;
    }
  }
  return null;
}

export function collectWishDetails(
  wishes: readonly GuardianWish[] | undefined,
  wishDetails: Readonly<Record<string, readonly string[]>> | undefined,
): GuardianWish[] {
  const collected = new Map<string, string[]>();
  for (const wish of wishes ?? []) {
    if (!wish || typeof wish.playerId !== 'string' || !Array.isArray(wish.details)) {
      continue;
    }
    collected.set(wish.playerId, [...(collected.get(wish.playerId) ?? []), ...wish.details]);
  }
  for (const [playerId, details] of Object.entries(wishDetails ?? {})) {
    if (!Array.isArray(details)) {
      continue;
    }
    collected.set(playerId, [...(collected.get(playerId) ?? []), ...details]);
  }
  return [...collected.entries()].map(([playerId, details]) => ({
    playerId,
    details: [...new Set(details.filter((detail): detail is string => typeof detail === 'string'))],
  }));
}

export function scanWishMentions(
  text: string,
  wishes: readonly GuardianWish[],
): { normalised: NormalizedText; mentions: WishMention[] } {
  const normalised = normaliseText(text);
  const mentions: WishMention[] = [];

  for (const wish of wishes) {
    const seenDetails = new Set<string>();
    for (const rawDetail of wish.details) {
      const detail = normaliseTerm(rawDetail);
      if (detail.length === 0 || ![...detail].some(isLetter) || seenDetails.has(detail)) {
        continue;
      }
      seenDetails.add(detail);
      const regex = termPattern(detail);
      for (const match of normalised.text.matchAll(regex)) {
        const start = match.index ?? 0;
        const end = start + match[0].length;
        if (!boundedMatch(normalised.text, start, end)) {
          continue;
        }
        const span = withOriginalSpan(normalised, start, end);
        if (!span) {
          continue;
        }
        mentions.push({
          playerId: wish.playerId,
          detail,
          start,
          end,
          ...span,
        });
      }
    }
  }

  mentions.sort((first, second) => first.start - second.start || second.end - first.end);
  return { normalised, mentions };
}

export function selectNonOverlapping<T extends TextRange & { exact?: boolean }>(
  ranges: readonly T[],
): T[] {
  const sorted = [...ranges].sort((first, second) => {
    const exactDifference = Number(second.exact ?? true) - Number(first.exact ?? true);
    if (exactDifference !== 0) {
      return exactDifference;
    }
    const lengthDifference = second.end - second.start - (first.end - first.start);
    if (lengthDifference !== 0) {
      return lengthDifference;
    }
    return first.start - second.start;
  });
  const selected: T[] = [];
  for (const range of sorted) {
    if (!selected.some((existing) => rangesOverlap(existing, range))) {
      selected.push(range);
    }
  }
  return selected.sort((first, second) => first.start - second.start);
}
