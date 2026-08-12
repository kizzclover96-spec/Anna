// conversationContext.ts
//
// The layer that sits ABOVE prompts.ts / rules.ts / hubIntents.ts.
//
// Problem this solves: previously, once the user started talking about
// something ("can you see my CV?"), a short follow-up like "what is
// that?" had no memory of the topic — it just matched the bare keyword
// "what" in prompts.ts's generic confusion group and replied "Wait,
// what happened?" instead of actually answering about the CV.
//
// This module tracks *what the conversation is currently about* — the
// topic — independently of the more narrow "lastItem" (which only gets
// set once a specific file has actually been resolved). A topic is set
// the moment a hub is mentioned/discussed at all, and it persists
// across turns until the user clearly moves on to something else.
//
// App.tsx is expected to:
//   1. classifyIntent(text) to know what kind of message this is
//   2. read context.topic / context.activePlugin as the "lastHub" fed
//      into detectHub / getHubIntent / getPeekIntent / getEditIntent,
//      so those already-context-aware helpers keep resolving pronouns
//      ("it", "that", "there") against the right hub
//   3. call withTopic(...) / withItem(...) to update the context after
//      each exchange
//   4. use isBareReferenceQuestion(text) to recognize short follow-ups
//      ("what?", "what is that", "why", "and that one?") that should
//      never be allowed to fall through to the generic prompts.ts
//      keyword bank while a topic is active — those always belong to
//      whatever's currently being discussed.

import type { HubId } from "./plugins";
import type { ItemRef } from "./rules";

// ─────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────

/** What the conversation is currently "about". Mirrors the 4 plugin
 *  hubs, plus "general" for ordinary small talk with no hub involved. */
export type TopicType = HubId | "general" | null;

export type MessageIntent =
  | "greeting"
  | "question"
  | "command"
  | "confirmation"
  | "rejection"
  | "follow-up"
  | "topic-change"
  | "unknown";

export interface ConversationContext {
  /** Whichever hub (if any) is currently the subject of conversation. */
  topic: TopicType;
  /** Same as topic when topic is a real hub — kept separate so callers
   *  that only care about "plugin routing" don't need to special-case
   *  "general" / null themselves. */
  activePlugin: HubId | null;
  /** The specific file last resolved/discussed, if any. */
  lastItem: ItemRef | null;
  /** Free-text label for what's being discussed within the topic
   *  (e.g. "work experience"), for nicer follow-up replies. Optional —
   *  most callers can leave this alone. */
  lastSubject: string | null;
  /** How many turns in a row have stayed on the same topic — handy for
   *  deciding when a topic has gone stale. */
  turnsOnTopic: number;
}

export function createInitialContext(): ConversationContext {
  return {
    topic: null,
    activePlugin: null,
    lastItem: null,
    lastSubject: null,
    turnsOnTopic: 0,
  };
}

// ─────────────────────────────────────────────
// INTENT CLASSIFICATION
// ─────────────────────────────────────────────

