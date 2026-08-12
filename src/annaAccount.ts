// src/annaAccount.ts
//
// Device pairing only makes sense scoped to "devices belonging to the
// same person" — supabase/schema.sql's row-level security enforces
// that via auth.uid(), which means there has to be an actual signed-in
// Supabase user before any of it works. This is the minimal way to
// get one: email magic link, no password to manage.
//
// This is intentionally separate from src/profile.ts, which is local,
// unauthenticated "what Anna calls you" info used for form-filling.
// This file is about "which account do these devices belong to."

import type { Session, User } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabaseClient";

export function isAccountConfigured(): boolean {
  return getSupabaseClient() !== null;
}

export async function getCurrentUser(): Promise<User | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}

/** Sends a magic sign-in link to the given email. The user clicks it,
 *  lands back on this app, and is signed in — no password anywhere. */
export async function sendSignInLink(email: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: "Device pairing isn't set up yet." };

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: window.location.origin },
  });

  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function signOut(): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;
  await supabase.auth.signOut();
}

/** Fires immediately with the current session, then again on every
 *  sign-in/sign-out. Returns an unsubscribe function. */
export function onAuthChange(callback: (session: Session | null) => void): () => void {
  const supabase = getSupabaseClient();
  if (!supabase) {
    callback(null);
    return () => {};
  }

  supabase.auth.getSession().then(({ data }) => callback(data.session));

  const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session);
  });

  return () => subscription.subscription.unsubscribe();
}
