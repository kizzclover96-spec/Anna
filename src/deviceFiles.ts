// src/deviceFiles.ts
//
// Device-to-device file transfer: upload to Supabase Storage, drop a
// row in device_files pointing at the destination device.
//
// This module is the sending side (any device) and the receiving
// side for another *browser tab* landing the file in memory. Landing
// a file on an actual PC's disk is the extension's job — a web tab
// can't write to the filesystem on its own — see
// extension/background.js, which speaks to the same table and bucket
// directly over Supabase's REST API.

import { getSupabaseClient } from "./supabaseClient";
import { getLocalDeviceId } from "./devices";

const BUCKET = "anna-files";

async function findDeviceRowId(deviceCode: string, userId: string): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data } = await supabase
    .from("devices")
    .select("id")
    .eq("device_id", deviceCode)
    .eq("user_id", userId)
    .maybeSingle();

  return data?.id ?? null;
}

export interface SendFileResult {
  ok: boolean;
  error?: string;
}

export async function sendFileToDevice(
  file: { name: string; content: string; mimeType: string },
  destinationDeviceId: string
): Promise<SendFileResult> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: "Device pairing isn't set up yet." };

  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return { ok: false, error: "Sign in first — see Settings > Connect device." };

  const myRowId = await findDeviceRowId(getLocalDeviceId(), user.id);
  if (!myRowId) return { ok: false, error: "This device isn't registered yet — try reloading." };

  const targetRowId = await findDeviceRowId(destinationDeviceId.trim().toUpperCase(), user.id);
  if (!targetRowId) return { ok: false, error: "No connected device found with that ID." };

  const path = `${user.id}/${myRowId}/${Date.now()}-${file.name}`;

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, new Blob([file.content], { type: file.mimeType }), {
      contentType: file.mimeType,
      upsert: false,
    });

  if (uploadError) {
    return { ok: false, error: `Upload failed: ${uploadError.message}` };
  }

  const { error: insertError } = await supabase.from("device_files").insert({
    owner_id: user.id,
    source_device: myRowId,
    destination_device: targetRowId,
    file_name: file.name,
    mime_type: file.mimeType,
    storage_path: path,
    status: "pending",
  });

  if (insertError) {
    return { ok: false, error: `Couldn't queue the transfer: ${insertError.message}` };
  }

  return { ok: true };
}

export interface IncomingFile {
  id: string;
  fileName: string;
  mimeType: string | null;
  storagePath: string;
  createdAt: string;
}

/** Files waiting for THIS browser tab specifically — separate from
 *  whatever's waiting for the PC's extension, since a tab and the
 *  extension are two different landing points even on the same
 *  machine. Mostly useful for phone-to-browser or browser-to-browser
 *  transfers where there's no extension in the loop at all. */
export async function listIncomingFiles(): Promise<IncomingFile[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return [];

  const myRowId = await findDeviceRowId(getLocalDeviceId(), user.id);
  if (!myRowId) return [];

  const { data } = await supabase
    .from("device_files")
    .select("id, file_name, mime_type, storage_path, created_at")
    .eq("destination_device", myRowId)
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  return (data || []).map((row) => ({
    id: row.id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    storagePath: row.storage_path,
    createdAt: row.created_at,
  }));
}

export async function downloadIncomingFile(file: IncomingFile): Promise<Blob | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data, error } = await supabase.storage.from(BUCKET).download(file.storagePath);
  if (error || !data) return null;

  await supabase.from("device_files").update({ status: "delivered" }).eq("id", file.id);
  return data;
}
