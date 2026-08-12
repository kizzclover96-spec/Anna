// hubDetection.ts
// Figures out which plugin hub (if any) a chat message is talking
// about. Pulled out into its own module so both hubIntents.ts (general
// "ask about a hub" routing) and rules.ts (the simple if→action rule
// table) can share it without importing from each other.

import type { HubId } from "./plugins";

interface HubKeywordGroup {
  hub: HubId;
  keywords: string[];
}

// Exact phrasings — checked first, cheap and precise.
const HUB_KEYWORD_GROUPS: HubKeywordGroup[] = [
  {
    hub: "web",
    keywords: [
      "go to the website", "go to this website", "open the website", "open this website",
      "search the web", "search online", "look this up online", "look it up online",
      "find me a hotel", "find me a flight", "compare these", "fill this application",
      "browse to", "navigate to", "check this website", "on the internet",
      "research this", "research for me",
    ],
  },
  {
    hub: "computer",
    keywords: [
      "control my mouse", "move my mouse", "click this button", "click that button",
      "type this for me", "use my keyboard", "open my applications", "open this app",
      "switch windows", "switch to the other window", "use my clipboard", "copy this",
      "paste this", "take a screenshot", "control my computer", "control my screen",
    ],
  },
  {
    hub: "files",
    keywords: [
      "what does this document say", "what does this file say", "find the pdf",
      "find the file", "find the document", "learn this document", "learn this file",
      "read this file", "read this document", "what's in this document", "whats in this document",
      "summarize this document", "summarize this file", "open the file about",
    ],
  },
  {
    hub: "personal",
    keywords: [
      "what's my name", "whats my name", "what's my email", "whats my email",
      "who am i", "what do you know about me", "what's on my resume", "whats on my resume",
      "what's on my cv", "whats on my cv", "my education", "my work experience",
    ],
  },
];

// Fallback — if no exact phrase matched, look for a hub-specific noun.
// Catches things like "can you tell me what is in the cv" or "is the
// cv plugin connected" without needing an exact phrase for every
// possible way of asking.
const HUB_NOUNS: Record<HubId, string[]> = {
  personal: [
    "personal", "cv", "résumé", "resume", "lebenslauf", "personal info", "personal information",
    "education", "work experience", "personal profile", "my profile",
  ],
  files: ["files", "document", "file", "pdf", "notes", "project", "folder"],
  web: ["website", "web", "browser", "internet", "online"],
  computer: ["computer", "screen", "mouse", "keyboard", "clipboard", "window", "application", "applications"],
};

const QUESTION_MARKERS = [
  "what", "what's", "whats", "tell me", "can you tell me", "does it say",
  "show me", "find", "summarize", "read", "what is", "is there",
  // "topic starter" phrasings — the user isn't asking a literal
  // question about the hub's *content* yet, they're just checking
  // whether Anna can see/access it at all. These still need to open a
  // topic so a follow-up like "what is that" has something to resolve
  // against.
  "can you see", "do you see", "can you check", "can you access",
  "do you have access to", "can you open", "can you find", "have you seen",
  "can you look at", "can you look through", "do you have", "can you read", "can you browse", "can you navigate", "i need you to",
];

interface HubKeywordMatch {
  hub: HubId;
  keyword: string;
}

function matchExactPhrase(text: string): HubKeywordMatch | null {
  for (const group of HUB_KEYWORD_GROUPS) {
    const keyword = group.keywords.find((k) => text.includes(k));
    if (keyword) return { hub: group.hub, keyword };
  }
  return null;
}

// ---- scoring ------------------------------------------------------------
//
// "check the file in my CV" mentions both a Files noun ("file") and a
// Personal noun ("cv") — picking whichever hub happens to be listed
// first is arbitrary and sometimes wrong. Score every hub instead:
// an exact scripted phrase counts for a lot, a specific noun counts
// for more than a generic one, and whatever hub was just being talked
// about gets a bonus, so a follow-up naturally sticks with it.

interface HubScore {
  hub: HubId;
  score: number;
}

function scoreHubs(text: string, lastHub?: HubId | null): HubScore[] {
  const scores: Record<HubId, number> = { personal: 0, files: 0, web: 0, computer: 0 };

  const exact = matchExactPhrase(text);
  if (exact) scores[exact.hub] += 5;

  for (const [hub, nouns] of Object.entries(HUB_NOUNS) as [HubId, string[]][]) {
    for (const noun of nouns) {
      if (text.includes(noun)) {
        // Short, generic words ("file", "web") count for less than a
        // specific one ("résumé", "clipboard") — otherwise every hub
        // that happens to share a common word ties for no reason.
        scores[hub] += noun.length > 4 ? 3 : 1;
      }
    }
  }

  if (lastHub) scores[lastHub] += 4;

  return (Object.entries(scores) as [HubId, number][])
    .map(([hub, score]) => ({ hub, score }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
}

/** Just the noun/context match — no question-marker requirement. */
export function detectHubMention(userText: string, lastHub?: HubId | null): HubId | null {
  const scored = scoreHubs(userText.toLowerCase(), lastHub);
  return scored.length > 0 ? scored[0].hub : null;
}

function matchNounPlusQuestion(text: string, lastHub?: HubId | null): HubId | null {
  const hasQuestionMarker = QUESTION_MARKERS.some((marker) => text.includes(marker));
  if (!hasQuestionMarker) return null;
  return detectHubMention(text, lastHub);
}

/**
 * Which hub (if any) this message is talking about, for general
 * "ask about a hub" routing. Requires either an exact scripted phrase,
 * or a hub noun alongside a question-ish word — a bare noun with no
 * question intent isn't enough on its own here. `lastHub` (whichever
 * hub was just being discussed) breaks ties in ambiguous messages.
 */
export function detectHub(userText: string, lastHub?: HubId | null): HubId | null {
  const text = userText.toLowerCase();
  const exact = matchExactPhrase(text);
  if (exact) return exact.hub;
  return matchNounPlusQuestion(text, lastHub);
}