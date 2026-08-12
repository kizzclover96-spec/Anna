// rules.ts
//
// The single source of truth for "is Anna allowed to touch this hub
// right now?" Both the plug-in station UI (the lock badge / gate
// popup) and Anna's chat replies (hubIntents.ts) ask these same two
// questions instead of each re-deriving the logic themselves:
//
//   1. canAccessHub  — is the currently selected model even allowed
//                       to open/connect this hub? (Web & Computer need
//                       Annastasia 15.3.)
//   2. canReadHub     — is the hub actually connected, so Anna has
//                       something to read/act on?
//
// Keeping the reason text here too means the popup and the chat reply
// say exactly the same thing, since they're pulling from one place.

import {
  getPortDef,
  isHubConnected,
  PLUGIN_PORTS,
  loadPluginState,
  findConnectedItemByFilename,
  listReadableItems,
  searchWithinItem,
  hasSearchableTerms,
  truncateText,
  type HubId,
  type ConnectedItem,
} from "./plugins";
import { detectHubMention } from "./hubDetection";

export interface AccessDecision {
  allowed: boolean;
  reason?: string;
}

const ALLOW: AccessDecision = { allowed: true };

/**
 * Gate #1 — the model version. Web and Computer are only reachable on
 * Annastasia 15.3, regardless of connection state.
 */
export function canAccessHub(hub: HubId, modelVersion: string): AccessDecision {
  const def = getPortDef(hub);

  if (def.requiresAdvanced && modelVersion !== "15.3") {
    return {
      allowed: false,
      reason: `You'll need Annastasia 15.3 for Anna to access the ${def.title} plug-in correctly.`,
    };
  }

  return ALLOW;
}

/**
 * Gate #2 — connection state. Even on a model that's allowed to open
 * the hub, Anna can't read from or act through it until it's actually
 * plugged in.
 */
export function canReadHub(hub: HubId): AccessDecision {
  const def = getPortDef(hub);

  if (!isHubConnected(hub)) {
    return {
      allowed: false,
      reason: def.acceptsFiles
        ? `I don't have anything plugged into ${def.title} yet — connect a file there from the plug-in station and ask me again.`
        : `The ${def.title} plug-in isn't connected yet — head to the plug-in station and connect it first.`,
    };
  }

  return ALLOW;
}

/**
 * Both gates in one call, in order — model access is checked before
 * connection, since a hub that's off-limits for this model shouldn't
 * even get a "go connect it" nudge.
 */
export function canUseHub(hub: HubId, modelVersion: string): AccessDecision {
  const modelGate = canAccessHub(hub, modelVersion);
  if (!modelGate.allowed) return modelGate;

  return canReadHub(hub);
}

// ─────────────────────────────────────────────
// SIMPLE IF → ACTION RULES
// ─────────────────────────────────────────────
//
// A small, readable rule table for status-style questions ("is the CV
// plugin connected?", "how many plugins are connected?"). Each rule
// lists the "signals" that must ALL be present in what the user typed;
// the first rule whose signals all match wins and its action runs.
//
// This is meant to be easy to extend by eye — add a signal combo,
// point it at an action, done. It's deliberately separate from
// getHubIntent in hubIntents.ts, which handles the richer "ask about
// what's actually inside a connected hub" case (content search).

export interface RuleContext {
  text: string;      // lowercased user message
  hub: HubId | null;  // hub mentioned in the message, if any
  modelVersion: string;
}

export interface RuleResult {
  reply: string;
}

// ---- signals ----------------------------------------------------------
// Each signal is a plain (ctx) => boolean check. A rule fires only when
// every one of its signals returns true.

const PLUGIN_WORDS = ["plugin", "plug-in", "plug in"];
const CONNECTED_WORDS = ["connected", "plugged in", "plugged", "connection", "hooked up"];
const COUNT_WORDS = ["how many", "which"];

function mentionsPluginWord(ctx: RuleContext): boolean {
  return PLUGIN_WORDS.some((w) => ctx.text.includes(w));
}

function mentionsConnectionWord(ctx: RuleContext): boolean {
  return CONNECTED_WORDS.some((w) => ctx.text.includes(w));
}

function mentionsCountWord(ctx: RuleContext): boolean {
  return COUNT_WORDS.some((w) => ctx.text.includes(w));
}

function isQuestion(ctx: RuleContext): boolean {
  return ctx.text.trim().endsWith("?");
}

