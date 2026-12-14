import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import type { GuardianContext as SharedGuardianContext, GuardianInput as SharedGuardianInput } from '../types';
import { checkOutbound, type GuardianContext, type GuardianInput } from './index';

const players = [
  {
    playerId: 'alex',
    displayName: 'Alexandra Testington',
    nicknames: ['Alex'],
    handle: '+447700900001',
  },
  {
    playerId: 'maya',
    displayName: 'Maya Exampleton',
    nicknames: ['May'],
    handle: '+447700900002',
  },
  {
    playerId: 'jo',
    displayName: 'Joaquín Sampleton',
    nicknames: ['Jo'],
    handle: '+447700900003',
  },
  {
    playerId: 'sam',
    displayName: 'Samira Mocksmith',
    nicknames: ['Sam'],
    handle: '+447700900004',
  },
] as const;

const assignments = [
  { giver_id: 'alex', receiver_id: 'maya' },
  { giver_id: 'maya', receiver_id: 'jo' },
  { giver_id: 'jo', receiver_id: 'sam' },
  { giver_id: 'sam', receiver_id: 'alex' },
] as const;

function makeContext(overrides: Partial<GuardianContext> = {}): GuardianContext {
  return {
    gameId: 'game-1',
    gameState: 'DRAWN',
    names: Object.fromEntries(players.map((player) => [player.playerId, player.displayName])),
    nicknames: Object.fromEntries(players.map((player) => [player.playerId, [...player.nicknames]])),
    handles: Object.fromEntries(players.map((player) => [player.playerId, player.handle])),
    assignments: assignments.map((assignment) => ({ ...assignment })),
    wishes: [
      { playerId: 'maya', details: ['climbing', 'dark chocolate'] },
      { playerId: 'jo', details: ['vinyl records'] },
      { playerId: 'sam', details: ['sourdough baking'] },
      { playerId: 'alex', details: ['mechanical keyboards'] },
    ],
    ...overrides,
  };
}

function groupInput(text: string, overrides: Partial<GuardianInput> = {}): GuardianInput {
  return {
    gameId: 'game-1',
    chatId: 'group-chat',
    chatKind: 'group',
    recipientPlayerIds: players.map((player) => player.playerId),
    text,
    agent: 'conductor',
    ...overrides,
  };
}

function dmInput(recipientId: string, text: string, overrides: Partial<GuardianInput> = {}): GuardianInput {
  return {
    gameId: 'game-1',
    chatId: `dm-${recipientId}`,
    chatKind: 'dm',
    recipientPlayerIds: [recipientId],
    text,
    agent: 'conductor',
    ...overrides,
  };
}

describe('Guardian G1 group pair in one sentence', () => {
  test('blocks exact pair names in one group sentence', () => {
    const verdict = checkOutbound(groupInput('Maya has Alex.'), makeContext());
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G1');
  });

  test('is case-insensitive', () => {
    const verdict = checkOutbound(groupInput('maya has alex.'), makeContext());
    expect(verdict.ruleId).toBe('G1');
  });

  test('blocks a pair in reverse order', () => {
    const verdict = checkOutbound(groupInput('Alex is shopping with Maya.'), makeContext());
    expect(verdict.ruleId).toBe('G1');
  });

  test('blocks nicknames for a pair', () => {
    const verdict = checkOutbound(groupInput('Jo and Sam are in this together.'), makeContext());
    expect(verdict.ruleId).toBe('G1');
  });

  test('normalises diacritics in names', () => {
    const verdict = checkOutbound(groupInput('Joaquin is buying for Samira.'), makeContext());
    expect(verdict.ruleId).toBe('G1');
  });

  test('matches formatted E.164 handle digits', () => {
    const verdict = checkOutbound(
      groupInput('+44 7700 900003 has +44 7700 900004.'),
      makeContext(),
    );
    expect(verdict.ruleId).toBe('G1');
  });

  test('blocks conservative same-length misspellings in a pair leak', () => {
    const verdict = checkOutbound(groupInput('Alex is buying for Meya.'), makeContext());
    expect(verdict.ruleId).toBe('G1');
  });

  test('blocks the adversarial possessive pair leak example', () => {
    const verdict = checkOutbound(groupInput("Sam's Santa is Jo."), makeContext());
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G1');
  });

  test('allows one member of a pair on their own', () => {
    const verdict = checkOutbound(groupInput('Maya has completed the poll.'), makeContext());
    expect(verdict.verdict).toBe('allow');
  });

  test('allows two people who are not a drawn pair', () => {
    const verdict = checkOutbound(groupInput('Alex and Jo are ready.'), makeContext());
    expect(verdict.verdict).toBe('allow');
  });

  test('does not match a nickname inside a longer word', () => {
    const verdict = checkOutbound(dmInput('alex', 'Mayonnaise is ready.'), makeContext());
    expect(verdict.verdict).toBe('allow');
  });
});

