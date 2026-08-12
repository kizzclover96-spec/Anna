// src/extensionBridge.ts
//
// Anna web app -> Chrome extension bridge.
//
// The web app is the source of truth for the user's profile, authorized
// files, and device session. The extension receives that information via
// chrome.runtime.sendMessage.
//
// IMPORTANT:
// - The extension ID comes from VITE_ANNA_EXTENSION_ID.
// - The deployed Anna origin must be listed in the extension manifest's
//   externally_connectable.matches.
// - This bridge is intentionally best-effort. If the extension isn't
//   installed, nothing in Anna should break.

import type { UserProfile } from "./profile";

export interface ExtensionFilePayload {
  id: string;
  name: string;
  mimeType: string;
  content?: string;
}

export interface ExtensionDeviceCredentials {
  deviceId: string;
  deviceRowId: string | null;

  // IMPORTANT:
  // This MUST be:
  // https://xcmiieahuxqywtjnesdk.supabase.co
  //
  // NOT:
  // https://xcmiieahuxqywtjnesdk.supabase.co/rest/v1/
  supabaseUrl: string;

  supabaseAnonKey: string;
  accessToken: string;
  refreshToken: string;
  userId: string;
}

export interface ExtensionSyncPayload {
  profile: UserProfile | null;
  files: ExtensionFilePayload[];

  /**
   * Current device/session credentials.
   *
   * null = signed out / clear extension credentials.
   */
  device?: ExtensionDeviceCredentials | null;
}

const MAX_FILE_CONTENT_LENGTH = 200_000;

interface ChromeRuntime {
  sendMessage?: (
    extensionId: string,
    message: unknown,
    callback?: (response: unknown) => void
  ) => void;
}

function getExtensionId(): string | null {
  const id = import.meta.env.VITE_ANNA_EXTENSION_ID as string | undefined;

  if (!id || !id.trim()) {
    return null;
  }

  return id.trim();
}

function getChromeRuntime(): ChromeRuntime | null {
  if (typeof window === "undefined") {
    return null;
  }

  const chromeObject = (
    window as unknown as {
      chrome?: {
        runtime?: ChromeRuntime;
      };
    }
  ).chrome;

  return chromeObject?.runtime ?? null;
}

export function isExtensionBridgeConfigured(): boolean {
  return Boolean(getExtensionId() && getChromeRuntime()?.sendMessage);
}

/**
 * Push the current Anna state to the extension.
 *
 * Returns:
 *   true  -> extension acknowledged the message
 *   false -> extension unavailable / blocked / not configured
 */
export function syncToExtension(
  payload: ExtensionSyncPayload
): Promise<boolean> {
  return new Promise((resolve) => {
    const extensionId = getExtensionId();
    const runtime = getChromeRuntime();

    if (!extensionId || !runtime?.sendMessage) {
      resolve(false);
      return;
    }

    try {
      runtime.sendMessage(
        extensionId,
        {
          type: "ANNA_SYNC",
          payload,
        },
        (response: unknown) => {
          // Chrome may expose an error through runtime.lastError.
          // We intentionally don't throw because the extension is
          // optional and should never break the Anna web app.
          resolve(Boolean(response));
        }
      );
    } catch {
      resolve(false);
    }
  });
}

/**
 * Converts Anna's internal file objects into the smaller payload
 * understood by the extension.
 *
 * Text files:
 *   -> content is included if <= 200 KB
 *
 * PDFs/images:
 *   -> only metadata is sent
 *
 * This prevents large binary files from being pushed through
 * chrome.runtime.sendMessage.
 */
export function buildExtensionFilePayload(
  files: {
    id: string;
    name: string;
    content: string;
    isImage: boolean;
    isPdf: boolean;
    readable: boolean;
  }[]
): ExtensionFilePayload[] {
  return files.map((file) => {
    const canShareContent =
      file.readable &&
      !file.isImage &&
      !file.isPdf &&
      file.content.length <= MAX_FILE_CONTENT_LENGTH;

    return {
      id: file.id,
      name: file.name,
      mimeType: file.isPdf
        ? "application/pdf"
        : file.isImage
          ? "image/*"
          : "text/plain",
      content: canShareContent ? file.content : undefined,
    };
  });
}

/**
 * Normalizes the Supabase URL before sending it to the extension.
 *
 * This protects against accidentally saving:
 *
 * https://xxx.supabase.co/rest/v1/
 *
 * instead of:
 *
 * https://xxx.supabase.co
 */
export function normalizeSupabaseUrl(url: string): string {
  return url
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/rest\/v1$/i, "")
    .replace(/\/auth\/v1$/i, "");
}

/**
 * Convenience helper for device credentials.
 *
 * Use this before calling syncToExtension().
 */
export function normalizeExtensionDeviceCredentials(
  credentials: ExtensionDeviceCredentials
): ExtensionDeviceCredentials {
  return {
    ...credentials,
    supabaseUrl: normalizeSupabaseUrl(credentials.supabaseUrl),
  };
}