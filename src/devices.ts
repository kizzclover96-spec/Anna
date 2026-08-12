// src/devices.ts
//
// The Anna Device Network: local device identity, PIN + QR pairing,
// and the realtime connection state that drives the connection
// animation. See supabase/schema.sql for the tables this reads and
// writes, and annaAccount.ts for the sign-in all of this sits on top
// of — pairing is scoped to "devices signed into the same account,"
// so that has to exist first.
//
// One deliberate choice throughout: the device's short code
// ("A7K92M") is its identity, never its IP address. IPs change
// between Wi-Fi and cellular; the device shouldn't stop being itself
// because of that.

import { getSupabaseClient } from "./supabaseClient";

const LOCAL_DEVICE_ID_KEY = "anna.deviceId.v1";

// No 0/O/1/I — easier to read and type back in correctly.
const ID_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCode(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ID_CHARS[b % ID_CHARS.length]).join("");
}

async function sha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Generated once per browser, then reused forever — this is what
 *  makes it a stable device identity instead of a per-session one. */
export function getLocalDeviceId(): string {
  let id = localStorage.getItem(LOCAL_DEVICE_ID_KEY);
  if (!id) {
    id = randomCode(6);
    localStorage.setItem(LOCAL_DEVICE_ID_KEY, id);
  }
  return id;
}

export interface AnnaDevice {
  id: string; // Supabase row id
  deviceId: string; // the short code
  deviceName: string;
  deviceType: string;
  isOnline: boolean;
  lastSeenAt: string;
}

export interface ConnectResult {
  ok: boolean;
  error?: string;
  deviceName?: string;
}

/** Registers (or refreshes) this browser's row under the signed-in
 *  account, and marks it online. Safe to call on every load. */
export async function ensureDeviceRegistered(userId: string, deviceName: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  await supabase.from("devices").upsert(
    {
      user_id: userId,
      device_id: getLocalDeviceId(),
      device_name: deviceName,
      device_type: "browser",
      is_online: true,
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: "device_id" }
  );
}

export async function markDeviceOffline(): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  await supabase.from("devices").update({ is_online: false }).eq("device_id", getLocalDeviceId());
}

/** Sets (or replaces) this device's pairing PIN. Only the hash is
 *  ever sent or stored — the plain PIN never leaves this browser. */
export async function setDevicePin(pin: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const pinHash = await sha256(pin);
  const { error } = await supabase
    .from("devices")
    .update({ pin_hash: pinHash })
    .eq("device_id", getLocalDeviceId());

  return !error;
}

async function findDeviceRow(deviceId: string) {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data } = await supabase
    .from("devices")
    .select("id, device_id, device_name, pin_hash")
    .eq("device_id", deviceId)
    .maybeSingle();

  return data;
}

async function upsertConnection(deviceRowIdA: string, deviceRowIdB: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  // Normalized so (device_a, device_b) has one consistent order per
  // pair — that's what makes the unique constraint (and this upsert)
  // work as "connect these two" rather than creating duplicate rows
  // depending on which device initiated.
  const [a, b] = deviceRowIdA < deviceRowIdB ? [deviceRowIdA, deviceRowIdB] : [deviceRowIdB, deviceRowIdA];

  const { error } = await supabase.from("device_connections").upsert(
    { device_a: a, device_b: b, status: "connected", last_activity_at: new Date().toISOString() },
    { onConflict: "device_a,device_b" }
  );

  return !error;
}

/** The manual "type in the other device's ID + PIN" flow. */
export async function connectToDevice(targetDeviceId: string, pin: string): Promise<ConnectResult> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: "Device pairing isn't set up yet." };

  const myDeviceId = getLocalDeviceId();
  const normalizedTarget = targetDeviceId.trim().toUpperCase();

  if (normalizedTarget === myDeviceId) {
    return { ok: false, error: "That's this device." };
  }

  const target = await findDeviceRow(normalizedTarget);
  if (!target) {
    return { ok: false, error: "No device found with that ID." };
  }

  const pinHash = await sha256(pin.trim());
  if (!target.pin_hash || target.pin_hash !== pinHash) {
    return { ok: false, error: "That PIN doesn't match." };
  }

  const mine = await findDeviceRow(myDeviceId);
  if (!mine) {
    return { ok: false, error: "This device isn't registered yet — try reloading." };
  }

  const connected = await upsertConnection(mine.id, target.id);
  if (!connected) {
    return { ok: false, error: "Couldn't connect — try again." };
  }

  return { ok: true, deviceName: target.device_name };
}

