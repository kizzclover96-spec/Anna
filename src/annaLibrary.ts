// src/annaLibrary.ts
//
// The actual persistent store behind Templates and Anna's project
// memory. Everything in annaFiles.ts / annaProjects.ts is a working
// copy — real, but scoped to this browser's localStorage, gone the
// moment you're on a different device. This module is what makes a
// saved file or a created project actually follow the signed-in
// account rather than the browser.
//
// Deliberately separate from deviceFiles.ts: that's a one-shot
// transfer queue that empties out once delivered. This is durable
// storage — a folder here is a Template, a file here is a save, full
// stop, not something waiting to be picked up once and then gone.

import { getSupabaseClient } from "./supabaseClient";

const BUCKET = "anna-files";

export interface LibraryFolder {
  id: string;
  name: string;
  createdAt: string;
}

export interface LibraryFile {
  id: string;
  folderId: string | null;
  name: string;
  mimeType: string;
  storagePath: string;
  sizeBytes: number;
  updatedAt: string;
}

async function getCurrentUserId(): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

export function isLibraryAvailable(): boolean {
  return getSupabaseClient() !== null;
}

// ── Folders (Templates / projects) ──────────────────────────────

export async function createLibraryFolder(name: string): Promise<LibraryFolder | null> {
  const supabase = getSupabaseClient();
  const userId = await getCurrentUserId();
  if (!supabase || !userId) return null;

  const { data, error } = await supabase
    .from("library_folders")
    .upsert({ user_id: userId, name: name.trim() }, { onConflict: "user_id,name" })
    .select("id, name, created_at")
    .single();

  if (error || !data) return null;

  return { id: data.id, name: data.name, createdAt: data.created_at };
}

export async function listLibraryFolders(): Promise<LibraryFolder[]> {
  const supabase = getSupabaseClient();
  const userId = await getCurrentUserId();
  if (!supabase || !userId) return [];

  const { data } = await supabase
    .from("library_folders")
    .select("id, name, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  return (data || []).map((row) => ({ id: row.id, name: row.name, createdAt: row.created_at }));
}

export async function deleteLibraryFolder(folderId: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const { error } = await supabase.from("library_folders").delete().eq("id", folderId);
  return !error;
}

// ── Files ─────────────────────────────────────────────────────────

async function findExistingFile(userId: string, folderId: string | null, name: string) {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  let query = supabase
    .from("library_files")
    .select("id, storage_path")
    .eq("user_id", userId)
    .eq("name", name);

  query = folderId ? query.eq("folder_id", folderId) : query.is("folder_id", null);

  const { data } = await query.maybeSingle();
  return data;
}

export interface SaveLibraryFileResult {
  ok: boolean;
  error?: string;
  file?: LibraryFile;
}

/** Saves (or overwrites, if a file by this name already exists in
 *  this folder) a file into the library. Text content only — same
 *  boundary as everywhere else binary files stay local-only for now. */
export async function saveLibraryFile(
  file: { name: string; content: string; mimeType: string },
  folderId: string | null
): Promise<SaveLibraryFileResult> {
  const supabase = getSupabaseClient();
  const userId = await getCurrentUserId();
  if (!supabase || !userId) return { ok: false, error: "Sign in first to save to your library." };

  const existing = await findExistingFile(userId, folderId, file.name);
  const path = existing?.storage_path ?? `${userId}/library/${folderId ?? "root"}/${crypto.randomUUID()}-${file.name}`;

  const blob = new Blob([file.content], { type: file.mimeType });

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, blob, { contentType: file.mimeType, upsert: true });

  if (uploadError) return { ok: false, error: `Upload failed: ${uploadError.message}` };

  const { data, error: rowError } = await supabase
    .from("library_files")
    .upsert(
      {
        id: existing?.id,
        user_id: userId,
        folder_id: folderId,
        name: file.name,
        mime_type: file.mimeType,
        storage_path: path,
        size_bytes: blob.size,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    )
    .select("id, folder_id, name, mime_type, storage_path, size_bytes, updated_at")
    .single();

  if (rowError || !data) return { ok: false, error: rowError?.message || "Couldn't save that file." };

  return {
    ok: true,
    file: {
      id: data.id,
      folderId: data.folder_id,
      name: data.name,
      mimeType: data.mime_type,
      storagePath: data.storage_path,
      sizeBytes: data.size_bytes,
      updatedAt: data.updated_at,
    },
  };
}

export async function listLibraryFiles(folderId: string | null): Promise<LibraryFile[]> {
  const supabase = getSupabaseClient();
  const userId = await getCurrentUserId();
  if (!supabase || !userId) return [];

  let query = supabase
    .from("library_files")
    .select("id, folder_id, name, mime_type, storage_path, size_bytes, updated_at")
    .eq("user_id", userId);

  query = folderId ? query.eq("folder_id", folderId) : query.is("folder_id", null);

  const { data } = await query.order("updated_at", { ascending: false });

  return (data || []).map((row) => ({
    id: row.id,
    folderId: row.folder_id,
    name: row.name,
    mimeType: row.mime_type,
    storagePath: row.storage_path,
    sizeBytes: row.size_bytes,
    updatedAt: row.updated_at,
  }));
}

export async function loadLibraryFileContent(file: LibraryFile): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data, error } = await supabase.storage.from(BUCKET).download(file.storagePath);
  if (error || !data) return null;

  return data.text();
}

export async function deleteLibraryFile(file: LibraryFile): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  await supabase.storage.from(BUCKET).remove([file.storagePath]);
  const { error } = await supabase.from("library_files").delete().eq("id", file.id);
  return !error;
}
