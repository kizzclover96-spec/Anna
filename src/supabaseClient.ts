// src/supabaseClient.ts
//
// The Anna Device Network's backend — device registry, pairing
// sessions, and realtime connection state all live in Supabase (see
// supabase/schema.sql for the tables and RLS policies this expects).
//
// Same pattern as gemini.ts and extensionBridge.ts: if it isn't
// configured, everything that depends on it just quietly no-ops
// rather than throwing. Device pairing is a nice-to-have feature —
// the rest of the app has to keep working without it.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null | undefined;

export function getSupabaseClient(): SupabaseClient | null {
  if (client !== undefined) return client;

  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

  client = url && anonKey ? createClient(url, anonKey) : null;
  return client;
}

export function isDeviceNetworkConfigured(): boolean {
  return getSupabaseClient() !== null;
}
