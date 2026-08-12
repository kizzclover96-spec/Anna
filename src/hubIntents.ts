// hubIntents.ts
// Recognizes chat messages that map to one of Anna's 4 plugin hubs
// (Personal / Files / Web / Computer) and replies accordingly — gating
// Web and Computer behind Annastasia 15.3, and nudging the user to
// connect a hub if it's asked about but not plugged in yet.

import { searchPluginFiles, previewLatestItem, loadPluginState, type HubId } from "./plugins";
import { canUseHub } from "./rules";
import { detectHub } from "./hubDetection";

/** FileSearchMatch only carries fileName, not the underlying item id —
 *  look it up so callers can persist a proper ItemRef as lastItem. */
function findItemId(hub: HubId, fileName: string): string | undefined {
  const state = loadPluginState();
  return state[hub].find((i) => i.fileName === fileName)?.id;
}

export interface HubIntentResult {
  reply: string;
  /** The hub this reply was about — callers should persist this as the
   *  active conversation topic so follow-ups ("what is that?") keep
   *  resolving against it, even when no specific file got pinned down. */
  hub: HubId;
  /** The specific file this reply actually surfaced, if any — callers
   *  should persist this as lastItem when present. */
  item?: { itemId: string; fileName: string };
}

export function getHubIntent(userText: string, modelVersion: string, lastHub?: HubId | null): HubIntentResult | null {
  const hub = detectHub(userText, lastHub);
  if (!hub) return null;

  const access = canUseHub(hub, modelVersion);
  if (!access.allowed) {
    return { reply: access.reason!, hub };
  }

  if (hub === "files" || hub === "personal") {
    const matches = searchPluginFiles(userText, hub);
    if (matches.length > 0) {
      const top = matches[0];
      const itemId = findItemId(hub, top.fileName);
      return {
        reply:
          hub === "personal"
            ? `From your Personal plug-in ("${top.fileName}"): ${top.snippet}`
            : `Found something in "${top.fileName}": ${top.snippet}`,
        hub,
        item: itemId ? { itemId, fileName: top.fileName } : undefined,
      };
    }

    // No specific keyword hit — the question is probably a general
    // "what's in there" rather than a search, so fall back to a plain
    // preview of the most recently connected file.
    const preview = previewLatestItem(hub);
    if (preview) {
      const itemId = findItemId(hub, preview.fileName);
      return {
        reply: `Here's what's in "${preview.fileName}": ${preview.snippet}`,
        hub,
        item: itemId ? { itemId, fileName: preview.fileName } : undefined,
      };
    }

    return {
      reply:
        hub === "personal"
          ? "I've got your Personal plug-in connected, but nothing readable to preview yet."
          : "I've got files plugged in, but nothing readable to preview yet.",
      hub,
    };
  }

  if (hub === "web") {
    return { reply: "Got it — Web is connected, so I can look into that for you.", hub };
  }

  return { reply: "Got it — Computer is connected, so I can act on your screen for that.", hub };
}