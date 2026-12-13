import { jobs, outbox, type DatabaseClient } from "./db";
import { finalMessagingProviderName } from "./messaging/registry";

export interface ComponentHealth {
  ok: boolean;
  detail?: string;
}

export interface HealthReport {
  ok: boolean;
  components: {
    database: ComponentHealth;
    queue: ComponentHealth;
    provider: ComponentHealth;
  };
  gitSha: string;
  rehearsal: boolean;
}

export interface HealthDependencies {
  db?: DatabaseClient;
  env?: NodeJS.ProcessEnv;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

export async function checkHealth(deps: HealthDependencies = {}): Promise<HealthReport> {
  const env = deps.env ?? process.env;
  let database: ComponentHealth;
  let queue: ComponentHealth;

  if (!deps.db) {
    // No database available (e.g. unit tests without a client): report the
    // component honestly instead of pretending.
    database = { ok: false, detail: "no_client" };
    queue = { ok: false, detail: "no_client" };
  } else {
    try {
      await deps.db.count("games", []);
      database = { ok: true };
    } catch (error) {
      database = { ok: false, detail: errorName(error) };
    }
    try {
      const [deadJobs, deadOutbox] = await Promise.all([
        jobs.countByStatus("dead", deps.db),
        outbox.countByStatus("dead", deps.db)
      ]);
      // Dead letters mean a message needed a human; surface them in the detail
      // but keep the component ok while the queue itself is drainable.
      queue = {
        ok: true,
        detail: deadJobs + deadOutbox > 0 ? `dead_letters jobs=${deadJobs} outbox=${deadOutbox}` : undefined
      };
    } catch (error) {
      queue = { ok: false, detail: errorName(error) };
    }
  }

  // A health check must not place a billable/slow provider call; configuration
  // presence is the right depth here. It also must not leak which secret names
  // are absent on a public route, so the detail is only the selected provider.
  let selected = "invalid";
  let provider: ComponentHealth;
  try {
    selected = finalMessagingProviderName(env);
    const configured =
      selected === "fake" || selected === "console"
        ? true
        : selected === "twilio"
          ? Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && (env.TWILIO_FROM_NUMBER || env.TWILIO_FROM_NUMBERS))
          : Boolean(env.LINQ_API_KEY && env.LINQ_WEBHOOK_SECRET && (env.LINQ_FROM_NUMBER || env.LINQ_FROM_NUMBERS));
    provider = configured ? { ok: true, detail: selected } : { ok: false, detail: `${selected}_not_configured` };
  } catch {
    provider = { ok: false, detail: "provider_not_configured" };
  }

  return {
    ok: database.ok && queue.ok && provider.ok,
    components: { database, queue, provider },
    gitSha: env.VERCEL_GIT_COMMIT_SHA ?? env.GIT_SHA ?? "local",
    rehearsal: selected === "fake" || env.LINQ_REHEARSAL === "true"
  };
}
