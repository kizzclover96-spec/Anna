// actions.ts
//
// Anna's response engine.
//
// Priority:
// 1. Special actions / capabilities (form fill, plugin status, hub Q&A)
// 2. Learned knowledge
// 3. Strongest scripted intent
// 4. null → UI can ask Anna to learn
//
// The matcher deliberately avoids naive "first keyword wins" behaviour.
// More specific phrases receive higher priority than short/general phrases.

import { promptGroups } from "./prompts";
import { randomFiller } from "./personality";
import { matchKnowledge } from "./knowledgeApi";
import { getHubIntent } from "./hubIntents";
import { evaluateRules } from "./rules";


function pickRandom<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}


// ─────────────────────────────────────────────
// TEXT NORMALIZATION
// ─────────────────────────────────────────────

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ");
}


// ─────────────────────────────────────────────
// SAFE KEYWORD MATCHING
// ─────────────────────────────────────────────
//
// We don't want:
// "no" to match "nothing"
// "oh" to match "who"
// "hi" to match "this"
//
// Phrases are matched normally.
// Single words use word boundaries.
//

function keywordMatches(text: string, keyword: string): boolean {
  const normalizedKeyword = normalizeText(keyword);

  if (!normalizedKeyword) return false;

  // Multi-word phrases can safely use includes().
  if (normalizedKeyword.includes(" ")) {
    return text.includes(normalizedKeyword);
  }

  // Single words must be actual words.
  const escaped = normalizedKeyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const regex = new RegExp(`\\b${escaped}\\b`, "i");

  return regex.test(text);
}


// ─────────────────────────────────────────────
// FORM FILL INTENT
// ─────────────────────────────────────────────

const FORM_FILL_KEYWORDS = [
  "fill something out",
  "fill this out",
  "fill it out",
  "fill that out",
  "fill out this",
  "fill out the",
  "fill in this",
  "fill this in",
  "fill something in",
  "fill in something",
  "help me fill",
  "can you fill",
  "fill out a form",
  "fill out this form",
  "fill in the form",
  "complete this form",
  "complete the form",
  "complete this",
];

// A broader set of "I need help with a document/question" openers —
// these no longer jump straight to screen-sharing. Instead they kick
// off the location question ("is this on your screen, or somewhere
// else?") in App.tsx, since Anna needs to know where to look before
// she can offer the right next step.
const ASSIST_REQUEST_KEYWORDS = [
  ...FORM_FILL_KEYWORDS,
  "check this out",
  "check it out",
  "help me answer",
  "help answer this",
  "answer this for me",
  "help me with this question",
  "help me with this form",
  "help me with this document",
  "look at this",
  "go through this with me",
  "can you look at this",
  "can you check this",
  "can you help me with this",
  "work through this with me",
  "fill the form",
  "fill the document",
  "fill the question",
  "fill this document",
  "fill this question",
  "fill this form",
  "help me fill this",
  "help me fill out this",
  "help me fill in this",
  "help me complete this",
  "help me complete the form",
  "fill it",
  "fill it out"
];

export function isAssistRequest(userText: string): boolean {
  const text = normalizeText(userText);
  return ASSIST_REQUEST_KEYWORDS.some((keyword) => keywordMatches(text, keyword));
}


// ─────────────────────────────────────────────
// OPEN WORKSPACE INTENT
// ─────────────────────────────────────────────

const OPEN_WORKSPACE_KEYWORDS = [
  "open workspace",
  "open the workspace",
  "open your workspace",
  "open up the workspace",
  "open up workspace",
  "go to the workspace",
  "go to workspace",
  "open dashboard",
  "open the dashboard",
  "open your dashboard",
  "open workplace",
  "open the workplace",
  "open your workplace",
  "pull up workspace",
  "pull up the workspace",
  "pull up your workspace",
  "pull up dashboard",
  "pull up the dashboard",
  "pull up workspace",
  "pull up your workspace",
  "pull up my workspace",
  "pull up my workplace",
  "pull up my dashboard",
];

export function isOpenWorkspaceRequest(userText: string): boolean {
  const text = normalizeText(userText);
  return OPEN_WORKSPACE_KEYWORDS.some((keyword) => keywordMatches(text, keyword));
}


export interface FormFillIntent {
  reply: string;
  needsScreenShare: boolean;
  needsEdit: boolean;
}


const ONE_ZERO_REPLIES = [
  "Sure — share your screen with me and I'll take a look. On this version I can see the form, but I can't click or type into it yet.",
  "Absolutely. Share your screen and I'll help you understand the form. I can look at it, but I can't edit the fields myself on this version.",
];


const FIFTEEN_THREE_REPLIES = [
  "Yep. Share your screen and I'll take a look at the form. Once I understand the fields, I can help fill them in.",
  "Got you. Share your screen and I'll work through the form with you.",
  "Sure thing. Share your screen and I'll help you fill out the form. But ensure you turn on my extention in the tab so i can manualy write if do things for you."
];