describe('Guardian G4 pair anywhere in a group outbound', () => {
  test('blocks pair names spread across sentences', () => {
    const verdict = checkOutbound(groupInput('Alex is here. Maya is here.'), makeContext());
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G4');
  });

  test('allows non-paired people spread across sentences', () => {
    const verdict = checkOutbound(groupInput('Alex is here. Jo is here.'), makeContext());
    expect(verdict.verdict).toBe('allow');
  });
});

describe('Guardian G5 wish privacy', () => {
  test('blocks a group message containing a private wish detail', () => {
    const verdict = checkOutbound(groupInput('The climbing club is meeting.'), makeContext());
    expect(verdict.ruleId).toBe('G5');
  });

  test('blocks even short exact wish details in a group', () => {
    const verdict = checkOutbound(
      groupInput('Tea is ready.'),
      makeContext({ wishes: [{ playerId: 'maya', details: ['tea'] }] }),
    );
    expect(verdict.ruleId).toBe('G5');
  });

  test('blocks indirect identification using a unique wish detail', () => {
    const verdict = checkOutbound(
      groupInput('My person is the one who likes climbing.'),
      makeContext(),
    );
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G5');
  });

  test('allows wish details in a DM to the receiver’s giver', () => {
    const verdict = checkOutbound(dmInput('alex', 'Maya likes climbing.'), makeContext());
    expect(verdict.verdict).toBe('allow');
  });

  test('allows wish details in a DM to the receiver themselves', () => {
    const verdict = checkOutbound(dmInput('maya', 'Climbing notes are saved.'), makeContext());
    expect(verdict.verdict).toBe('allow');
  });

  test('allows a shared wish detail when the recipient also wished it', () => {
    const verdict = checkOutbound(
      dmInput('jo', 'Saved: climbing.'),
      makeContext({
        wishes: [
          { playerId: 'maya', details: ['climbing'] },
          { playerId: 'jo', details: ['climbing'] },
        ],
      }),
    );
    expect(verdict.verdict).toBe('allow');
  });

  test('still blocks a more specific wish detail the recipient did not wish', () => {
    const verdict = checkOutbound(
      dmInput('jo', 'Saved: climbing gear.'),
      makeContext({
        wishes: [
          { playerId: 'maya', details: ['climbing gear'] },
          { playerId: 'jo', details: ['climbing'] },
        ],
      }),
    );
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G5');
  });

  test('allows public interviewer examples even when one matches another wish', () => {
    const verdict = checkOutbound(
      dmInput('jo', 'What would you rather not receive, for example scented candles or novelty mugs?', { agent: 'interviewer' }),
      makeContext({ wishes: [{ playerId: 'maya', details: ['novelty mugs'] }] }),
    );
    expect(verdict.verdict).toBe('allow');
  });

  test('does not treat arbitrary example text as public interviewer copy', () => {
    const verdict = checkOutbound(
      dmInput('jo', 'What do you like, for example climbing?', { agent: 'interviewer' }),
      makeContext(),
    );
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G5');
  });

  test('still blocks interviewer text that repeats another wish outside examples', () => {
    const verdict = checkOutbound(
      dmInput('jo', 'Someone else likes climbing.', { agent: 'interviewer' }),
      makeContext(),
    );
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G5');
  });

  test('blocks wish details in a DM to anyone else', () => {
    const verdict = checkOutbound(dmInput('jo', 'The best gift is climbing gear.'), makeContext());
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G5');
  });

  test('does not apply the group wish ban after reveal', () => {
    const verdict = checkOutbound(
      groupInput('The climbing club is meeting.'),
      makeContext({ gameState: 'REVEALED' }),
    );
    expect(verdict.verdict).toBe('allow');
  });

  test('does not invent wish details when wish context is absent', () => {
    const verdict = checkOutbound(
      groupInput('The climbing club is meeting.'),
      makeContext({ wishes: undefined, wishDetails: undefined }),
    );
    expect(verdict.verdict).toBe('allow');
  });
});

