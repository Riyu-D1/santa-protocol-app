import { describe, expect, it, vi } from "vitest";
import { assignments, games, players } from "../../db";
import { MockMemoryDatabaseClient } from "../../linq/testing/memory-db";
import type { OutboundIntent } from "../../types";
import { copy } from "../conductor/copy";
import { reveal } from "./index";

describe("[MOCK] Santa reveal ordering", () => {
  it("teases, reveals to each giver in DM, then sends group confetti and share DMs", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create(
      {
        code: "SANTA",
        name: "MOCK santa",
        state: "READY",
        group_chat_id: "group-chat-1",
        ref_code: "0123456789abcdef0123456789abcdef"
      },
      db
    );
    const santaPlayers = [];
    for (let index = 0; index < 3; index += 1) {
      santaPlayers.push(
        await players.create(
          {
            game_id: game.id,
            handle: `+1555000000${index}`,
            display_name: ["Alice", "Bob", "Carol"][index],
            dm_chat_id: `dm-${index}`,
            state: "PAID",
            joined_via: "manual"
          },
          db
        )
      );
    }
    for (let index = 0; index < 3; index += 1) {
      await assignments.create(
        {
          game_id: game.id,
          giver_id: santaPlayers[index].id,
          receiver_id: santaPlayers[(index + 1) % 3].id,
          seed: "mock-seed"
        },
        db
      );
    }

    const sent: OutboundIntent[] = [];
    const send = vi.fn(async (intent: OutboundIntent) => {
      sent.push(intent);
      return { status: "sent" as const, messageId: `message-${sent.length}` };
    });

    await reveal(game.id, { db, send, appUrl: "https://santa.example.test" });

    expect(sent).toHaveLength(8);
    expect(sent[0]).toMatchObject({ chatId: "group-chat-1", agent: "santa" });
    expect(sent[0].parts).toEqual([{ type: "text", value: copy.santaTease }]);
    expect(sent.slice(1, 4).every((intent) => String(intent.chatId).startsWith("dm-"))).toBe(true);
    expect(sent[4]).toMatchObject({
      chatId: "group-chat-1",
      effect: { name: "confetti", type: "screen" },
      agent: "santa"
    });
    expect(sent.slice(5).every((intent) => String(intent.parts?.[0]?.value).includes("/?ref=0123456789abcdef"))).toBe(true);
    expect(db.rows("games")[0].state).toBe("REVEALED");
    expect(db.rows("players").every((player) => player.state === "REVEALED")).toBe(true);
  });
});