function mentionsHub(ctx: RuleContext): boolean {
  return ctx.hub !== null;
}

// ---- actions ------------------------------------------------------------

/** Yes/no answer for a single named hub — "Is the CV plugin connected?" */
function actionCheckHubConnected(ctx: RuleContext): RuleResult {
  if (!ctx.hub) return actionListConnectedPlugins();

  const access = canAccessHub(ctx.hub, ctx.modelVersion);
  if (!access.allowed) {
    return { reply: access.reason! };
  }

  const def = getPortDef(ctx.hub);
  return {
    reply: isHubConnected(ctx.hub)
      ? `Yes — ${def.title} is connected.`
      : `No — ${def.title} isn't connected yet. You can connect it from the plug-in station.`,
  };
}

/** "How many plugins are connected?" / "What's connected?" */
export function actionListConnectedPlugins(): RuleResult {
  const state = loadPluginState();
  const connected = PLUGIN_PORTS.filter((p) => state[p.id].length > 0);

  if (connected.length === 0) {
    return {
      reply: "Nothing's plugged in right now — head to the plug-in station if you want to connect Personal, Files, Web, or Computer.",
    };
  }

  const names = connected.map((p) => p.title).join(", ");
  return {
    reply: `You've got ${connected.length} plugin${connected.length === 1 ? "" : "s"} connected: ${names}.`,
  };
}

// ---- rule table -----------------------------------------------------

interface Rule {
  name: string;
  signals: ((ctx: RuleContext) => boolean)[];
  action: (ctx: RuleContext) => RuleResult;
}

const RULES: Rule[] = [
  // "Is the CV plugin connected?" / "Is the Web plug-in connected?"
  {
    name: "plugin+connected+?",
    signals: [mentionsPluginWord, mentionsConnectionWord, isQuestion],
    action: actionCheckHubConnected,
  },
  // "Is my CV connected?" — hub named directly, no need for the word "plugin"
  {
    name: "hub+connected+?",
    signals: [mentionsHub, mentionsConnectionWord, isQuestion],
    action: actionCheckHubConnected,
  },
  // "How many plugins are connected?" / "What's connected?"
  {
    name: "plugin+connected (count)",
    signals: [mentionsPluginWord, mentionsConnectionWord],
    action: actionListConnectedPlugins,
  },
  // "How many plugins do you have?" — count word, no "connected" needed
  {
    name: "plugin+count",
    signals: [mentionsPluginWord, mentionsCountWord],
    action: actionListConnectedPlugins,
  },
  // "What's connected?" — no "plugin"/hub word, just asking generally
  {
    name: "connected+? (generic)",
    signals: [mentionsConnectionWord, isQuestion],
    action: actionListConnectedPlugins,
  },
];

/** Runs the rule table against a message; returns the first matching action's result. */
export function evaluateRules(userText: string, modelVersion: string, lastHub?: HubId | null): RuleResult | null {
  const text = userText.toLowerCase();
  const ctx: RuleContext = { text, hub: detectHubMention(text, lastHub), modelVersion };

  for (const rule of RULES) {
    if (rule.signals.every((signal) => signal(ctx))) {
      return rule.action(ctx);
    }
  }

  return null;
}

// ─────────────────────────────────────────────
// LOOK INSIDE A FILE — read / find / edit
// ─────────────────────────────────────────────
//
// A second, small rule table for actually reaching into a connected
// file's content instead of just checking connection status:
//
//   READ_WORDS + FIND_WORDS  → does X exist in file Y? (peek)
//   EDIT_WORDS               → change X in file Y to Z (edit)
//
// Both are two-step: peek asks for confirmation before showing content
// (App.tsx owns that pending step), and edit asks for the missing
// value if "to ..." wasn't given.
//
// Neither requires an exact filename. "Check inside the plugin",
// "what is inside?", and "edit it" all work too — resolveItem() below
// falls back to whatever file was last talked about (context.lastItem,
// passed in by App.tsx) or, failing that, the one connected file if
// there's only one.

export const READ_WORDS = ["check", "read", "say", "tell me", "what is in", "what is inside", "what's in", "what's inside", "show me"];
export const FIND_WORDS = ["where is", "where are", "find", "locate", "look for"];
export const EDIT_WORDS = ["change", "correct", "edit", "fix", "re-edit", "re edit"];

const LOOKUP_WORDS = [...READ_WORDS, ...FIND_WORDS];