export function isFormFillRequest(userText: string): boolean {
  const text = normalizeText(userText);
  return FORM_FILL_KEYWORDS.some((keyword) => keywordMatches(text, keyword));
}

export function getFormFillIntent(
  userText: string,
  modelVersion: string
): FormFillIntent | null {

  if (!isFormFillRequest(userText)) {
    return null;
  }

  const isEditCapable = modelVersion === "15.3";

  if (isEditCapable) {
    return {
      reply: pickRandom(FIFTEEN_THREE_REPLIES),
      needsScreenShare: true,
      needsEdit: true,
    };
  }

  return {
    reply: pickRandom(ONE_ZERO_REPLIES),
    needsScreenShare: true,
    needsEdit: false,
  };
}


// ─────────────────────────────────────────────
// FILLER
// ─────────────────────────────────────────────

function withOccasionalFiller(reply: string): string {

  const shouldUseFiller = Math.random() < 0.25;

  if (!shouldUseFiller) {
    return reply;
  }

  return `${randomFiller()} ${reply.charAt(0).toLowerCase()}${reply.slice(1)}`;
}


// ─────────────────────────────────────────────
// INTENT SCORING
// ─────────────────────────────────────────────
//
// Instead of:
//
// "first matching group wins"
//
// we do:
//
// "find every possible group → score them → strongest intent wins"
//
// Longer/more specific keywords receive more points.
//

interface MatchResult {
  groupIndex: number;
  score: number;
  matchedKeywords: string[];
}


function scoreGroup(
  text: string,
  keywords: string[],
  groupIndex: number
): MatchResult | null {

  const matchedKeywords = keywords.filter((keyword) =>
    keywordMatches(text, keyword)
  );

  if (matchedKeywords.length === 0) {
    return null;
  }

  let score = 0;

  for (const keyword of matchedKeywords) {

    const normalizedKeyword = normalizeText(keyword);

    // Longer phrases are more specific.
    if (normalizedKeyword.includes(" ")) {
      score += 10 + normalizedKeyword.split(" ").length * 2;
    } else {
      score += 3;
    }

    // Extra reward for longer words.
    if (normalizedKeyword.length >= 8) {
      score += 2;
    }
  }

  return {
    groupIndex,
    score,
    matchedKeywords,
  };
}


// ─────────────────────────────────────────────
// MAIN RESPONSE ENGINE
// ─────────────────────────────────────────────
//
// modelVersion defaults to "1.00" so any caller that doesn't yet know
// which model is selected (or doesn't care) still works — but callers
// that DO know the version (App.tsx, CompanionOrb) should pass it in,
// since it gates the form-fill and plugin capabilities below.

export function getResponse(userText: string, modelVersion: string = "1.00"): string | null {

  const text = normalizeText(userText);

  if (!text) {
    return null;
  }


  // ───────────────────────────────────────────
  // 1. SPECIAL CAPABILITIES FIRST
  // ───────────────────────────────────────────

  const formIntent = getFormFillIntent(text, modelVersion);

  if (formIntent) {
    return formIntent.reply;
  }

  // The simple if→action rule table: status-style questions like
  // "is the CV plugin connected?" or "how many plugins are connected?"
  // Checked before the richer hub Q&A below, since a status question
  // wants a yes/no or a count, not a content search.
  const ruleResult = evaluateRules(text, modelVersion);

  if (ruleResult) {
    return ruleResult.reply;
  }

  // Anything that looks like it's asking about (or wants Anna to use)
  // one of her four plugin hubs — Personal, Files, Web, Computer.
  // getHubIntent handles the 15.3 gate, the "not connected yet" nudge,
  // and pulling matching content out of connected files.
  const hubIntent = getHubIntent(text, modelVersion);

  if (hubIntent) {
    return hubIntent.reply;
  }


  // ───────────────────────────────────────────
  // 2. LEARNED KNOWLEDGE
  // ───────────────────────────────────────────

  const learned = matchKnowledge(text);

  if (learned) {
    return withOccasionalFiller(learned);
  }


  // ───────────────────────────────────────────
  // 3. FIND ALL MATCHING INTENTS
  // ───────────────────────────────────────────

  const matches: MatchResult[] = [];

  promptGroups.forEach((group, index) => {

    const result = scoreGroup(
      text,
      group.keywords,
      index
    );

    if (result) {
      matches.push(result);
    }
  });


  // Nothing matched.
  if (matches.length === 0) {
    return null;
  }


  // ───────────────────────────────────────────
  // 4. STRONGEST INTENT WINS
  // ───────────────────────────────────────────

  matches.sort((a, b) => b.score - a.score);

  const strongestMatch = matches[0];

  const matchedGroup = promptGroups[strongestMatch.groupIndex];

  return withOccasionalFiller(
    pickRandom(matchedGroup.replies)
  );
}


// ─────────────────────────────────────────────
// TYPING DELAY
// ─────────────────────────────────────────────

export function typingDelay(): number {
  return 500 + Math.random() * 700;
}