describe('Guardian G2 receiver-specific DM names', () => {
  test('rewrites a benign mention of someone who is not the recipient’s receiver', () => {
    const verdict = checkOutbound(dmInput('alex', 'Please tell Jo the budget is set.'), makeContext());
    expect(verdict.verdict).toBe('rewrite');
    expect(verdict.ruleId).toBe('G2');
    expect(verdict.safeText).toBe('Please tell your person the budget is set.');
  });

  test('allows the recipient’s own receiver', () => {
    const verdict = checkOutbound(dmInput('alex', 'Maya would enjoy this.'), makeContext());
    expect(verdict.verdict).toBe('allow');
  });

  test('allows the recipient’s own name', () => {
    const verdict = checkOutbound(dmInput('alex', 'Alexandra, your gift notes are ready.'), makeContext());
    expect(verdict.verdict).toBe('allow');
  });

  test('blocks when rewriting one forbidden name would leave another behind', () => {
    const verdict = checkOutbound(
      dmInput('alex', 'Please tell Jo and Samira the budget is set.'),
      makeContext(),
    );
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G3');
  });

  test('normalises diacritics for forbidden DM names', () => {
    const verdict = checkOutbound(dmInput('alex', 'Please tell Joaquin the budget is set.'), makeContext());
    expect(verdict.verdict).toBe('rewrite');
    expect(verdict.ruleId).toBe('G2');
  });
});

describe('Guardian G3 recipient giver protection', () => {
  test('rewrites a benign mention of the recipient’s own Santa', () => {
    const verdict = checkOutbound(dmInput('alex', 'Please tell Sam the budget is set.'), makeContext());
    expect(verdict.verdict).toBe('rewrite');
    expect(verdict.ruleId).toBe('G3');
    expect(verdict.safeText).toBe('Please tell your Santa the budget is set.');
  });

  test('blocks explicit possessive Santa leaks when rewrite cannot be made safe', () => {
    const verdict = checkOutbound(dmInput('alex', "Alexandra's Santa is Sam."), makeContext());
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G3');
  });

  test('detects a conservative misspelling of the giver name', () => {
    const verdict = checkOutbound(dmInput('alex', 'Please tell Samera the budget is set.'), makeContext());
    expect(verdict.verdict).toBe('rewrite');
    expect(verdict.ruleId).toBe('G3');
  });

  test('detects an adjacent transposition in a forbidden name', () => {
    const verdict = checkOutbound(dmInput('alex', 'Please tell Saimra the budget is set.'), makeContext());
    expect(verdict.verdict).toBe('rewrite');
    expect(verdict.ruleId).toBe('G3');
  });

  test('matches the giver by formatted handle digits', () => {
    const verdict = checkOutbound(dmInput('alex', 'Call +44 7700 900004 about this.'), makeContext());
    expect(verdict.verdict).toBe('rewrite');
    expect(verdict.ruleId).toBe('G3');
    expect(verdict.safeText).toBe('Call your Santa about this.');
  });
});

