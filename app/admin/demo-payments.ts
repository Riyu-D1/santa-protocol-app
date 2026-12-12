import { loadEnv, type EnvSource } from "@/lib/config/env";
import { games, payments } from "@/lib/db";
import type { DatabaseClient } from "@/lib/db/client";
import { DemoControlError } from "@/app/api/demo/start/create-demo-game";

export async function markDemoPaymentsPaid(
  gameId: string,
  options: { client?: DatabaseClient; envSource?: EnvSource } = {}
): Promise<{ ok: true; label: "MOCK"; marked: number; code: string } | { ok: false; error: DemoControlError["code"] }> {
  const env = loadEnv(options.envSource);
  if (!env.DEMO_MODE) return { ok: false, error: "demo-off" };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(gameId)) {
    return { ok: false, error: "bad-id" };
  }

  const game = await games.getById(gameId, options.client);
  if (!game) return { ok: false, error: "missing" };
  if (!game.is_demo) return { ok: false, error: "not-demo" };

  const rows = await payments.listByGame(game.id, options.client);
  const paidAt = new Date().toISOString();
  let marked = 0;
  for (const payment of rows) {
    if (payment.status !== "requested") continue;
    const updated = await payments.update(payment.id, { status: "succeeded", paid_at: paidAt }, options.client);
    if (updated?.status === "succeeded") marked += 1;
  }

  return { ok: true, label: "MOCK", marked, code: game.code };
}
