import { NextResponse } from "next/server";
import { z } from "zod";
import { handleEvent } from "@/lib/agents/conductor";
import { reveal } from "@/lib/agents/santa";
import { assignments, games, players } from "@/lib/db";
import { gameStateSchema, type GameState } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    gameId: z.string().uuid().optional(),
    code: z.string().min(1).optional(),
    state: gameStateSchema.optional()
  })
  .refine((body) => body.gameId || body.code, { message: "gameId or code is required" });

const stateOrder: GameState[] = [
  "DRAFT",
  "OPEN",
  "POLLING",
  "LOCKED",
  "DRAWN",
  "INTERVIEWING",
  "COLLECTING",
  "READY",
  "REVEALED",
  "CLOSED"
];

function authorised(request: Request): boolean {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return false;
  return (
    request.headers.get("authorization") === `Bearer ${token}` ||
    request.headers.get("x-admin-token") === token
  );
}

export async function POST(request: Request) {
  if (process.env.DEMO_MODE !== "true") return NextResponse.json({ ok: false, error: "demo_mode_disabled" }, { status: 403 });
  if (!authorised(request)) return NextResponse.json({ ok: false, error: "unauthorised" }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });

  const game = parsed.data.gameId
    ? await games.getById(parsed.data.gameId)
    : await games.getByCode(parsed.data.code ?? "");
  if (!game) return NextResponse.json({ ok: false, error: "game_not_found" }, { status: 404 });

  const currentIndex = stateOrder.indexOf(game.state);
  const target = parsed.data.state ?? stateOrder[Math.min(currentIndex + 1, stateOrder.length - 1)];
  const targetIndex = stateOrder.indexOf(target);
  if (targetIndex <= currentIndex) {
    return NextResponse.json({ ok: true, gameId: game.id, state: game.state, unchanged: true });
  }

  if (target === "LOCKED") {
    await games.update(game.id, { state: "LOCKED" });
    const activePlayers = (await players.listByGame(game.id)).filter((player) => player.state !== "LEFT");
    // The demo stepper must be able to walk even an empty labelled DEMO game
    // through every state. A real game with fewer than three active players is
    // closed by the conductor, so only fire the lock event when a real draw
    // could happen; otherwise this remains a state-marker step just like the
    // empty-game reveal branch below.
    if (activePlayers.length >= 3) await handleEvent({ type: "game.locked", game_id: game.id });
  } else if (target === "REVEALED") {
    const gameAssignments = await assignments.listByGame(game.id);
    if (!game.group_chat_id || gameAssignments.length === 0) {
      // An empty demo game has nobody to reveal to: stepping it forward only
      // moves the state marker, which is honest because every demo game is
      // labelled DEMO and no messages exist to send. The real reveal engine
      // still runs unchanged for any game with a group chat and a draw.
      await games.update(game.id, { state: "REVEALED" });
      const stepped = await games.getById(game.id);
      return NextResponse.json({ ok: true, gameId: game.id, state: stepped?.state ?? "REVEALED", mock: true });
    }
    await games.update(game.id, { state: "READY" });
    await reveal(game.id);
  } else {
    await games.update(game.id, { state: target });
    if (target === "DRAWN") await handleEvent({ type: "game.drawn", game_id: game.id });
  }

  const updated = await games.getById(game.id);
  return NextResponse.json({ ok: true, gameId: game.id, state: updated?.state ?? target });
}