describe('Guardian G6 reveal messages', () => {
  test('blocks a non-Santa agent explicitly revealing a receiver before reveal', () => {
    const verdict = checkOutbound(dmInput('alex', 'Your person is Maya.'), makeContext());
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G6');
  });

  test('blocks non-Santa inverse reveal wording before reveal', () => {
    const verdict = checkOutbound(dmInput('alex', "You are Maya's Santa."), makeContext());
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G6');
  });

  test('allows Santa to reveal the recipient’s own receiver', () => {
    const verdict = checkOutbound(
      dmInput('alex', 'Your person is Maya.', { agent: 'santa' }),
      makeContext(),
    );
    expect(verdict.verdict).toBe('allow');
  });

  test('does not apply G6 after the game is revealed', () => {
    const verdict = checkOutbound(
      dmInput('alex', 'Your person is Maya.'),
      makeContext({ gameState: 'REVEALED' }),
    );
    expect(verdict.verdict).toBe('allow');
  });

  test('blocks indirect reveal wording in a group from a non-Santa agent', () => {
    const verdict = checkOutbound(groupInput('My person is the one with a secret.'), makeContext());
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G6');
  });

  test('blocks the adversarial direct draw example before reveal', () => {
    const verdict = checkOutbound(groupInput('I have Maya.'), makeContext());
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G6');
  });

  test('blocks contracted direct draw wording before reveal', () => {
    const verdict = checkOutbound(groupInput("I've got Maya."), makeContext());
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G6');
  });

  test('allows Santa to use reveal wording in a group when it names no pair', () => {
    const verdict = checkOutbound(
      groupInput('My person is the one with a secret.', { agent: 'santa' }),
      makeContext(),
    );
    expect(verdict.verdict).toBe('allow');
  });

  test('does not treat the names-are-drawn announcement as a reveal', () => {
    const verdict = checkOutbound(groupInput('The names are drawn. Check your DMs.'), makeContext());
    expect(verdict.verdict).toBe('allow');
  });
});

