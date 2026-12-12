/**
 * Load test: 1,000 simulated games of 5 players each through the fake provider.
 *
 * Scaffolding note: today this drives the in-memory harness in
 * tests/integration/harness.ts, so it measures harness processing latency per
 * inbound event, not production webhook latency. Once the real webhook
 * handler exists, point `inject()` at it (or at a locally running server) —
 * the reporting and stuck-game accounting stay the same. Numbers in
 * PROGRESS.md state plainly which target they were measured against.
 *
 * Usage: pnpm tsx scripts/load-test.ts [--games 1000] [--players 5]
 */

import { FakeProvider } from "../tests/integration/fake-provider";
import { GameHarness } from "../tests/integration/harness";

function arg(flag: string, fallback: number): number {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
}

const GAME_COUNT = arg("--games", 1000);
const PLAYERS_PER_GAME = arg("--players", 5);

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function main(): Promise<void> {
  const provider = new FakeProvider();
  const harness = new GameHarness(provider);
  const inject = (from: string, text: string, groupId?: string) =>
    provider.inject({ from, text, groupId }, (event) => harness.handleWebhook(event));

  const started = performance.now();
  let events = 0;

  for (let g = 0; g < GAME_COUNT; g++) {
    const host = `+1555${String(g * 10).padStart(6, "0")}`;
    await inject(host, "JOIN");
    events++;
    const game = [...harness.games.values()].at(-1);
    if (!game) throw new Error("game missing after host JOIN");
    const code = game.code;

    const phones = Array.from({ length: PLAYERS_PER_GAME - 1 }, (_, i) => `+1555${String(g * 10 + i + 1).padStart(6, "0")}`);
    // Players join concurrently, like real life.
    await Promise.all(phones.map((phone) => inject(phone, `JOIN ${code}`)));
    events += phones.length;

    for (const phone of [host, ...phones]) {
      await inject(phone, "2", game.groupId ?? undefined);
      events++;
    }
  }

  const elapsedMs = performance.now() - started;

  // Stuck games: anything not past MATCHED once every vote is in.
  const all = [...harness.games.values()];
  const stuck = all.filter((game) => !["MATCHED", "REMINDING", "DONE"].includes(game.state));
  const lat = [...provider.inboundLatencies].sort((a, b) => a - b);

  const report = {
    games: GAME_COUNT,
    playersPerGame: PLAYERS_PER_GAME,
    inboundEvents: events,
    elapsedMs: Math.round(elapsedMs),
    eventsPerSecond: Math.round(events / (elapsedMs / 1000)),
    webhookLatencyMs: {
      p50: Number(percentile(lat, 50).toFixed(3)),
      p95: Number(percentile(lat, 95).toFixed(3)),
      p99: Number(percentile(lat, 99).toFixed(3)),
      max: Number(lat[lat.length - 1].toFixed(3))
    },
    stuckGames: stuck.length,
    stuckGameCodes: stuck.slice(0, 10).map((game) => `${game.code}:${game.state}`),
    target: "in-memory harness (scaffolding) — rewire to the real webhook handler when it lands"
  };

  console.log(JSON.stringify(report, null, 2));
  if (stuck.length > 0) {
    console.error(`FAIL: ${stuck.length} stuck games`);
    process.exit(1);
  }
}

await main();
