// knowledgeApi.ts
//
// The data layer behind Teach Anna (see knowledge.tsx for the modal
// component itself). Split into its own file so knowledge.tsx can be
// component-only — mixing component and non-component exports in one
// file defeats Vite's Fast Refresh for it.
//
// Two very different destinations for something taught to Anna:
//
//   PERSONAL  — saved instantly, private to the signed-in account
//               (anna_knowledge_user). "My favorite language is X"
//               only ever becomes something THIS Anna knows.
//
//   GLOBAL    — "every Anna should know this" is a bigger claim than
//               one person typing something in, so it goes through
//               anna_knowledge_pending first. An admin has to approve
//               it (approve_knowledge() in supabase/schema.sql) before
//               it ever lands in anna_knowledge_global, which is what
//               every signed-in-or-not Anna actually reads from.
//
// loadKnowledge()/matchKnowledge() stay synchronous on purpose — a lot
// of callers (actions.ts's getResponse chain) aren't async, and making
// them async would ripple out to a much bigger refactor than this
// feature is worth. Instead, an in-memory cache is seeded from
// localStorage instantly, then refreshed from Supabase (global +
// personal, once signed in) in the background.

import { getSupabaseClient } from "./supabaseClient";
import { onAuthChange } from "./annaAccount";

export interface KnowledgeEntry {
  keyword: string;
  response: string;
}

const STORAGE_KEY = "anna-knowledge-v1";

function readLocal(): KnowledgeEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as KnowledgeEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(entries: KnowledgeEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // storage unavailable — fail silently, Anna just won't remember this one
  }
}

function mergeUnique(a: KnowledgeEntry[], b: KnowledgeEntry[]): KnowledgeEntry[] {
  const seen = new Set(a.map((e) => `${e.keyword.toLowerCase()}::${e.response}`));
  const merged = [...a];

  for (const entry of b) {
    const key = `${entry.keyword.toLowerCase()}::${entry.response}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(entry);
    }
  }

  return merged;
}

let cache: KnowledgeEntry[] = readLocal();
let cloudSyncStarted = false;

async function refreshCloudKnowledge(userId: string | null): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  const [globalResult, personalResult] = await Promise.all([
    supabase.from("anna_knowledge_global").select("keyword, response"),
    userId
      ? supabase.from("anna_knowledge_user").select("keyword, response").eq("user_id", userId)
      : Promise.resolve({ data: [] as KnowledgeEntry[] }),
  ]);

  const cloudEntries = [...(globalResult.data ?? []), ...(personalResult.data ?? [])];
  if (cloudEntries.length === 0) return;

  cache = mergeUnique(cache, cloudEntries);
  writeLocal(cache);
}

function ensureCloudSync(): void {
  if (cloudSyncStarted) return;
  cloudSyncStarted = true;

  // Fires immediately with whatever session exists (even none — that
  // still picks up global knowledge), then again on every sign-in/out,
  // so personal knowledge appears the moment someone signs in without
  // needing a page reload.
  onAuthChange((session) => {
    void refreshCloudKnowledge(session?.user.id ?? null);
  });
}

export function loadKnowledge(): KnowledgeEntry[] {
  ensureCloudSync();
  return cache;
}

/** Personal — instant, private. This is the default for anything
 *  taught to Anna unless explicitly suggested as global (see
 *  suggestGlobalKnowledge below). */
export function saveKnowledgeEntry(entry: KnowledgeEntry): void {
  cache = [...cache, entry];
  writeLocal(cache);

  const supabase = getSupabaseClient();
  if (!supabase) return;

  void supabase.auth.getUser().then(({ data }) => {
    const userId = data.user?.id;
    if (!userId) return;

    void supabase
      .from("anna_knowledge_user")
      .insert({ user_id: userId, keyword: entry.keyword, response: entry.response });
  });
}

export interface SuggestGlobalResult {
  ok: boolean;
  error?: string;
}

/** Submits an entry for GLOBAL review — does NOT make it live. It
 *  only becomes something every Anna knows once an admin approves it. */
export async function suggestGlobalKnowledge(entry: KnowledgeEntry): Promise<SuggestGlobalResult> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: "Global knowledge isn't set up yet." };

  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return { ok: false, error: "Sign in first to suggest something for every Anna." };

  const { error } = await supabase.from("anna_knowledge_pending").insert({
    submitted_by: userId,
    keyword: entry.keyword,
    response: entry.response,
  });

  return error ? { ok: false, error: error.message } : { ok: true };
}

/** Look for a learned reply whose keyword appears in the given text. */
export function matchKnowledge(text: string): string | null {
  const lower = text.toLowerCase();
  const hits = loadKnowledge().filter((entry) =>
    lower.includes(entry.keyword.toLowerCase())
  );
  if (hits.length === 0) return null;
  return hits[Math.floor(Math.random() * hits.length)].response;
}

// ---------------------------------------------------------------------
// Admin review — approve_knowledge()/reject_knowledge() in
// supabase/schema.sql are the actual security boundary (both check
// is_admin() server-side); everything here is just a thin client for
// them. A non-admin calling these just gets an error back.
// ---------------------------------------------------------------------

export interface PendingKnowledgeEntry {
  id: string;
  keyword: string;
  response: string;
  submittedBy: string | null;
  createdAt: string;
}

export async function isCurrentUserAdmin(): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const { data, error } = await supabase.rpc("is_admin");
  return !error && data === true;
}

export async function listPendingKnowledge(): Promise<PendingKnowledgeEntry[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  const { data } = await supabase
    .from("anna_knowledge_pending")
    .select("id, keyword, response, submitted_by, created_at")
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  return (data || []).map((row) => ({
    id: row.id,
    keyword: row.keyword,
    response: row.response,
    submittedBy: row.submitted_by,
    createdAt: row.created_at,
  }));
}

export async function approvePendingKnowledge(id: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const { error } = await supabase.rpc("approve_knowledge", { pending_id: id });
  if (error) return false;

  const { data } = await supabase.from("anna_knowledge_global").select("keyword, response");
  if (data) {
    cache = mergeUnique(cache, data);
    writeLocal(cache);
  }

  return true;
}

export async function rejectPendingKnowledge(id: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const { error } = await supabase.rpc("reject_knowledge", { pending_id: id });
  return !error;
}