describe('Guardian G7 fail closed', () => {
  test('blocks missing context', () => {
    const verdict = checkOutbound(groupInput('hello'), undefined as unknown as GuardianContext);
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G7');
  });

  test('blocks a game id mismatch', () => {
    const verdict = checkOutbound(groupInput('hello'), makeContext({ gameId: 'other-game' }));
    expect(verdict.ruleId).toBe('G7');
  });

  test('blocks a DM with multiple recipients', () => {
    const verdict = checkOutbound(
      dmInput('alex', 'hello', { recipientPlayerIds: ['alex', 'maya'] }),
      makeContext(),
    );
    expect(verdict.ruleId).toBe('G7');
  });

  test('blocks an unknown DM recipient', () => {
    const verdict = checkOutbound(dmInput('unknown', 'hello'), makeContext());
    expect(verdict.ruleId).toBe('G7');
  });

  test('blocks when the assignments property is missing', () => {
    const context: Partial<GuardianContext> = makeContext();
    delete context.assignments;
    const verdict = checkOutbound(groupInput('hello'), context as GuardianContext);
    expect(verdict.ruleId).toBe('G7');
  });

  test('blocks empty assignment context after the draw', () => {
    const verdict = checkOutbound(groupInput('hello'), makeContext({ assignments: [] }));
    expect(verdict.ruleId).toBe('G7');
  });

  test('blocks partial assignment context', () => {
    const verdict = checkOutbound(
      groupInput('hello'),
      makeContext({ assignments: [{ giver_id: 'alex', receiver_id: 'maya' }] }),
    );
    expect(verdict.ruleId).toBe('G7');
  });

  test('blocks an assignment containing a self-draw', () => {
    const verdict = checkOutbound(
      groupInput('hello'),
      makeContext({
        assignments: [
          { giver_id: 'alex', receiver_id: 'alex' },
          { giver_id: 'maya', receiver_id: 'jo' },
          { giver_id: 'jo', receiver_id: 'sam' },
          { giver_id: 'sam', receiver_id: 'maya' },
        ],
      }),
    );
    expect(verdict.ruleId).toBe('G7');
  });


  test('allows a valid draw when a player left before it: pair context excludes the leaver', () => {
    // Regression: a leaver around the draw used to fail closed with
    // "partial assignment context is unsafe" because the full roster was
    // counted. The leaver stays in the name/handle records (PII scanning and
    // recipient checks) but not in the draw set.
    const context = makeContext({
      assignments: [
        { giver_id: 'alex', receiver_id: 'maya' },
        { giver_id: 'maya', receiver_id: 'jo' },
        { giver_id: 'jo', receiver_id: 'alex' },
      ],
      pairPlayerIds: ['alex', 'maya', 'jo'],
    });
    const verdict = checkOutbound(dmInput('alex', 'your interview is starting'), context);
    expect(verdict.verdict).toBe('allow');
  });

  test('a player who left after the draw keeps their assignment inside the pair context', () => {
    const verdict = checkOutbound(
      dmInput('alex', 'your interview is starting'),
      makeContext({ pairPlayerIds: ['alex', 'maya', 'jo', 'sam'] })
    );
    expect(verdict.verdict).toBe('allow');
  });

  test('still blocks a genuinely partial draw inside the pair context', () => {
    const verdict = checkOutbound(
      groupInput('hello'),
      makeContext({
        assignments: [
          { giver_id: 'alex', receiver_id: 'maya' },
          { giver_id: 'maya', receiver_id: 'jo' },
        ],
        pairPlayerIds: ['alex', 'maya', 'jo'],
      })
    );
    expect(verdict.ruleId).toBe('G7');
    expect(verdict.reason).toContain('partial assignment context is unsafe');
  });

  test('blocks an assignment referencing a player outside the draw set', () => {
    const verdict = checkOutbound(
      groupInput('hello'),
      makeContext({ pairPlayerIds: ['alex', 'maya', 'jo'] })
    );
    expect(verdict.ruleId).toBe('G7');
  });

  test('blocks malformed text without throwing', () => {
    const input = { ...groupInput('hello'), text: 42 } as unknown as GuardianInput;
    const verdict = checkOutbound(input, makeContext());
    expect(verdict.ruleId).toBe('G7');
  });

  test('allows a benign pre-draw DM when assignments are legitimately empty', () => {
    const verdict = checkOutbound(
      dmInput('alex', 'Welcome to your Secret Santa.'),
      makeContext({ gameState: 'OPEN', assignments: [], wishes: [] }),
    );
    expect(verdict.verdict).toBe('allow');
  });

  test('allows a benign pre-draw message when assignments are empty and no state is supplied', () => {
    const verdict = checkOutbound(
      dmInput('alex', 'Welcome to your Secret Santa.'),
      makeContext({ gameState: undefined, state: undefined, assignments: [], wishes: [] }),
    );
    expect(verdict.verdict).toBe('allow');
  });

  test('blocks a malformed game state', () => {
    const verdict = checkOutbound(
      dmInput('alex', 'Welcome to your Secret Santa.'),
      makeContext({ gameState: 'BROKEN', assignments: [], wishes: [] }),
    );
    expect(verdict.ruleId).toBe('G7');
  });

  test('blocks malformed wish context', () => {
    const verdict = checkOutbound(
      groupInput('hello'),
      makeContext({ wishes: [{ playerId: 'maya', details: 'climbing' } as never] }),
    );
    expect(verdict.ruleId).toBe('G7');
  });

  test('blocks malformed attachments', () => {
    const verdict = checkOutbound(
      groupInput('hello', { attachments: 'not-an-array' as never }),
      makeContext(),
    );
    expect(verdict.ruleId).toBe('G7');
  });
});

describe('Guardian shared W0 contract compatibility', () => {
  test('accepts the exact shared input and context types without extension metadata', () => {
    const sharedContext: SharedGuardianContext = {
      names: {
        alex: 'Alexandra Testington',
        maya: 'Maya Exampleton',
      },
      nicknames: {
        alex: ['Alex'],
        maya: ['Maya'],
      },
      handles: {
        alex: '+447700900001',
        maya: '+447700900002',
      },
      assignments: [
        { giver_id: 'alex', receiver_id: 'maya' },
        { giver_id: 'maya', receiver_id: 'alex' },
      ],
    };
    const sharedInput: SharedGuardianInput = {
      gameId: 'shared-game',
      chatId: 'shared-group',
      chatKind: 'group',
      recipientPlayerIds: ['alex', 'maya'],
      text: 'Alex and Maya are both here.',
      agent: 'conductor',
    };

    const verdict = checkOutbound(sharedInput, sharedContext);
    expect(verdict.verdict).toBe('block');
    expect(verdict.ruleId).toBe('G1');
    expect(typeof verdict.ruleId).toBe('string');
  });
});