// Words stripped out of the leftover text when figuring out what's
// actually being searched for, so "the plugin"/"it" don't get treated
// as search terms themselves.
const GENERIC_REFS = ["the plugin", "the file", "the document", "plugin", "file", "document", "it", "that", "this"];

export interface ItemRef {
  hub: HubId;
  itemId: string;
  fileName: string;
}

export interface ResolveContext {
  /** The file Anna and the user were just talking about, if any. */
  lastItem?: ItemRef | null;
}

type ItemResolution =
  | { kind: "found"; hub: HubId; item: ConnectedItem }
  | { kind: "ambiguous"; options: ItemRef[] }
  | { kind: "empty" };

/**
 * Figures out which connected file a message is about: an explicit
 * filename wins if one's mentioned; otherwise fall back to the file
 * from context (whatever "it" last referred to), then to the single
 * connected file if there's only one, then give up (ambiguous/empty).
 */
function resolveItem(text: string, context?: ResolveContext): ItemResolution {
  const explicit = findConnectedItemByFilename(text);
  if (explicit) return { kind: "found", hub: explicit.hub, item: explicit.item };

  if (context?.lastItem) {
    const state = loadPluginState();
    const item = state[context.lastItem.hub].find((i) => i.id === context.lastItem!.itemId);
    if (item) return { kind: "found", hub: context.lastItem.hub, item };
  }

  const items = listReadableItems();
  if (items.length === 0) return { kind: "empty" };
  if (items.length === 1) return { kind: "found", hub: items[0].hub, item: items[0].item };

  return { kind: "ambiguous", options: items.map(({ hub, item }) => ({ hub, itemId: item.id, fileName: item.fileName })) };
}

function stripReferenceWords(text: string, item: ConnectedItem): string {
  const stem = item.fileName.toLowerCase().replace(/\.[a-z0-9]+$/, "");
  let result = text.replace(item.fileName.toLowerCase(), " ").replace(stem, " ");

  for (const ref of GENERIC_REFS) {
    result = result.replace(new RegExp(`\\b${ref.replace(/\s+/g, "\\s+")}\\b`, "g"), " ");
  }

  return result
    .replace(/\b(in|inside|if|exists?|about|the|my)\b/g, " ")
    .replace(/[^a-z0-9À-ÖØ-öø-ÿ\s]/g, " ") // drop stray punctuation ("?", etc.) so it can't masquerade as a search target
    .replace(/\s+/g, " ")
    .trim();
}

/** Is this just a generic stand-in ("file", "the plugin", "it"...) rather than a real target? */
function isGenericTarget(target: string): boolean {
  const normalized = target.trim().toLowerCase();
  return normalized === "" || GENERIC_REFS.includes(normalized);
}

// ---- peek (read/find) --------------------------------------------------

export interface PeekConfirm {
  kind: "confirm";
  reply: string;
  hub: HubId;
  itemId: string;
  fileName: string;
  snippet: string;
}
export interface PeekNotFound {
  kind: "not-found";
  reply: string;
}
export type PeekResult = PeekConfirm | PeekNotFound;

/**
 * "check in resume.pdf if my email is correct", "what is inside
 * insurance-policy.pdf about the deductible", or just "what is
 * inside?" / "read it" once a file's already been the topic.
 */
export function getPeekIntent(userText: string, context?: ResolveContext): PeekResult | null {
  const text = userText.toLowerCase();
  // Longest match wins — "what is in" is a prefix of "what is inside",
  // and picking the shorter one first would mangle the replacement below.
  const usedWord = LOOKUP_WORDS.filter((w) => text.includes(w)).sort((a, b) => b.length - a.length)[0];
  if (!usedWord) return null;

  const resolution = resolveItem(text, context);

  // Nothing connected at all — a bare "check"/"find" mention on its
  // own isn't a strong enough signal this is about the plugin system,
  // so defer to normal conversation instead of claiming the message.
  if (resolution.kind === "empty") return null;

  if (resolution.kind === "ambiguous") {
    const names = resolution.options.map((o) => o.fileName).join(", ");
    return { kind: "not-found", reply: `Which one do you mean — ${names}?` };
  }

  const { hub, item } = resolution;
  if (!item.readable) {
    return { kind: "not-found", reply: `"${item.fileName}" isn't readable as text, so I can't check inside it.` };
  }

  const target = stripReferenceWords(text.replace(usedWord, " "), item);
  // Only actually search if the leftover text has a real term in it —
  // "can you see" survives stripping as non-empty text, but every word
  // in it is filler, so it's really a generic "show me what's there".
  const snippet = hasSearchableTerms(target) ? searchWithinItem(hub, item.id, target) : truncateText(item.content);

  if (!snippet) {
    return {
      kind: "not-found",
      reply: `That doesn't exist in "${item.fileName}" — you should probably plug in another one.`,
    };
  }

  return {
    kind: "confirm",
    reply: "I can see that's currently in the file — want me to bring it up real quick?",
    hub,
    itemId: item.id,
    fileName: item.fileName,
    snippet,
  };
}

