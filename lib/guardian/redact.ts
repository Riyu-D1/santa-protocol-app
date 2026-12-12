import {
  collectWishDetails,
  playersFromContext,
  scanPersonMentions,
  scanWishMentions,
  selectNonOverlapping,
} from './mentions';
import type { RedactionContext } from './types';

interface ReplacementSpan {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
  readonly exact: boolean;
}

function genericContactSpans(text: string): ReplacementSpan[] {
  const spans: ReplacementSpan[] = [];
  const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu;
  for (const match of text.matchAll(emailPattern)) {
    spans.push({
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
      replacement: '[contact]',
      exact: true,
    });
  }

  const phonePattern = /(?:\+?\d[\d\s().-]{5,}\d)/gu;
  for (const match of text.matchAll(phonePattern)) {
    spans.push({
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
      replacement: '[contact]',
      exact: true,
    });
  }
  return spans;
}

function truncateSafely(text: string, maxLength: number): string {
  if (maxLength <= 0) {
    return '';
  }
  const characters = [...text];
  if (characters.length <= maxLength) {
    return text;
  }
  return `${characters.slice(0, Math.max(0, maxLength - 1)).join('')}…`;
}

/**
 * Return text safe to store in `guardian_events` and dashboard logs.
 *
 * Known display names, name parts, nicknames, handles, wish snippets, email
 * addresses and phone-shaped digit sequences are replaced before truncation.
 * The function is deliberately conservative and never throws.
 */
export function redact(
  text: string,
  context: RedactionContext = {},
  maxLength = 160,
): string {
  try {
    if (typeof text !== 'string' || text.length === 0) {
      return '';
    }

    const spans: ReplacementSpan[] = [...genericContactSpans(text)];
    const explicitPlayers = (context.players ?? []).filter(
      (player) => player && typeof player.playerId === 'string' && typeof player.displayName === 'string',
    );
    const explicitIds = new Set(explicitPlayers.map((player) => player.playerId));
    const players = [
      ...explicitPlayers,
      ...playersFromContext(context).filter((player) => !explicitIds.has(player.playerId)),
    ];
    if (players.length > 0) {
      for (const mention of scanPersonMentions(text, players).mentions) {
        spans.push({
          start: mention.originalStart,
          end: mention.originalEnd,
          replacement: mention.kind === 'handle' ? '[contact]' : '[name]',
          exact: mention.exact,
        });
      }
    }

    const wishes = collectWishDetails(context.wishes, context.wishDetails);
    if (wishes.length > 0) {
      for (const mention of scanWishMentions(text, wishes).mentions) {
        spans.push({
          start: mention.originalStart,
          end: mention.originalEnd,
          replacement: '[wish]',
          exact: true,
        });
      }
    }

    const selected = selectNonOverlapping(spans);
    let output = text;
    for (const span of [...selected].sort((first, second) => second.start - first.start)) {
      output = `${output.slice(0, span.start)}${span.replacement}${output.slice(span.end)}`;
    }
    return truncateSafely(output.replace(/\s+/g, ' ').trim(), maxLength);
  } catch {
    return '[redaction failed]';
  }
}