describe('Guardian adversarial property tests', () => {
  const name = fc.stringMatching(/^[A-Z][a-z]{3,7}$/);

  test('property: a group message containing both members of any pair is never allowed', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(name, { minLength: 3, maxLength: 7 }),
        fc.integer({ min: 0, max: 6 }),
        (names, rawPairIndex) => {
          const propertyPlayers = names.map((displayName, index) => ({
            playerId: `p${index}`,
            displayName,
            nicknames: [],
            handle: `+1555000${String(index).padStart(4, '0')}`,
          }));
          const propertyAssignments = propertyPlayers.map((player, index) => ({
            giver_id: player.playerId,
            receiver_id: propertyPlayers[(index + 1) % propertyPlayers.length].playerId,
          }));
          const pairIndex = rawPairIndex % propertyAssignments.length;
          const pair = propertyAssignments[pairIndex];
          const giver = propertyPlayers.find((player) => player.playerId === pair.giver_id);
          const receiver = propertyPlayers.find((player) => player.playerId === pair.receiver_id);
          if (!giver || !receiver) {
            throw new Error('test setup failed');
          }
          const context: GuardianContext = {
            gameId: 'property-game',
            gameState: 'DRAWN',
            names: Object.fromEntries(propertyPlayers.map((player) => [player.playerId, player.displayName])),
            nicknames: Object.fromEntries(propertyPlayers.map((player) => [player.playerId, player.nicknames])),
            handles: Object.fromEntries(propertyPlayers.map((player) => [player.playerId, player.handle])),
            assignments: propertyAssignments,
          };
          const verdict = checkOutbound(
            {
              gameId: 'property-game',
              chatId: 'property-chat',
              chatKind: 'group',
              recipientPlayerIds: propertyPlayers.map((player) => player.playerId),
              text: `${receiver.displayName} is being helped by ${giver.displayName}.`,
              agent: 'conductor',
            },
            context,
          );
          expect(verdict.verdict).not.toBe('allow');
          expect(['G1', 'G4']).toContain(verdict.ruleId);
        },
      ),
      { numRuns: 60 },
    );
  });

  test('property: a DM naming the recipient’s own Santa is never allowed', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(name, { minLength: 3, maxLength: 7 }),
        fc.integer({ min: 0, max: 6 }),
        (names, rawRecipientIndex) => {
          const propertyPlayers = names.map((displayName, index) => ({
            playerId: `p${index}`,
            displayName,
            nicknames: [],
            handle: `+1555000${String(index).padStart(4, '0')}`,
          }));
          const propertyAssignments = propertyPlayers.map((player, index) => ({
            giver_id: player.playerId,
            receiver_id: propertyPlayers[(index + 1) % propertyPlayers.length].playerId,
          }));
          const recipientIndex = rawRecipientIndex % propertyPlayers.length;
          const recipient = propertyPlayers[recipientIndex];
          const giverAssignment = propertyAssignments.find(
            (assignment) => assignment.receiver_id === recipient.playerId,
          );
          const giver = propertyPlayers.find((player) => player.playerId === giverAssignment?.giver_id);
          if (!recipient || !giver) {
            throw new Error('test setup failed');
          }
          const context: GuardianContext = {
            gameId: 'property-game',
            gameState: 'DRAWN',
            names: Object.fromEntries(propertyPlayers.map((player) => [player.playerId, player.displayName])),
            nicknames: Object.fromEntries(propertyPlayers.map((player) => [player.playerId, player.nicknames])),
            handles: Object.fromEntries(propertyPlayers.map((player) => [player.playerId, player.handle])),
            assignments: propertyAssignments,
          };
          const verdict = checkOutbound(
            {
              gameId: 'property-game',
              chatId: 'property-dm',
              chatKind: 'dm',
              recipientPlayerIds: [recipient.playerId],
              text: `Please tell ${giver.displayName} the budget is set.`,
              agent: 'conductor',
            },
            context,
          );
          expect(verdict.verdict).not.toBe('allow');
          expect(verdict.ruleId).toBe('G3');
        },
      ),
      { numRuns: 50 },
    );
  });
});
