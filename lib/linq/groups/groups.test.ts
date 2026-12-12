import { describe, expect, it, vi } from "vitest";
import { games, players } from "../../db";
import { MockMemoryDatabaseClient } from "../testing/memory-db";
import type { LinqClient } from "../client";
import { createGameChat } from "./index";

describe("[MOCK] createGameChat", () => {
  it("creates and names a link-free group only after every player has an inbound DM chat", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "GRP", name: "MOCK group", state: "OPEN" }, db);
    const gamePlayers = [];
    for (let index = 0; index < 3; index += 1) {
      gamePlayers.push(
        await players.create(
          {
            game_id: game.id,
            handle: `+1555000000${index}`,
            display_name: `Mock Player ${index}`,
            dm_chat_id: `dm-${index}`,
            state: "CONSENTED",
            joined_via: "manual"
          },
          db
        )
      );
    }
    const createChat = vi.fn(async (_input: Parameters<LinqClient["createChat"]>[0]) => {
      void _input;
      return { chatId: "group-chat-1", messageId: "opening-message" };
    });
    const updateChat = vi.fn(async (_chatId: string, _input: { display_name?: string }) => {
      void _chatId;
      void _input;
    });

    const chatId = await createGameChat(
      game.id,
      gamePlayers.map((player) => player.id),
      "Crew assembled. Budget poll is next; text STOP to leave.",
      { db, linq: { createChat, updateChat }, fromNumber: "+15550009999" }
    );
    const repeat = await createGameChat(
      game.id,
      gamePlayers.map((player) => player.id),
      "Crew assembled. Budget poll is next; text STOP to leave.",
      { db, linq: { createChat, updateChat }, fromNumber: "+15550009999" }
    );

    expect(chatId).toBe("group-chat-1");
    expect(repeat).toBe("group-chat-1");
    expect(createChat).toHaveBeenCalledTimes(1);
    const createInput = createChat.mock.calls[0][0];
    expect(createInput.to).toEqual(gamePlayers.map((player) => player.handle));
    expect(createInput.message.effect).toBeUndefined();
    expect(String(createInput.message.parts?.[0]?.value)).not.toContain("http");
    expect(createInput.message.idempotency_key).toBe(`game:${game.id}:conductor:group-open`);
    expect(updateChat).toHaveBeenCalledWith("group-chat-1", { display_name: "Santa Protocol GRP" });
    expect(db.rows("games")[0].group_chat_id).toBe("group-chat-1");
  });

  it("refuses links in the first message and refuses participants who have not texted first", async () => {
    const db = new MockMemoryDatabaseClient();
    const game = await games.create({ code: "GRP2", name: "MOCK group", state: "OPEN" }, db);
    const player = await players.create(
      {
        game_id: game.id,
        handle: "+15550000000",
        display_name: "Mock Player",
        state: "JOINED",
        joined_via: "manual"
      },
      db
    );
    const linq = { createChat: vi.fn(), updateChat: vi.fn() };

    await expect(
      createGameChat(game.id, [player.id], "https://example.com", { db, linq, fromNumber: "+15550009999" })
    ).rejects.toThrow("must not contain links");
    await expect(
      createGameChat(game.id, [player.id], "Crew assembled.", { db, linq, fromNumber: "+15550009999" })
    ).rejects.toThrow("must have texted the line first");
    expect(linq.createChat).not.toHaveBeenCalled();
  });
});