// ---- edit ---------------------------------------------------------------

export interface EditClarify {
  kind: "clarify";
  reply: string;
  hub: HubId;
  itemId: string;
  fileName: string;
  /** Empty string means BOTH target and value are still needed. */
  target: string;
}
export interface EditNotFound {
  kind: "not-found";
  reply: string;
}
export interface EditReady {
  kind: "ready";
  reply: string;
  hub: HubId;
  itemId: string;
  fileName: string;
  target: string;
  newValue: string;
}
export type EditResult = EditClarify | EditNotFound | EditReady;

const EDIT_WORD_PATTERN = EDIT_WORDS.map((w) => w.replace(" ", "[ -]?")).join("|");
const EDIT_WITH_VALUE = new RegExp(`^(?:${EDIT_WORD_PATTERN})\\s+(?:the\\s+)?(.+?)\\s+in\\s+(.+?)\\s+to\\s+(.+)$`, "i");
const EDIT_WITHOUT_VALUE = new RegExp(`^(?:${EDIT_WORD_PATTERN})\\s+(?:the\\s+)?(.+?)\\s+in\\s+(.+)$`, "i");
const EDIT_BARE = new RegExp(`^(?:${EDIT_WORD_PATTERN})\\s+(?:it|that|this|the file|the plugin|the document)$`, "i");
// No "in <file>" clause at all — relies entirely on context (lastItem,
// or the single connected file) to know which file is meant.
const CONTEXTUAL_EDIT_WITH_VALUE = new RegExp(`^(?:${EDIT_WORD_PATTERN})\\s+(?:the\\s+|my\\s+)?(.+?)\\s+to\\s+(.+)$`, "i");
const CONTEXTUAL_EDIT_TARGET_ONLY = new RegExp(`^(?:${EDIT_WORD_PATTERN})\\s+(?:the\\s+|my\\s+)?(.+)$`, "i");

// "can you", "could you", "please", etc. up front — strip so the
// anchored patterns above still match natural phrasing.
const LEADING_FILLER = /^(?:can|could|would)\s+you\s+|^(?:please|hey|so|ok|okay|um+|well)\s+/i;

function stripLeadingFiller(text: string): string {
  let result = text.trim();
  let prev: string;
  do {
    prev = result;
    result = result.replace(LEADING_FILLER, "").trim();
  } while (result !== prev);
  return result;
}

function fileNotFoundReply(resolution: ItemResolution, fileQuery: string): string | null {
  if (resolution.kind === "found") return null;
  if (resolution.kind === "ambiguous") {
    const names = resolution.options.map((o) => o.fileName).join(", ");
    return `Which file do you want me to edit — ${names}?`;
  }
  return `I couldn't find a file matching "${fileQuery.trim()}" plugged in — check the name and try again.`;
}

function askForBoth(hub: HubId, item: ConnectedItem): EditClarify {
  return {
    kind: "clarify",
    reply: `Edit what in "${item.fileName}", and to what exactly?`,
    hub,
    itemId: item.id,
    fileName: item.fileName,
    target: "",
  };
}

/**
 * Resolves a file purely from context (lastItem / single connected
 * file) — used by the patterns below that don't have a filename
 * clause at all. Returns:
 *  - the found file, or
 *  - `null` if nothing's connected at all (defer to normal
 *    conversation — a bare "edit it" isn't a strong enough signal on
 *    its own when there's nothing to reference), or
 *  - a ready-to-return EditResult if it's genuinely ambiguous.
 */