const GREETING_PATTERN = /^(hi|hey|hello|yo|sup|what's up|whats up|good (morning|afternoon|evening))\b/i;

const CONFIRMATION_PATTERN = /\b(yes|yeah|yep|yup|sure|please|go ahead|show me|bring it up|ok|okay|correct|right|do it)\b/i;
const REJECTION_PATTERN = /\b(no|nah|nope|never ?mind|stop|don'?t)\b/i;

// Command-ish verbs at the start of a message — "change", "edit", "fill", "open"...
const COMMAND_PATTERN = /^(change|edit|fix|correct|open|fill|go to|search|find|browse|click|move|type|copy|paste|switch|control|show|take)\b/i;

// Real question words / phrasings, anywhere in the message.
const QUESTION_PATTERN = /\b(what|what's|whats|why|how|when|where|who|which|is there|is that|is this|does it|do you|can you|could you)\b/i;

// Explicit signals that the user is deliberately steering away from
// whatever topic was active — "actually, forget the CV", "instead",
// "what about my insurance", "never mind that, ...".
const TOPIC_CHANGE_PATTERN = /\b(actually,?\s|forget (that|it|the)|instead|on second thought|switch to|never ?mind that|what about|let'?s talk about|talk about something else)\b/i;

/**
 * Classifies the *kind* of message this is (question, command,
 * confirmation, ...) — independent of which topic it belongs to.
 * Order matters: topic-change and confirmation/rejection are checked
 * before the more general question/command buckets since they're more
 * specific signals.
 */
export function classifyIntent(userText: string): MessageIntent {
  const text = userText.trim().toLowerCase();
  if (!text) return "unknown";

  if (TOPIC_CHANGE_PATTERN.test(text)) return "topic-change";
  if (GREETING_PATTERN.test(text) && text.split(" ").length <= 4) return "greeting";

  // Short, standalone "yes"/"no"-shaped replies read as confirmation /
  // rejection; longer sentences that merely *contain* "yes" ("yes but
  // where is it") are better treated as a follow-up question instead.
  const isShort = text.split(/\s+/).length <= 4;
  if (isShort && CONFIRMATION_PATTERN.test(text)) return "confirmation";
  if (isShort && REJECTION_PATTERN.test(text)) return "rejection";

  if (COMMAND_PATTERN.test(text)) return "command";
  if (QUESTION_PATTERN.test(text) || text.endsWith("?")) return "question";

  return "unknown";
}

// ─────────────────────────────────────────────
// BARE / REFERENCE-ONLY QUESTIONS
// ─────────────────────────────────────────────
//
// Messages like "what?", "what is that", "why", "and that one?" carry
// almost no content of their own — they only make sense relative to
// whatever's already being discussed. These must NEVER be allowed to
// fall through to prompts.ts's generic keyword bank (which would treat
// a bare "what" as confusion/surprise) while a topic is active.

const BARE_REFERENCE_WHOLE = new Set([
  "what", "what?", "what is that", "what's that", "whats that",
  "what is this", "what's this", "whats this", "what is it", "what's it",
  "why", "why?", "why is that", "why's that", "how so", "and that",
  "and that one", "what about it", "what about that", "tell me more",
  "go on", "and", "what else",
]);

export function isBareReferenceQuestion(userText: string): boolean {
  const text = userText.trim().toLowerCase().replace(/\s+/g, " ");
  if (BARE_REFERENCE_WHOLE.has(text)) return true;
  // Very short (<=3 word) messages that are still recognizably
  // questions ("what is it?") but carry no noun of their own.
  const words = text.replace(/[?.!]/g, "").split(" ").filter(Boolean);
  if (words.length > 4) return false;
  return /^(what|why|how)\b/.test(text) && !/\b(cv|resume|résumé|file|document|email|website|screen|computer|clipboard)\b/.test(text);
}

// ─────────────────────────────────────────────
// CONTEXT UPDATES
// ─────────────────────────────────────────────
//
// All updates are immutable — callers hold the context in React state
// and pass the previous value in, getting a new one back.

/** Sets/refreshes the active topic (e.g. once a hub has been detected
 *  or discussed), bumping or resetting the on-topic turn counter. */
export function withTopic(context: ConversationContext, topic: TopicType): ConversationContext {
  const sameTopic = context.topic === topic;
  return {
    ...context,
    topic,
    activePlugin: topic === "general" || topic === null ? null : topic,
    turnsOnTopic: sameTopic ? context.turnsOnTopic + 1 : 1,
  };
}

/** Pins down a specific resolved file — also (re)confirms its hub as the topic. */
export function withItem(context: ConversationContext, item: ItemRef | null): ConversationContext {
  if (!item) return { ...context, lastItem: null };
  return withTopic({ ...context, lastItem: item }, item.hub);
}

export function withSubject(context: ConversationContext, subject: string | null): ConversationContext {
  return { ...context, lastSubject: subject };
}

/** Explicit "the user has clearly moved on" reset — keeps lastItem
 *  cleared too, since a new topic shouldn't inherit the old file. */
export function clearTopic(context: ConversationContext): ConversationContext {
  return { ...context, topic: null, activePlugin: null, lastItem: null, lastSubject: null, turnsOnTopic: 0 };
}
