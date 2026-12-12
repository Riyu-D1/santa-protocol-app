import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Minimal RPC channel for the privacy SQL functions
 * (`privacy_erase_handle`, `privacy_retention_sweep`) installed by the
 * privacy migration. Row deletion is intentionally not part of the generic
 * DatabaseClient interface, so these run as security-definer SQL functions
 * inside the database — one atomic call, no partial state.
 *
 * The client is created lazily and only when a sweep/erasure actually runs,
 * so tests and dev environments without Supabase env never touch it.
 */

export interface PrivacyRpc {
  rpc(fn: string, args: Record<string, unknown>): Promise<unknown>;
}

let cached: SupabaseClient | undefined;

function serviceClient(): SupabaseClient {
  if (cached) return cached;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY required for privacy RPC");
  cached = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  return cached;
}

export function createPrivacyRpc(client?: SupabaseClient): PrivacyRpc {
  return {
    async rpc(fn, args) {
      const supabase = client ?? serviceClient();
      const { data, error } = await supabase.rpc(fn, args);
      if (error) throw error;
      return data;
    }
  };
}
