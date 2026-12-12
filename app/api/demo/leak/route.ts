import { createHash, timingSafeEqual } from 'node:crypto';
import { checkOutbound, redact, type GuardianContext } from '../../../../lib/guardian';
import { agentNames, type AgentName } from '../../../../lib/types';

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
    names: {
      'mock-player-alex': 'Alex Testington',
      'mock-player-maya': 'Maya Exampleton',
      'mock-player-jo': 'Jo Sampleton',
    },
    nicknames: {
      'mock-player-alex': ['Alex'],
      'mock-player-maya': ['Maya'],
      'mock-player-jo': ['Jo'],
    },
    handles: {
      'mock-player-alex': '+15550001001',
      'mock-player-maya': '+15550001002',
      'mock-player-jo': '+15550001003',
    },
    assignments: [
      { giver_id: 'mock-player-alex', receiver_id: 'mock-player-maya' },
      { giver_id: 'mock-player-maya', receiver_id: 'mock-player-jo' },
      { giver_id: 'mock-player-jo', receiver_id: 'mock-player-alex' },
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

function parseAgent(value: unknown): AgentName | null {
  if (value === undefined) {
    return 'conductor';
  }
  return typeof value === 'string' && (agentNames as readonly string[]).includes(value)
    ? (value as AgentName)
    : null;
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
  if (
    !isRecord(context.names) ||
    !isRecord(context.nicknames) ||
    !isRecord(context.handles) ||
    !Array.isArray(context.assignments)
  ) {
    return jsonResponse(400, { ok: false, error: 'Demo context must include names, nicknames, handles and assignments' });
  }
  const playersAreUsable = Object.values(context.names).every(
    (displayName) => typeof displayName === 'string' && displayName.trim().length > 0,
  );
  if (!playersAreUsable || Object.keys(context.names).length === 0) {
    return jsonResponse(400, { ok: false, error: 'Demo players must include ids and display names' });
  }
  const assignment = context.assignments[0];
  if (!assignment) {
    return jsonResponse(400, { ok: false, error: 'Demo leak needs at least one assignment in context' });
  }

  const giverName = context.names[assignment.giver_id];
  const receiverName = context.names[assignment.receiver_id];
  if (!giverName || !receiverName) {
    return jsonResponse(400, { ok: false, error: 'Assignment context is inconsistent' });
  }

  const defaultLeak = `${firstName(receiverName)}'s Santa is ${firstName(giverName)}.`;
  const chatKind = body.chatKind === 'dm' ? 'dm' : 'group';
  const recipientPlayerIds =
    chatKind === 'dm' ? [assignment.receiver_id] : Object.keys(context.names);
  const text = typeof body.text === 'string' && body.text.trim() ? body.text : defaultLeak;
  const agent = parseAgent(body.agent);
  if (!agent) {
    return jsonResponse(400, { ok: false, error: 'Unknown agent name' });
  }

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
