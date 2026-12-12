import { describe, expect, it } from "vitest";
import type { DatabaseClient } from "@/lib/db";
import type { Message } from "@/lib/types";
import { GET, readTurns, redactContactDetails } from "./route";

function message(overrides: Partial<Message>): Message {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    game_id: "00000000-0000-4000-8000-0000000000a1",
    player_id: null,
    chat_id: "chat-1",
    direction: "in",
    linq_message_id: null,
    kind: "text",
    body_redacted: "hello",
    agent: "system",
    guardian_verdict: "na",
    created_at: "2026-12-12T10:00:00.000Z",
    updated_at: "2026-12-12T10:00:00.000Z",
    ...overrides
  };
}

function client(rows: Message[], calls: Array<{ limit?: number }>): DatabaseClient {
  return {
    async insert() {
      throw new Error("writes are forbidden");
    },
    async insertMany() {
      throw new Error("writes are forbidden");
    },
    async selectById() {
      return null;
    },
    async selectOneBy() {
      return null;
    },
    async selectMany(table, options) {
      expect(table).toBe("messages");
      calls.push({ limit: options?.limit });
      return rows;
    },
    async updateById() {
      throw new Error("writes are forbidden");
    },
    async updateByColumn() {
      throw new Error("writes are forbidden");
    },
    async count() {
      return 0;
    }
  };
}

describe("GET /api/turns helpers", () => {
  it("asks for the five newest turns and returns no handle fields", async () => {
    const calls: Array<{ limit?: number }> = [];
    const rows = [
      message({ body_redacted: "Call me on +1 (555) 010-2299 or a.person@example.com" }),
      message({ id: "00000000-0000-4000-8000-000000000002", direction: "out", body_redacted: "Ready" })
    ];

    const turns = await readTurns(client(rows, calls));

    expect(calls).toEqual([{ limit: 5 }]);
    expect(turns).toHaveLength(2);
    expect(turns[0]).not.toHaveProperty("player_id");
    expect(turns[0]).not.toHaveProperty("chat_id");
    expect(JSON.stringify(turns)).not.toContain("+1 (555) 010-2299");
    expect(JSON.stringify(turns)).not.toContain("5550102299");
    expect(JSON.stringify(turns)).not.toContain("a.person@example.com");
    expect(turns[0].body).toContain("[redacted-phone]");
    expect(turns[0].body).toContain("[redacted-email]");
  });

  it("regex-redacts common phone and email shapes inside arbitrary text", () => {
    const redacted = redactContactDetails("+447700900123 test@example.co.uk 555-010-2233");
    expect(redacted).not.toContain("+447700900123");
    expect(redacted).not.toContain("test@example.co.uk");
    expect(redacted).not.toContain("555-010-2233");
  });
});

describe("GET /api/turns", () => {
  it("is public and fails closed without exposing database details", async () => {
    const response = await GET();
    expect([200, 503]).toContain(response.status);
    const body = await response.json();
    expect(JSON.stringify(body)).not.toMatch(/SUPABASE|SERVICE_ROLE|password|token/i);
  });
});