export async function listConnectedDevices(): Promise<AnnaDevice[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  const mine = await findDeviceRow(getLocalDeviceId());
  if (!mine) return [];

  const { data: connections } = await supabase
    .from("device_connections")
    .select("device_a, device_b")
    .or(`device_a.eq.${mine.id},device_b.eq.${mine.id}`)
    .eq("status", "connected");

  if (!connections || connections.length === 0) return [];

  const otherIds = connections.map((c) => (c.device_a === mine.id ? c.device_b : c.device_a));

  const { data: devices } = await supabase
    .from("devices")
    .select("id, device_id, device_name, device_type, is_online, last_seen_at")
    .in("id", otherIds);

  return (devices || []).map((d) => ({
    id: d.id,
    deviceId: d.device_id,
    deviceName: d.device_name,
    deviceType: d.device_type,
    isOnline: d.is_online,
    lastSeenAt: d.last_seen_at,
  }));
}

/** Fires once immediately with the current connected-device count,
 *  then again whenever it changes — this is what triggers the
 *  connection animation. Returns an unsubscribe function. */
export function subscribeToConnectionCount(onChange: (count: number) => void): () => void {
  const supabase = getSupabaseClient();
  if (!supabase) return () => {};

  let cancelled = false;

  const refresh = () => {
    listConnectedDevices().then((devices) => {
      if (!cancelled) onChange(devices.length);
    });
  };

  refresh();

  const channel = supabase
    .channel("anna-device-connections")
    .on("postgres_changes", { event: "*", schema: "public", table: "device_connections" }, refresh)
    .subscribe();

  return () => {
    cancelled = true;
    supabase.removeChannel(channel);
  };
}

/** The extension's file-landing job needs to call Supabase's REST API
 *  directly (no bundler in that package, see extension/README.md), so
 *  it needs the same things a signed-in client normally gets for
 *  free: the project URL/anon key, a live access token, and which
 *  device row transfers addressed to this machine will target.
 *  Called on sign-in and again on every token refresh — see
 *  DeviceSettings.tsx — so the extension's copy doesn't go stale. */
export async function buildDeviceCredentialsForExtension(): Promise<{
  deviceId: string;
  deviceRowId: string | null;
  supabaseUrl: string;
  supabaseAnonKey: string;
  accessToken: string;
  refreshToken: string;
  userId: string;
} | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return null;

  const mine = await findDeviceRow(getLocalDeviceId());

  return {
    deviceId: getLocalDeviceId(),
    deviceRowId: mine?.id ?? null,
    supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string,
    supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    userId: session.user.id,
  };
}

// ── QR pairing (one-time token) ────────────────────────────────────

export interface PairingPayload {
  deviceId: string;
  token: string;
}

/** Builds a short-lived pairing token for this device to embed in a
 *  QR code. Expires in 5 minutes or on first use, whichever's first —
 *  it's proof of "I was standing right here with the other device,"
 *  not a reusable credential. */
export async function createPairingToken(): Promise<PairingPayload | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const mine = await findDeviceRow(getLocalDeviceId());
  if (!mine) return null;

  const token = randomCode(10);
  const tokenHash = await sha256(token);

  const { error } = await supabase.from("pairing_sessions").insert({
    source_device_id: mine.id,
    token_hash: tokenHash,
    expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  });

  if (error) return null;

  return { deviceId: mine.device_id, token };
}

/** The "scan the other device's QR" flow. The token stands in for the
 *  PIN — it's already proof the scanning device was physically there. */
export async function connectWithPairingToken(payload: PairingPayload): Promise<ConnectResult> {
  const supabase = getSupabaseClient();
  if (!supabase) return { ok: false, error: "Device pairing isn't set up yet." };

  const myDeviceId = getLocalDeviceId();
  if (payload.deviceId === myDeviceId) {
    return { ok: false, error: "That's this device." };
  }

  const source = await findDeviceRow(payload.deviceId);
  if (!source) return { ok: false, error: "No device found with that ID." };

  const tokenHash = await sha256(payload.token);

  const { data: session } = await supabase
    .from("pairing_sessions")
    .select("id, expires_at, used")
    .eq("source_device_id", source.id)
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!session || session.used || new Date(session.expires_at) < new Date()) {
    return { ok: false, error: "That pairing code has expired — generate a new QR and try again." };
  }

  const mine = await findDeviceRow(myDeviceId);
  if (!mine) return { ok: false, error: "This device isn't registered yet — try reloading." };

  const connected = await upsertConnection(mine.id, source.id);
  if (!connected) return { ok: false, error: "Couldn't connect — try again." };

  await supabase.from("pairing_sessions").update({ used: true }).eq("id", session.id);

  return { ok: true, deviceName: source.device_name };
}
