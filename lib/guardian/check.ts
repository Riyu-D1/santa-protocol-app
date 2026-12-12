import {
  collectWishDetails,
  findPairMention,
  rangesOverlap,
  scanPersonMentions,
  scanWishMentions,
  selectNonOverlapping,
  type PersonMention,
} from './mentions';
import { sentenceRanges, type NormalizedText } from './normalise';
import type {
  GuardianAssignment,
  GuardianContext,
  GuardianInput,
  GuardianRuleId,
  GuardianVerdict,
} from './types';

const REVEALED_STATES = new Set(['REVEALED', 'CLOSED']);
const PRE_DRAW_STATES = new Set(['DRAFT', 'OPEN', 'POLLING', 'LOCKED']);
const ASSIGNMENT_REQUIRED_STATES = new Set([
  'DRAWN',
  'INTERVIEWING',
  'COLLECTING',
  'READY',
  'REVEALED',
  'CLOSED',
]);

function block(ruleId: GuardianRuleId, reason: string): GuardianVerdict {
  return { verdict: 'block', ruleId, reason };
}

function allow(): GuardianVerdict {
  return { verdict: 'allow', ruleId: null, reason: 'No Guardian rule matched.' };
}

function failClosed(reason: string): GuardianVerdict {
  return block('G7', `Fail closed: ${reason}`);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function stateOf(context: GuardianContext): string {
  return (context.gameState ?? context.state ?? '').trim().toUpperCase();
}

function isRevealed(context: GuardianContext): boolean {
  return REVEALED_STATES.has(stateOf(context));
}

function assignmentsAreRequired(context: GuardianContext): boolean {
  return ASSIGNMENT_REQUIRED_STATES.has(stateOf(context));
}

function validateInputAndContext(input: GuardianInput, context: GuardianContext): string | null {
  if (!input || typeof input !== 'object') {
    return 'missing outbound input';
  }
  if (!context || typeof context !== 'object') {
    return 'missing Guardian context';
  }
  if (!nonEmptyString(input.gameId) || !nonEmptyString(context.gameId) || input.gameId !== context.gameId) {
    return 'game id is missing or does not match the context';
  }
  if (!nonEmptyString(input.chatId)) {
    return 'chat id is missing';
  }
  if (input.chatKind !== 'group' && input.chatKind !== 'dm') {
    return 'chat kind must be group or dm';
  }
  if (typeof input.text !== 'string') {
    return 'outbound text is missing';
  }
  if (!nonEmptyString(input.agent)) {
    return 'sending agent is missing';
  }
  if (!Array.isArray(input.recipientPlayerIds) || input.recipientPlayerIds.length === 0) {
    return 'at least one recipient is required';
  }
  if (input.attachments !== undefined && !Array.isArray(input.attachments)) {
    return 'attachments are malformed';
  }
  if (input.chatKind === 'dm' && input.recipientPlayerIds.length !== 1) {
    return 'a DM must have exactly one recipient so receiver-specific rules can be applied';
  }

  if (!Array.isArray(context.players) || context.players.length === 0) {
    return 'players are missing from the context';
  }
  const playerIds = new Set<string>();
  for (const player of context.players) {
    if (!player || !nonEmptyString(player.playerId) || !nonEmptyString(player.displayName)) {
      return 'a player is missing an id or display name';
    }
    if (playerIds.has(player.playerId)) {
      return 'player ids in the context must be unique';
    }
    playerIds.add(player.playerId);
    if (player.handle !== undefined && typeof player.handle !== 'string') {
      return 'a player handle is malformed';
    }
    if (player.nicknames !== undefined && !Array.isArray(player.nicknames)) {
      return 'player nicknames are malformed';
    }
  }

  for (const recipientId of input.recipientPlayerIds) {
    if (!playerIds.has(recipientId)) {
      return 'a recipient is missing from the Guardian player context';
    }
  }

  if (!Array.isArray(context.assignments)) {
    return 'assignments are missing from the context';
  }
  const givers = new Set<string>();
  const receivers = new Set<string>();
  for (const assignment of context.assignments) {
    if (!assignment || !playerIds.has(assignment.giverId) || !playerIds.has(assignment.receiverId)) {
      return 'an assignment references an unknown player';
    }
    if (assignment.giverId === assignment.receiverId) {
      return 'an assignment contains a self-draw';
    }
    if (givers.has(assignment.giverId) || receivers.has(assignment.receiverId)) {
      return 'assignments must contain each person at most once as giver and receiver';
    }
    givers.add(assignment.giverId);
    receivers.add(assignment.receiverId);
  }
  if (context.assignments.length > 0 && context.assignments.length !== context.players.length) {
    return 'partial assignment context is unsafe';
  }
  if (context.assignments.length === 0) {
    if (assignmentsAreRequired(context)) {
      return 'the game is drawn but assignment context is missing';
    }
    if (!PRE_DRAW_STATES.has(stateOf(context))) {
      return 'game state is required when assignment context is empty';
    }
  }

  if (context.wishes !== undefined) {
    if (!Array.isArray(context.wishes)) {
      return 'wish context is malformed';
    }
    for (const wish of context.wishes) {
      if (
        !wish ||
        !nonEmptyString(wish.playerId) ||
        !Array.isArray(wish.details) ||
        wish.details.some((detail: unknown) => typeof detail !== 'string')
      ) {
        return 'wish context is malformed';
      }
    }
  }
  if (context.wishDetails !== undefined) {
    if (typeof context.wishDetails !== 'object' || context.wishDetails === null || Array.isArray(context.wishDetails)) {
      return 'wish detail context is malformed';
    }
    for (const details of Object.values(context.wishDetails)) {
      if (!Array.isArray(details) || details.some((detail: unknown) => typeof detail !== 'string')) {
        return 'wish detail context is malformed';
      }
    }
  }

  const wishes = collectWishDetails(context.wishes, context.wishDetails);
  for (const wish of wishes) {
    if (!playerIds.has(wish.playerId)) {
      return 'wish context references an unknown player';
    }
  }
  return null;
}

function assignmentIndexes(assignments: readonly GuardianAssignment[]): {
  receiverFor: Map<string, string>;
  giverFor: Map<string, string>;
} {
  const receiverFor = new Map<string, string>();
  const giverFor = new Map<string, string>();
  for (const assignment of assignments) {
    receiverFor.set(assignment.giverId, assignment.receiverId);
    giverFor.set(assignment.receiverId, assignment.giverId);
  }
  return { receiverFor, giverFor };
}

function revealPatternPresent(normalised: string): boolean {
  const patterns = [
    /(?:^|\s)(?:your|my)\s+(?:santa|person|receiver|recipient|giftee)\s+(?:is|was)(?=[\s.!?]|$)/u,
    /(?:^|\s)\p{L}+\s+s\s+(?:santa|person|receiver|recipient|giftee)\s+(?:is|was)(?=[\s.!?]|$)/u,
    /(?:^|\s)\p{L}+\s+is\s+(?:your|my)\s+(?:santa|person|receiver|recipient|giftee)(?=[\s.!?]|$)/u,
    /(?:^|\s)you\s+are\s+\p{L}+\s+s\s+santa(?=[\s.!?]|$)/u,
    /(?:^|\s)you\s+(?:are\s+)?(?:paired\s+with|buying\s+for|santa\s+for)(?=[\s.!?]|$)/u,
  ];
  return patterns.some((pattern) => pattern.test(normalised));
}

function directDrawNearPerson(normalised: string, mentions: readonly PersonMention[]): boolean {
  const directPattern = /(?:^|\s)(?:you|i)(?:\s+ve)?\s+(?:have|drew|got)\s+/gu;
  for (const match of normalised.matchAll(directPattern)) {
    const patternEnd = (match.index ?? 0) + match[0].length;
    if (mentions.some((mention) => mention.start >= patternEnd - 1 && mention.start <= patternEnd + 40)) {
      return true;
    }
  }
  return false;
}

function containsRevealLanguage(
  normalised: NormalizedText,
  mentions: readonly PersonMention[],
): boolean {
  return revealPatternPresent(normalised.text) || directDrawNearPerson(normalised.text, mentions);
}

function agentIsSanta(agent: string): boolean {
  return agent.trim().toLowerCase() === 'santa';
}

function forbiddenDmMentions(
  mentions: readonly PersonMention[],
  recipientId: string,
  assignments: readonly GuardianAssignment[],
): { giverMentions: PersonMention[]; otherMentions: PersonMention[] } {
  const { receiverFor, giverFor } = assignmentIndexes(assignments);
  const ownReceiver = receiverFor.get(recipientId);
  const ownGiver = giverFor.get(recipientId);

  const giverMentions: PersonMention[] = [];
  const otherMentions: PersonMention[] = [];
  for (const mention of mentions) {
    if (mention.personId === recipientId || mention.personId === ownReceiver) {
      continue;
    }
    if (mention.personId === ownGiver) {
      giverMentions.push(mention);
    } else {
      otherMentions.push(mention);
    }
  }
  return { giverMentions, otherMentions };
}

function replacementFor(
  personId: string,
  recipientId: string,
  assignments: readonly GuardianAssignment[],
): 'your person' | 'your Santa' {
  const giverOfRecipient = assignments.find((assignment) => assignment.receiverId === recipientId)?.giverId;
  return personId === giverOfRecipient ? 'your Santa' : 'your person';
}

function rewriteOrBlock(
  input: GuardianInput,
  context: GuardianContext,
  ruleId: 'G2' | 'G3',
  forbiddenMentions: readonly PersonMention[],
  reason: string,
): GuardianVerdict {
  if (forbiddenMentions.length === 0) {
    return block(ruleId, reason);
  }

  const allMentions = scanPersonMentions(input.text, context.players).mentions;
  for (const forbidden of forbiddenMentions) {
    const overlappingOther = allMentions.some(
      (mention) => mention.personId !== forbidden.personId && rangesOverlap(mention, forbidden),
    );
    if (overlappingOther) {
      return block(ruleId, `${reason} Automatic rewrite was ambiguous.`);
    }
  }

  const selected = selectNonOverlapping(forbiddenMentions);
  const forbiddenIds = new Set(forbiddenMentions.map((mention) => mention.personId));

  const recipientId = input.recipientPlayerIds[0];
  let rewritten = input.text;
  const byOriginalPosition = [...selected].sort((first, second) => second.originalStart - first.originalStart);
  for (const mention of byOriginalPosition) {
    const replacement = replacementFor(mention.personId, recipientId, context.assignments);
    rewritten = `${rewritten.slice(0, mention.originalStart)}${replacement}${rewritten.slice(mention.originalEnd)}`;
  }

  const verified = evaluateOutbound({ ...input, text: rewritten }, context, false);
  if (verified.verdict !== 'allow') {
    return block(ruleId, `${reason} Automatic rewrite was not safe.`);
  }

  for (const forbiddenId of forbiddenIds) {
    if (scanPersonMentions(rewritten, context.players).mentions.some((mention) => mention.personId === forbiddenId)) {
      return block(ruleId, `${reason} Automatic rewrite did not remove every sensitive name.`);
    }
  }

  return {
    verdict: 'rewrite',
    ruleId,
    reason: `${reason} Sensitive names were replaced.`,
    safeText: rewritten,
  };
}

function groupVerdict(
  input: GuardianInput,
  context: GuardianContext,
  normalised: NormalizedText,
  mentions: readonly PersonMention[],
  wishCount: number,
): GuardianVerdict {
  for (const sentence of sentenceRanges(normalised.text)) {
    if (findPairMention(mentions, context.assignments, sentence)) {
      return block(
        'G1',
        'A group message names both members of an assignment pair in one sentence.',
      );
    }
  }

  if (findPairMention(mentions, context.assignments)) {
    return block(
      'G4',
      'A group message names both members of an assignment pair.',
    );
  }

  if (!isRevealed(context) && wishCount > 0) {
    return block('G5', 'A group message contains private wish details before the reveal.');
  }

  if (!isRevealed(context) && !agentIsSanta(input.agent) && containsRevealLanguage(normalised, mentions)) {
    return block('G6', 'Only the Santa agent may send reveal wording before the reveal.');
  }

  return allow();
}

function dmVerdict(
  input: GuardianInput,
  context: GuardianContext,
  normalised: NormalizedText,
  mentions: readonly PersonMention[],
  wishMentions: ReturnType<typeof scanWishMentions>['mentions'],
): GuardianVerdict {
  const recipientId = input.recipientPlayerIds[0];
  const { giverFor } = assignmentIndexes(context.assignments);

  if (context.assignments.length > 0) {
    const { giverMentions, otherMentions } = forbiddenDmMentions(
      mentions,
      recipientId,
      context.assignments,
    );
    if (giverMentions.length > 0) {
      return rewriteOrBlock(
        input,
        context,
        'G3',
        giverMentions,
        "A DM names the recipient's own Santa.",
      );
    }
    if (otherMentions.length > 0) {
      return rewriteOrBlock(
        input,
        context,
        'G2',
        otherMentions,
        "A DM names someone other than the recipient or the recipient's own receiver.",
      );
    }
  }

  const unauthorisedWish = wishMentions.find((wishMention) => {
    if (wishMention.playerId === recipientId) {
      return false;
    }
    const giverOfWishOwner = giverFor.get(wishMention.playerId);
    return recipientId !== giverOfWishOwner;
  });
  if (unauthorisedWish) {
    return block(
      'G5',
      "A DM contains another receiver's private wish details.",
    );
  }

  if (!isRevealed(context) && !agentIsSanta(input.agent) && containsRevealLanguage(normalised, mentions)) {
    return block('G6', 'Only the Santa agent may send reveal wording before the reveal.');
  }

  return allow();
}

function evaluateOutbound(
  input: GuardianInput,
  context: GuardianContext,
  rewritingAllowed: boolean,
): GuardianVerdict {
  const wishDetails = collectWishDetails(context.wishes, context.wishDetails);
  const peopleScan = scanPersonMentions(input.text, context.players);
  const wishScan = scanWishMentions(input.text, wishDetails);

  if (input.chatKind === 'group') {
    return groupVerdict(input, context, peopleScan.normalised, peopleScan.mentions, wishScan.mentions.length);
  }

  if (!rewritingAllowed) {
    const recipientId = input.recipientPlayerIds[0];
    const { giverFor } = assignmentIndexes(context.assignments);
    const forbidden = forbiddenDmMentions(peopleScan.mentions, recipientId, context.assignments);
    if (context.assignments.length > 0 && (forbidden.giverMentions.length > 0 || forbidden.otherMentions.length > 0)) {
      return block(forbidden.giverMentions.length > 0 ? 'G3' : 'G2', 'Rewritten text still contains a forbidden name.');
    }
    const unauthorisedWish = wishScan.mentions.find((wishMention) => {
      if (wishMention.playerId === recipientId) {
        return false;
      }
      return recipientId !== giverFor.get(wishMention.playerId);
    });
    if (unauthorisedWish) {
      return block('G5', 'Rewritten text still contains private wish details.');
    }
    if (!isRevealed(context) && !agentIsSanta(input.agent) && containsRevealLanguage(peopleScan.normalised, peopleScan.mentions)) {
      return block('G6', 'Rewritten text still contains reveal wording.');
    }
    return allow();
  }

  return dmVerdict(
    input,
    context,
    peopleScan.normalised,
    peopleScan.mentions,
    wishScan.mentions,
  );
}

/**
 * Deterministically check one outbound message. This function never throws:
 * malformed input, inconsistent context and internal errors all fail closed
 * with G7, as required by the contract.
 */
export function checkOutbound(input: GuardianInput, context: GuardianContext): GuardianVerdict {
  try {
    const validationError = validateInputAndContext(input, context);
    if (validationError) {
      return failClosed(validationError);
    }
    return evaluateOutbound(input, context, true);
  } catch {
    return failClosed('the Guardian encountered an internal error');
  }
}
