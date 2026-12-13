import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FakeDatabaseClient } from "../db/fake";
import { PostgresConversationStore } from "./postgres-store";
import type { EnginePlayer } from "./types";

function gameInput(id = randomUUID(), code = "ABC234") {
  return {
    id,
    code,
    name: "Secret Santa",
    hostHandle: "+15550000001",
    state: "OPEN" as const,
    budgetMinor: null,
    currency: "usd",
    exchangeDate: null,
    playerCap: 30,
    viewerTokenHash: null,
    showPairs: false,
    groupRef: null,
    drawAnnouncedAt: null,
    drawnAt: null,
    finishedAt: null,
    cancelledAt: null
  };
}

function playerInput(gameId: string, handle: string, name: string | null, isHost = false): Omit<EnginePlayer, "lastInteractionAt"> {
  return {
    id: randomUUID(),
    gameId,
    handle,
    dmChatId: null,
    name,
    state: "ACTIVE",
    isHost,
    nameSetAt: name ? "2026-12-12T00:00:00.000Z" : null,
    joinedAt: "2026-12-12T00:00:00.000Z",
    leftAt: null,
    remindedNoNameAt: null
  };
}

describe("PostgresConversationStore over FakeDatabaseClient", () => {
  it("persists games, players, wishes, routing, flags and opt-outs through database rows", async () => {
    const store = new PostgresConversationStore(new FakeDatabaseClient());
    const game = await store.createGame(gameInput());
    const host = await store.createPlayer(playerInput(game.id, "+15550000001", null, true));

    expect((await store.findGameByCode("ABC234"))?.id).toBe(game.id);
    expect((await store.findPlayer(game.id, "+15550000001"))?.id).toBe(host.id);
    expect((await store.listMemberships("+15550000001"))[0].player.isHost).toBe(true);

    await store.appendWishlist(host.id, "a red scarf");
    expect(await store.listWishlist(host.id)).toEqual(["a red scarf"]);
    await store.clearWishlist(host.id);
    expect(await store.listWishlist(host.id)).toEqual([]);

    await store.setPendingRoute(host.handle, game.id);
    expect(await store.getPendingRoute(host.handle)).toBe(game.id);
    await store.clearPendingRoute(host.handle);
    expect(await store.getPendingRoute(host.handle)).toBeNull();

    await store.setGameFlag(game.id, "host-onboarding-sent", "sent");
    expect(await store.getGameFlag(game.id, "host-onboarding-sent")).toBe("sent");

    expect(await store.isOptedOut(host.handle)).toBe(false);
    await store.optOut(host.handle);
    expect(await store.isOptedOut(host.handle)).toBe(true);
    await store.optIn(host.handle);
    expect(await store.isOptedOut(host.handle)).toBe(false);
  });

  it("performs one conditional draw and reopens only before announcement", async () => {
    const store = new PostgresConversationStore(new FakeDatabaseClient());
    const game = await store.createGame(gameInput());
    const host = await store.createPlayer(playerInput(game.id, "+15550000001", "Ada", true));
    const guestA = await store.createPlayer(playerInput(game.id, "+15550000002", "Bea"));
    const guestB = await store.createPlayer(playerInput(game.id, "+15550000003", "Cal"));
    const drawnAt = "2026-12-12T12:00:00.000Z";
    const assignments = [
      { gameId: game.id, giverId: host.id, receiverId: guestA.id, seed: "s1" },
      { gameId: game.id, giverId: guestA.id, receiverId: guestB.id, seed: "s1" },
      { gameId: game.id, giverId: guestB.id, receiverId: host.id, seed: "s1" }
    ];

    const drawn = await store.performDraw(game.id, assignments, drawnAt);
    expect(drawn?.state).toBe("DRAWN");
    expect(await store.performDraw(game.id, assignments, drawnAt)).toBeNull();
    expect(await store.listAssignments(game.id)).toHaveLength(3);

    const announced = await store.updateGame(game.id, { drawAnnouncedAt: drawnAt });
    expect(announced?.drawAnnouncedAt).toBe(drawnAt);
    expect(await store.reopenDraw(game.id)).toBeNull();

    await store.updateGame(game.id, { drawAnnouncedAt: null });
    const reopened = await store.reopenDraw(game.id);
    expect(reopened?.state).toBe("OPEN");
    expect(await store.listAssignments(game.id)).toEqual([]);
  });

  it("uses conditional state transitions and DELETE ME leaves only a suppressed tombstone", async () => {
    const store = new PostgresConversationStore(new FakeDatabaseClient());
    const game = await store.createGame(gameInput());
    const host = await store.createPlayer(playerInput(game.id, "+15550000001", "Ada", true));

    expect(await store.transitionGame(game.id, "DRAWN", "FINISHED")).toBeNull();
    expect((await store.transitionGame(game.id, "OPEN", "CANCELLED", { cancelledAt: "2026-12-12T13:00:00.000Z" }))?.state).toBe("CANCELLED");

    await store.updatePlayer(host.id, { state: "LEFT", leftAt: "2026-12-12T13:00:00.000Z" });
    await store.appendWishlist(host.id, "personal wish");
    await store.deleteHandleData(host.handle);

    const deleted = await store.getPlayer(host.id);
    expect(deleted?.handle).toBe(`deleted:${host.id}`);
    expect(deleted?.name).toBe("deleted");
    expect(await store.isOptedOut("+15550000001")).toBe(true);
    expect(await store.listWishlist(host.id)).toEqual([]);
  });
});

describe("engine_list_memberships RPC mapping", () => {
  it("uses joined player/game rows when the database RPC is available", async () => {
    class RpcClient extends FakeDatabaseClient {
      override async rpc(fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
        expect(fn).toBe("engine_list_memberships");
        const players = await this.selectMany("players", {
          filters: [{ column: "handle_normalised", operator: "eq", value: args.p_handle_normalised as string }]
        }) as Array<Record<string, unknown> & { game_id: string }>;
        const output = [];
        for (const player of players) {
          const game = await this.selectById("games", player.game_id);
          if (game) output.push({ player_row: player, game_row: game });
        }
        return output;
      }
    }
    const client = new RpcClient();
    const store = new PostgresConversationStore(client);
    const game = await store.createGame(gameInput());
    const host = await store.createPlayer(playerInput(game.id, "+15550000001", "Ada", true));
    const memberships = await store.listMemberships("+15550000001");
    expect(memberships).toHaveLength(1);
    expect(memberships[0]).toMatchObject({ game: { id: game.id }, player: { id: host.id, isHost: true } });
  });
});
