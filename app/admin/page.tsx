import { cookies } from "next/headers";
import { loadEnv } from "@/lib/config/env";
import { ADMIN_COOKIE, sessionMatches } from "./auth";
import { AdminDashboard } from "./components/dashboard";
import { AdminGate } from "./components/gate";
import { readFlash, type AdminQuery } from "./flash";
import { loadAdminSnapshot } from "./stats";

export const dynamic = "force-dynamic";

export default async function AdminPage({ searchParams }: { searchParams: Promise<AdminQuery> }) {
  const query = await searchParams;
  const flash = readFlash(query);

  let demoMode = false;
  let configured = false;
  let token: string | undefined;
  try {
    const env = loadEnv();
    demoMode = env.DEMO_MODE;
    token = env.ADMIN_TOKEN;
    configured = Boolean(token);
  } catch {
    configured = false;
  }

  const jar = await cookies();
  const unlocked = sessionMatches(jar.get(ADMIN_COOKIE)?.value, token);
  if (!unlocked) return <AdminGate flash={flash} configured={configured} />;

  let snapshot = null;
  try {
    snapshot = await loadAdminSnapshot();
  } catch {
    snapshot = null;
  }

  return <AdminDashboard demoMode={demoMode} snapshot={snapshot} flash={flash} />;
}
