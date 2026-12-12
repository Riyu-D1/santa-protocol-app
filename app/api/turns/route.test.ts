import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseClient, SelectManyOptions } from "@/lib/db/client";
import type { Message } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  getDatabaseClient: vi.fn()
}));

vi.mock("@/lib/db/client", () => ({
  getDatabaseClient: mocks.getDatabaseClient
}));

import { GET, readTurns, redactContactDetails } from "./route";

function uuid(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
}

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: uuid(1),
    game_id: uuid(101),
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

type SelectManyCall = {
  table: string;
  options?: SelectManyOptions;
};

function client(rows: unknown[], calls: SelectManyCall[] = []): DatabaseClient {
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
      calls.push({ table, options });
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

beforeEach(() => {
  mocks.getDatabaseClient.mockReset();
});

describe("redactContactDetails", () => {
  it.each([
    ["E.164", "call +447700900123 now", "call [redacted-phone] now"],
    ["formatted international", "call +1 (555) 010-2299 now", "call [redacted-phone] now"],
    ["parenthesised local", "call (555) 010-2299 now", "call [redacted-phone] now"],
    ["hyphenated local", "call 555-010-2299 now", "call [redacted-phone] now"],
    ["spaced UK", "call 07700 900123 now", "call [redacted-phone] now"],
    ["seven-digit local", "call 5550102 now", "call [redacted-phone] now"]
  ])("redacts %s phone numbers inside text", (_label, input, expected) => {
    expect(redactContactDetails(input)).toBe(expected);
  });

  it.each([
    ["standard", "write first.last@example.com now", "write [redacted-email] now"],
    ["tagged subdomain", "write first.last+tag@mail.example.co.uk now", "write [redacted-email] now"],
    ["uppercase", "write TEAM@EXAMPLE.COM now", "write [redacted-email] now"]
  ])("redacts %s email addresses inside text", (_label, input, expected) => {
    expect(redactContactDetails(input)).toBe(expected);
  });

  it("redacts repeated contact details throughout one message", () => {
    const redacted = redactContactDetails(
      "a@example.com +447700900123; b.test+1@example.co.uk (555) 010-2299"
    );
    expect(redacted).toBe(
      "[redacted-email] [redacted-phone]; [redacted-email] [redacted-phone]"
    );
  });
});

describe("readTurns", () => {
  it("asks the database for the five newest turns and caps the result at five", async () => {
    const rows = Array.from({ length: 6 }, (_, index) =>
      message({
        id: uuid(index + 1),
        direction: index % 2 === 0 ? "in" : "out",
        created_at: `2026-12-12T10:0${index}:00.000Z`
      })
    );
    const calls: SelectManyCall[] = [];

    const turns = await readTurns(client(rows, calls));

    expect(calls).toEqual([
      {
        table: "messages",
        options: {
          orderBy: { column: "created_at", ascending: false },
          limit: 5
        }
      }
    ]);
    expect(turns).toHaveLength(5);
    expect(turns.map((turn) => turn.id)).toEqual(rows.slice(0, 5).map((row) => row.id));
  });

  it("omits structural handle/contact fields and redacts contacts in the body", async () => {
    const row = {
      ...message({
        chat_id: "+447700900111",
        linq_message_id: "player@example.com",
        body_redacted: "Reach me at +1 (555) 010-2299 or a.person@example.com"
      }),
      handle: "+447700900111",
      playerHandle: "07700 900123",
      sender: "a.person@example.com"
    };

    const turns = await readTurns(client([row]));

    expect(Object.keys(turns[0]).sort()).toEqual(
      ["id", "direction", "kind", "agent", "body", "createdAt"].sort()
    );
    expect(turns[0].body).toBe("Reach me at [redacted-phone] or [redacted-email]");
    const json = JSON.stringify(turns);
    for (const secret of [
      "+447700900111",
      "447700900111",
      "+1 (555) 010-2299",
      "15550102299",
      "07700 900123",
      "player@example.com",
      "a.person@example.com"
    ]) {
      expect(json).not.toContain(secret);
    }
    expect(json).not.toMatch(/handle|player_id|chat_id|linq_message_id/i);
  });
});

describe("GET /api/turns", () => {
  it("is public and returns redacted turns without raw phone numbers or emails", async () => {
    const rows = [
      message({
        chat_id: "+447700900123",
        body_redacted: "Email first.last@example.com or call +447700900123"
      })
    ];
    mocks.getDatabaseClient.mockReturnValue(client(rows));

    const response = await GET();

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.turns).toHaveLength(1);
    expect(body.turns[0].body).toBe("Email [redacted-email] or call [redacted-phone]");
    const json = JSON.stringify(body);
    expect(json).not.toContain("+447700900123");
    expect(json).not.toContain("447700900123");
    expect(json).not.toContain("first.last@example.com");
  });

  it("returns an empty 503 payload when the database or env is unavailable", async () => {
    mocks.getDatabaseClient.mockImplementation(() => {
      throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY");
    });

    const response = await GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ turns: [], error: "database_unavailable" });
  });

  it("fails closed rather than exposing malformed rows", async () => {
    mocks.getDatabaseClient.mockReturnValue(client([{ unexpected: "row" }]));

    const response = await GET();

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual({ turns: [], error: "database_unavailable" });
    expect(JSON.stringify(body)).not.toMatch(/SUPABASE|SERVICE_ROLE|password|token/i);
  });
});
