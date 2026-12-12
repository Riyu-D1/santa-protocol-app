import { games, polls } from "../db";
import { closePoll, startPollingIfReady } from "../agents/conductor";
import { registerJobHandler } from "./index";

/**
 * Job handlers for the reliability queue. Importing this module registers
 * every handler; cron and webhook entrypoints import it for the side effect.
 *
 * Handlers are idempotent: the queue is at-least-once and a job row can be
 * retried after its work already happened.
 */

registerJobHandler("game.autostart", async (payload, { db }) => {
  const gameId = typeof payload.game_id === "string" ? payload.game_id : null;
  if (!gameId) throw new Error("game.autostart missing game_id");
  const game = await games.getById(gameId, db);
  if (!game || game.state !== "OPEN") return;
  await startPollingIfReady(game, { db });
});

registerJobHandler("poll.close", async (payload, { db }) => {
  const gameId = typeof payload.game_id === "string" ? payload.game_id : null;
  const pollId = typeof payload.poll_id === "string" ? payload.poll_id : null;
  if (!gameId || !pollId) throw new Error("poll.close missing ids");
  const [game, poll] = await Promise.all([games.getById(gameId, db), polls.getById(pollId, db)]);
  if (!game || !poll || poll.game_id !== gameId) return;
  if (game.state !== "POLLING" || poll.result_option_id) return;
  // The job is scheduled at closes_at, so the deadline has passed when it runs.
  await closePoll(game, poll, { db });
});