function resolveFromContextOnly(context: ResolveContext | undefined): { hub: HubId; item: ConnectedItem } | EditResult | null {
  const resolution = resolveItem("", context);
  if (resolution.kind === "empty") return null;
  if (resolution.kind === "ambiguous") {
    const names = resolution.options.map((o) => o.fileName).join(", ");
    return { kind: "not-found", reply: `Which file do you want me to edit — ${names}?` };
  }
  return { hub: resolution.hub, item: resolution.item };
}

/**
 * "change my email in resume.pdf to john@newmail.com" → ready to edit.
 * "fix my email in resume.pdf" (no "to ...") → clarify: to what?
 * "can you edit it?" / "edit the file in the plugin" → clarify: edit
 * what, to what exactly? (no real target was actually given)
 * "edit the name" / "change my email" → clarify: to what exactly?
 * (no filename at all — resolved from context)
 */
export function getEditIntent(userText: string, context?: ResolveContext): EditResult | null {
  const cleaned = stripLeadingFiller(userText).replace(/[?!.]+$/, "").trim();

  const withValue = cleaned.match(EDIT_WITH_VALUE);
  if (withValue) {
    const [, target, fileQuery, newValue] = withValue;
    const resolution = resolveItem(fileQuery.toLowerCase(), context);
    const notFoundReply = fileNotFoundReply(resolution, fileQuery);
    if (notFoundReply) return { kind: "not-found", reply: notFoundReply };

    const { hub, item } = resolution as { kind: "found"; hub: HubId; item: ConnectedItem };
    return {
      kind: "ready",
      reply: `Editing "${item.fileName}": updating "${target.trim()}" to "${newValue.trim()}"…`,
      hub,
      itemId: item.id,
      fileName: item.fileName,
      target: target.trim(),
      newValue: newValue.trim(),
    };
  }

  const withoutValue = cleaned.match(EDIT_WITHOUT_VALUE);
  if (withoutValue) {
    const [, target, fileQuery] = withoutValue;
    const resolution = resolveItem(fileQuery.toLowerCase(), context);
    const notFoundReply = fileNotFoundReply(resolution, fileQuery);
    if (notFoundReply) return { kind: "not-found", reply: notFoundReply };

    const { hub, item } = resolution as { kind: "found"; hub: HubId; item: ConnectedItem };

    // "edit the file in the plugin" — "file" isn't a real target, it's
    // just echoing the generic reference. Treat it the same as if no
    // target had been given at all.
    if (isGenericTarget(target)) return askForBoth(hub, item);

    return {
      kind: "clarify",
      reply: `Edit "${target.trim()}" to what exactly?`,
      hub,
      itemId: item.id,
      fileName: item.fileName,
      target: target.trim(),
    };
  }

  const bare = cleaned.match(EDIT_BARE);
  if (bare) {
    const resolved = resolveFromContextOnly(context);
    if (resolved === null) return null;
    if ("reply" in resolved) return resolved;
    return askForBoth(resolved.hub, resolved.item);
  }

  // "change my email to john@new.com" — target + value, no filename.
  const contextualWithValue = cleaned.match(CONTEXTUAL_EDIT_WITH_VALUE);
  if (contextualWithValue) {
    const [, target, newValue] = contextualWithValue;
    if (!isGenericTarget(target)) {
      const resolved = resolveFromContextOnly(context);
      if (resolved === null) return null;
      if ("reply" in resolved) return resolved;
      return {
        kind: "ready",
        reply: `Editing "${resolved.item.fileName}": updating "${target.trim()}" to "${newValue.trim()}"…`,
        hub: resolved.hub,
        itemId: resolved.item.id,
        fileName: resolved.item.fileName,
        target: target.trim(),
        newValue: newValue.trim(),
      };
    }
    // Target was generic ("change it to X") — fall through below;
    // we know a value but not a field, which isn't worth guessing at.
  }

  // "edit the name" / "change my email" — just a target, no filename.
  const contextualTargetOnly = cleaned.match(CONTEXTUAL_EDIT_TARGET_ONLY);
  if (contextualTargetOnly) {
    const [, target] = contextualTargetOnly;
    const resolved = resolveFromContextOnly(context);
    if (resolved === null) return null;
    if ("reply" in resolved) return resolved;

    if (isGenericTarget(target)) return askForBoth(resolved.hub, resolved.item);

    return {
      kind: "clarify",
      reply: `Sure. What should I change "${target.trim()}" to?`,
      hub: resolved.hub,
      itemId: resolved.item.id,
      fileName: resolved.item.fileName,
      target: target.trim(),
    };
  }

  return null;
}