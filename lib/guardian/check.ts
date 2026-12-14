import {
  collectWishDetails,
  playersFromContext,
  findPairMention,
  rangesOverlap,
  scanPersonMentions,
  scanWishMentions,
  selectNonOverlapping,
  type PersonMention,
} from './mentions';
import { sentenceRanges, type NormalizedText, type TextRange } from './normalise';
import type {
  GuardianAssignment,
  GuardianContext,
  GuardianInput,
  GuardianPlayer,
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
  return { verdict: 'allow', ruleId: 'none', reason: 'No Guardian rule matched.' };
}

function failClosed(reason: string): GuardianVerdict {
  return block('G7', `Fail closed: ${reason}`);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function validateInputAndContext(
  input: GuardianInput,
  context: GuardianContext,
  players: readonly GuardianPlayer[],
): string | null {
  if (!input || typeof input !== 'object') {
    return 'missing outbound input';
  }
  if (!context || typeof context !== 'object') {
    return 'missing Guardian context';
  }
  if (!nonEmptyString(input.gameId)) {
    return 'game id is missing';
  }
  if (
    context.gameId !== undefined &&
    (!nonEmptyString(context.gameId) || input.gameId !== context.gameId)
  ) {
    return 'game id does not match the context';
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

  if (!isRecord(context.names) || !isRecord(context.nicknames) || !isRecord(context.handles)) {
    return 'names, nicknames or handles are missing from the context';
  }
  if (players.length === 0) {
    return 'players are missing from the context';
  }

  const playerIds = new Set<string>();
  for (const player of players) {
    if (!player || !nonEmptyString(player.playerId) || !nonEmptyString(player.displayName)) {
      return 'a player is missing an id or display name';
    }
    if (playerIds.has(player.playerId)) {
      return 'player ids in the context must be unique';
    }
    playerIds.add(player.playerId);
  }

  for (const [playerId, displayName] of Object.entries(context.names)) {
    if (!nonEmptyString(playerId) || !nonEmptyString(displayName)) {
      return 'name context is malformed';
    }
  }
  for (const [playerId, nicknames] of Object.entries(context.nicknames)) {
    if (!playerIds.has(playerId)) {
      return 'nickname context references an unknown player';
    }
    if (!Array.isArray(nicknames) || nicknames.some((nickname: unknown) => typeof nickname !== 'string')) {
      return 'player nicknames are malformed';
    }
  }
  for (const [playerId, handle] of Object.entries(context.handles)) {
    if (!playerIds.has(playerId)) {
      return 'handle context references an unknown player';
    }
    if (typeof handle !== 'string') {
      return 'a player handle is malformed';
    }
  }

  for (const recipientId of input.recipientPlayerIds) {
    if (!playerIds.has(recipientId)) {
      return 'a recipient is missing from the Guardian player context';
    }
  }

  const state = stateOf(context);
  if (state && !PRE_DRAW_STATES.has(state) && !ASSIGNMENT_REQUIRED_STATES.has(state)) {
    return 'game state is malformed';
  }

  if (!Array.isArray(context.assignments)) {
    return 'assignments are missing from the context';
  }
  const givers = new Set<string>();
  const receivers = new Set<string>();
  for (const assignment of context.assignments) {
    if (!assignment || !playerIds.has(assignment.giver_id) || !playerIds.has(assignment.receiver_id)) {
      return 'an assignment references an unknown player';
    }
    if (assignment.giver_id === assignment.receiver_id) {
      return 'an assignment contains a self-draw';
    }
    if (givers.has(assignment.giver_id) || receivers.has(assignment.receiver_id)) {
      return 'assignments must contain each person at most once as giver and receiver';
    }
    givers.add(assignment.giver_id);
    receivers.add(assignment.receiver_id);
  }
  let pairCount = playerIds.size;
  if (context.pairPlayerIds !== undefined) {
    if (!Array.isArray(context.pairPlayerIds)) {
      return 'pair player context is malformed';
    }
    const pairIds = new Set<string>();
    for (const pairPlayerId of context.pairPlayerIds) {
      if (!nonEmptyString(pairPlayerId) || !playerIds.has(pairPlayerId) || pairIds.has(pairPlayerId)) {
        return 'pair player context is malformed';
      }
      pairIds.add(pairPlayerId);
    }
    pairCount = pairIds.size;
    for (const assignment of context.assignments) {
      if (!pairIds.has(assignment.giver_id) || !pairIds.has(assignment.receiver_id)) {
        return 'an assignment references a player outside the draw';
      }
    }
  }
  if (context.assignments.length > 0 && context.assignments.length !== pairCount) {
    return 'partial assignment context is unsafe';
  }
  if (context.assignments.length === 0 && assignmentsAreRequired(context)) {
    return 'the game is drawn but assignment context is missing';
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
    receiverFor.set(assignment.giver_id, assignment.receiver_id);
    giverFor.set(assignment.receiver_id, assignment.giver_id);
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
  const giverOfRecipient = assignments.find((assignment) => assignment.receiver_id === recipientId)?.giver_id;
  return personId === giverOfRecipient ? 'your Santa' : 'your person';
}

function rewriteOrBlock(
  input: GuardianInput,
  context: GuardianContext,
  players: readonly GuardianPlayer[],
  ruleId: 'G2' | 'G3',
  forbiddenMentions: readonly PersonMention[],
  reason: string,
): GuardianVerdict {
  if (forbiddenMentions.length === 0) {
    return block(ruleId, reason);
  }

  const allMentions = scanPersonMentions(input.text, players).mentions;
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

  const verified = evaluateOutbound({ ...input, text: rewritten }, context, players, false);
  if (verified.verdict !== 'allow') {
    return block(ruleId, `${reason} Automatic rewrite was not safe.`);
  }

  for (const forbiddenId of forbiddenIds) {
    if (scanPersonMentions(rewritten, players).mentions.some((mention) => mention.personId === forbiddenId)) {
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

type WishMention = ReturnType<typeof scanWishMentions>['mentions'][number];

const INTERVIEWER_PUBLIC_EXAMPLES = new Set([
  'socks',
  'coffee',
  'anything',
  'scented candles',
  'novelty mugs',
  'medium',
  'navy',
  'gift cards',
  'edible treats',
]);

function interviewerExampleRanges(normalised: NormalizedText): TextRange[] {
  const ranges: TextRange[] = [];
  for (const match of normalised.text.matchAll(/(?:for example|such as)\s+([^?.!]+)/giu)) {
    const body = match[1];
    if (!body) continue;
    const bodyOffset = match[0].indexOf(body);
    const start = (match.index ?? 0) + Math.max(0, bodyOffset);
    ranges.push({ start, end: start + body.length });
  }
  return ranges;
}

function privateWishMentions(
  input: GuardianInput,
  normalised: NormalizedText,
  mentions: readonly WishMention[],
): WishMention[] {
  if (input.agent.trim().toLowerCase() !== 'interviewer') return [...mentions];
  const publicRanges = interviewerExampleRanges(normalised);
  return mentions.filter(
    (mention) =>
      !INTERVIEWER_PUBLIC_EXAMPLES.has(mention.detail) ||
      !publicRanges.some((range) => mention.start >= range.start && mention.end <= range.end),
  );
}

function hasAuthorisedWishOwner(
  mention: ReturnType<typeof scanWishMentions>['mentions'][number],
  allMentions: ReturnType<typeof scanWishMentions>['mentions'],
  recipientId: string,
  giverFor: ReadonlyMap<string, string>,
): boolean {
  return allMentions.some(
    (candidate) =>
      candidate.detail === mention.detail &&
      candidate.start === mention.start &&
      candidate.end === mention.end &&
      (candidate.playerId === recipientId || recipientId === giverFor.get(candidate.playerId)),
  );
}

function dmVerdict(
  input: GuardianInput,
  context: GuardianContext,
  players: readonly GuardianPlayer[],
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
        players,
        'G3',
        giverMentions,
        "A DM names the recipient's own Santa.",
      );
    }
    if (otherMentions.length > 0) {
      return rewriteOrBlock(
        input,
        context,
        players,
        'G2',
        otherMentions,
        "A DM names someone other than the recipient or the recipient's own receiver.",
      );
    }
  }

  const unauthorisedWish = wishMentions.find(
    (wishMention) => !hasAuthorisedWishOwner(wishMention, wishMentions, recipientId, giverFor),
  );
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
  players: readonly GuardianPlayer[],
  rewritingAllowed: boolean,
): GuardianVerdict {
  const wishDetails = collectWishDetails(context.wishes, context.wishDetails);
  const peopleScan = scanPersonMentions(input.text, players);
  const wishScan = scanWishMentions(input.text, wishDetails);
  const dmPrivateWishMentions = privateWishMentions(input, peopleScan.normalised, wishScan.mentions);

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
    const unauthorisedWish = dmPrivateWishMentions.find(
      (wishMention) => !hasAuthorisedWishOwner(wishMention, dmPrivateWishMentions, recipientId, giverFor),
    );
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
    players,
    peopleScan.normalised,
    peopleScan.mentions,
    dmPrivateWishMentions,
  );
}

/**
 * Deterministically check one outbound message. This function never throws:
 * malformed input, inconsistent context and internal errors all fail closed
 * with G7, as required by the contract.
 */
export function checkOutbound(input: GuardianInput, context: GuardianContext): GuardianVerdict {
  try {
    const players = context && typeof context === 'object' ? playersFromContext(context) : [];
    const validationError = validateInputAndContext(input, context, players);
    if (validationError) {
      return failClosed(validationError);
    }
    return evaluateOutbound(input, context, players, true);
  } catch {
    return failClosed('the Guardian encountered an internal error');
  }
}
