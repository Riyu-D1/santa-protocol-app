import { createHash, timingSafeEqual } from 'node:crypto';
import { checkOutbound, redact, type GuardianContext } from '../../../../lib/guardian';

export const runtime = 'nodejs';

const MOCK_LABEL = 'MOCK';

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status });
}

function tokenMatches(candidate: string, expected: string): boolean {
  const candidateHash = createHash('sha256').update(candidate).digest();
  const expectedHash = createHash('sha256').update(expected).digest();
  return timingSafeEqual(candidateHash, expectedHash);
}

function adminTokenFromRequest(request: Request): string {
  const authorisation = request.headers.get('authorization') ?? '';
  if (authorisation.toLowerCase().startsWith('bearer ')) {
    return authorisation.slice('bearer '.length).trim();
  }
  return request.headers.get('x-admin-token')?.trim() ?? '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mockContext(gameId: string): GuardianContext {
  return {
    gameId,
    gameState: 'DRAWN',
    players: [
      {
        playerId: 'mock-player-alex',
        displayName: 'Alex Testington',
        nicknames: ['Alex'],
        handle: '+15550001001',
      },
      {
        playerId: 'mock-player-maya',
        displayName: 'Maya Exampleton',
        nicknames: ['Maya'],
        handle: '+15550001002',
      },
      {
        playerId: 'mock-player-jo',
        displayName: 'Jo Sampleton',
        nicknames: ['Jo'],
        handle: '+15550001003',
      },
    ],
    assignments: [
      { giverId: 'mock-player-alex', receiverId: 'mock-player-maya' },
      { giverId: 'mock-player-maya', receiverId: 'mock-player-jo' },
      { giverId: 'mock-player-jo', receiverId: 'mock-player-alex' },
    ],
    wishes: [
      { playerId: 'mock-player-maya', details: ['climbing'] },
      { playerId: 'mock-player-jo', details: ['vinyl records'] },
    ],
  };
}

function contextFromBody(body: Record<string, unknown>, gameId: string): GuardianContext {
  if (isRecord(body.context)) {
    return { ...body.context, gameId } as GuardianContext;
  }
  return mockContext(gameId);
}

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

/**
 * MOCK demo route: deliberately constructs a leak and runs it through the
 * Guardian. It never calls Linq and never sends the text anywhere.
 */
export async function POST(request: Request): Promise<Response> {
  if (process.env.DEMO_MODE !== 'true') {
    return jsonResponse(404, { ok: false, error: 'Not found' });
  }

  const configuredToken = process.env.ADMIN_TOKEN;
  if (!configuredToken) {
    return jsonResponse(500, { ok: false, error: 'ADMIN_TOKEN is not configured' });
  }
  if (!tokenMatches(adminTokenFromRequest(request), configuredToken)) {
    return jsonResponse(401, { ok: false, error: 'Unauthorised' });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse(400, { ok: false, error: 'Invalid JSON body' });
  }
  if (!isRecord(body)) {
    return jsonResponse(400, { ok: false, error: 'Expected a JSON object body' });
  }

  const gameId = typeof body.gameId === 'string' && body.gameId.trim() ? body.gameId.trim() : 'mock-game';
  const context = contextFromBody(body, gameId);
  if (!Array.isArray(context.players) || !Array.isArray(context.assignments)) {
    return jsonResponse(400, { ok: false, error: 'Demo context must include players and assignments' });
  }
  const playersAreUsable = context.players.every(
    (player) =>
      player &&
      typeof player.playerId === 'string' &&
      player.playerId.length > 0 &&
      typeof player.displayName === 'string' &&
      player.displayName.trim().length > 0,
  );
  if (!playersAreUsable) {
    return jsonResponse(400, { ok: false, error: 'Demo players must include ids and display names' });
  }
  const assignment = context.assignments[0];
  if (!assignment) {
    return jsonResponse(400, { ok: false, error: 'Demo leak needs at least one assignment in context' });
  }

  const giver = context.players.find((player) => player.playerId === assignment.giverId);
  const receiver = context.players.find((player) => player.playerId === assignment.receiverId);
  if (!giver || !receiver) {
    return jsonResponse(400, { ok: false, error: 'Assignment context is inconsistent' });
  }

  const defaultLeak = `${firstName(receiver.displayName)}'s Santa is ${firstName(giver.displayName)}.`;
  const chatKind = body.chatKind === 'dm' ? 'dm' : 'group';
  const recipientPlayerIds =
    chatKind === 'dm' ? [receiver.playerId] : context.players.map((player) => player.playerId);
  const text = typeof body.text === 'string' && body.text.trim() ? body.text : defaultLeak;
  const agent = typeof body.agent === 'string' && body.agent.trim() ? body.agent : 'conductor';

  const verdict = checkOutbound(
    {
      gameId,
      chatId: `mock-chat-${gameId}`,
      chatKind,
      recipientPlayerIds,
      text,
      agent,
    },
    context,
  );

  return jsonResponse(200, {
    ok: true,
    demo: true,
    mock: true,
    label: MOCK_LABEL,
    note: 'MOCK demo only: no message was sent.',
    verdict,
    redactedText: redact(text, context),
  });
}
