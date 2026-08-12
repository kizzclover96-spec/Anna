// src/extensionBridge.ts
//
// The Anna web app is the source of truth for identity — the browser
// extension shouldn't maintain its own separate idea of who the user
// is. This is the one-way push that keeps them in sync: whenever the
// profile changes here, or files get saved permanently in the
// workspace, this tells the extension (if it's installed and this
// origin is allowed to talk to it — see extension/manifest.json's
// externally_connectable).
//
// Deliberately one-way and best-effort:
//   - If the extension isn't installed, or VITE_ANNA_EXTENSION_ID
//     isn't set, every call here just quietly resolves to `false`.
//     Nothing in the app should treat this as an error.
//   - Only file content that's actual text (created/edited in the
//     workspace) is sent — real binary files (PDF/image) are listed
//     by name so the extension at least knows they exist, but their
//     bytes stay local to this tab. See extension/README.md for why.

import type { UserProfile } from "./profile";

export interface ExtensionFilePayload {
  id: string;
  name: string;
  mimeType: string;
  /** Present only for text content under the size cap below — this
   *  is what lets the extension actually construct a File to upload. */
  content?: string;
}

export interface ExtensionDeviceCredentials {
  deviceId: string;
  deviceRowId: string | null;
  supabaseUrl: string;
  supabaseAnonKey: string;
  accessToken: string;
  refreshToken: string;
  userId: string;
}

export interface ExtensionSyncPayload {
  profile: UserProfile | null;
  files: ExtensionFilePayload[];
  /** Lets the extension act as this device's landing point for
   *  incoming file transfers — see extension/background.js. `null`
   *  clears whatever credentials the extension currently has (used on
   *  sign-out, so a stale access token doesn't linger there). */
  device?: ExtensionDeviceCredentials | null;
}

// Keeps the runtime.sendMessage payload small — well under Chrome's
// message size limits, and fast to send on every save.
const MAX_FILE_CONTENT_LENGTH = 200_000; // ~200KB of text

function getExtensionId(): string | undefined {
  return import.meta.env.VITE_ANNA_EXTENSION_ID as string | undefined;
}

// `chrome` only exists in Chromium browsers, and only carries
// `runtime.sendMessage` for external callers when the extension's
// manifest explicitly allows this origin. Everywhere else this is
// just undefined — that's the expected, common case.
function getChromeRuntime(): { sendMessage?: (...args: unknown[]) => void } | undefined {
  return (window as unknown as { chrome?: { runtime?: { sendMessage?: (...args: unknown[]) => void } } })
    .chrome?.runtime;
}

export function isExtensionBridgeConfigured(): boolean {
  return Boolean(getExtensionId()) && Boolean(getChromeRuntime()?.sendMessage);
}

export function syncToExtension(payload: ExtensionSyncPayload): Promise<boolean> {
  return new Promise((resolve) => {
    const extensionId = getExtensionId();
    const runtime = getChromeRuntime();

    if (!extensionId || !runtime?.sendMessage) {
      resolve(false);
      return;
    }

    try {
      runtime.sendMessage(extensionId, { type: "ANNA_SYNC", payload }, (response: unknown) => {
        // A missing extension / disallowed origin surfaces as
        // chrome.runtime.lastError rather than a thrown error — that's
        // an expected, silent case here, not something to log or show.
        resolve(Boolean(response));
      });
    } catch {
      resolve(false);
    }
  });
}

/** Trims an AnnaFile-shaped list down to what's safe and useful to
 *  hand the extension: text content when it's actually text and small
 *  enough, name-only otherwise. */
export function buildExtensionFilePayload(
  files: { id: string; name: string; content: string; isImage: boolean; isPdf: boolean; readable: boolean }[]
): ExtensionFilePayload[] {
  return files.map((file) => {
    const canShareContent =
      file.readable && !file.isImage && !file.isPdf && file.content.length <= MAX_FILE_CONTENT_LENGTH;

    return {
      id: file.id,
      name: file.name,
      mimeType: file.isPdf ? "application/pdf" : file.isImage ? "image/*" : "text/plain",
      content: canShareContent ? file.content : undefined,
    };
  });
}
