export interface LuxorCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface LuxorSearchSession {
  id: string;
  writeFile(path: string, contents: string): Promise<void>;
  exec(command: string, args: string[], timeoutMs: number): Promise<LuxorCommandResult>;
  readFile(path: string): Promise<string>;
  terminate(): Promise<void>;
}

export interface LuxorCreateInput {
  cpuCores: number;
  memoryMb: number;
  allowOutbound: boolean;
  maxDurationMs: number;
  metadata: Record<string, string>;
}

export interface LuxorSearchClient {
  create(input: LuxorCreateInput): Promise<LuxorSearchSession>;
}

export const LUXOR_CREATE_INPUT: LuxorCreateInput = {
  cpuCores: 2,
  memoryMb: 4096,
  allowOutbound: true,
  maxDurationMs: 90_000,
  metadata: { app: "santa-protocol" }
};

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  return "";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;
  return value as Record<string, unknown>;
}

export function wrapLuxorSession(value: unknown): LuxorSearchSession {
  const record = asRecord(value);
  const id = record && typeof record.id === "string" ? record.id : "";
  if (!record || !id) throw new Error("luxor session has no id");

  return {
    id,
    async writeFile(path, contents) {
      const writeFile = record.writeFile;
      if (typeof writeFile !== "function") throw new Error("luxor writeFile missing");
      await writeFile.call(record, path, contents);
    },
    async exec(command, args, timeoutMs) {
      const exec = record.exec;
      if (typeof exec !== "function") throw new Error("luxor exec missing");
      const result = asRecord(await exec.call(record, command, { args, timeoutMs }));
      return {
        exitCode: typeof result?.exitCode === "number" ? result.exitCode : 1,
        stdout: asText(result?.stdout),
        stderr: asText(result?.stderr)
      };
    },
    async readFile(path) {
      const readFile = record.readFile;
      if (typeof readFile !== "function") return "";
      return asText(await readFile.call(record, path));
    },
    async terminate() {
      const close = record.close ?? record.terminate;
      if (typeof close === "function") await close.call(record);
    }
  };
}

interface LuxorConstructor {
  new (options?: { authToken?: string }): {
    create(input: LuxorCreateInput): Promise<unknown>;
  };
}

export async function loadLuxorClient(apiKey: string): Promise<LuxorSearchClient | null> {
  try {
    const specifier = "@luxorai/sandbox";
    const loaded = (await import(specifier)) as { LuxorSandbox?: LuxorConstructor };
    const Ctor = loaded.LuxorSandbox;
    if (!Ctor) return null;
    const sandbox = new Ctor({ authToken: apiKey });
    return {
      async create(input) {
        return wrapLuxorSession(await sandbox.create(input));
      }
    };
  } catch {
    return null;
  }
}

export async function terminateLeakedSession(error: unknown): Promise<void> {
  const record = asRecord(error);
  const session = record ? asRecord(record.session) : null;
  const close = session?.close;
  if (typeof close === "function") {
    await close.call(session).catch(() => undefined);
  }
}
