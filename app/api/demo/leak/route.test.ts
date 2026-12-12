import { afterEach, describe, expect, test, vi } from 'vitest';
import { POST } from './route';

function demoRequest(body: unknown, token = 'test-admin-token'): Request {
  return new Request('https://example.test/api/demo/leak', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /api/demo/leak', () => {
  test('returns 404 when demo mode is disabled', async () => {
    vi.stubEnv('DEMO_MODE', 'false');
    vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');
    const response = await POST(demoRequest({ gameId: 'mock-game' }));
    expect(response.status).toBe(404);
  });

  test('returns 401 for a wrong admin token', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');
    const response = await POST(demoRequest({ gameId: 'mock-game' }, 'wrong'));
    expect(response.status).toBe(401);
  });

  test('returns 500 without configured ADMIN_TOKEN', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    vi.stubEnv('ADMIN_TOKEN', '');
    const response = await POST(demoRequest({ gameId: 'mock-game' }));
    expect(response.status).toBe(500);
  });

  test('returns a blocked Guardian verdict for the built-in MOCK leak', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');
    const response = await POST(demoRequest({ gameId: 'mock-game' }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.mock).toBe(true);
    expect(body.label).toBe('MOCK');
    expect(body.verdict.verdict).toBe('block');
    expect(body.verdict.ruleId).toBe('G1');
    expect(body.redactedText).not.toContain('Maya');
    expect(body.redactedText).not.toContain('Alex');
    expect(body.note).toContain('no message was sent');
  });

  test('returns 400 for malformed supplied context', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');
    const response = await POST(demoRequest({ gameId: 'mock-game', context: { players: 'bad' } }));
    expect(response.status).toBe(400);
  });

  test('returns 400 when supplied players lack usable names', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');
    const response = await POST(
      demoRequest({
        gameId: 'mock-game',
        context: {
          players: [{ playerId: 'p1', displayName: 42 }],
          assignments: [{ giverId: 'p1', receiverId: 'p2' }],
        },
      }),
    );
    expect(response.status).toBe(400);
  });

  test('returns 400 for invalid JSON', async () => {
    vi.stubEnv('DEMO_MODE', 'true');
    vi.stubEnv('ADMIN_TOKEN', 'test-admin-token');
    const request = new Request('https://example.test/api/demo/leak', {
      method: 'POST',
      headers: { authorization: 'Bearer test-admin-token' },
      body: '{not-json',
    });
    const response = await POST(request);
    expect(response.status).toBe(400);
  });
});
