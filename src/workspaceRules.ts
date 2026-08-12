// src/workspaceRules.ts
//
// The keyword rules Anna uses to turn a typed command in the
// workspace orb into a concrete action. This is deliberately NOT a
// general-purpose LLM call — it's a small, predictable rule table so
// "open the invoice", "change the name to Praise", "save" etc. always
// resolve to the exact same behaviour instead of Anna doing something
// unpredictable to a live document.
//
// Anything that doesn't match a rule falls through to `unknown`, and
// the caller decides what to do with that (usually: ask Anna's normal
// fill-in-the-blanks pass to take a swing at it, or just say she
// didn't catch it).

export type WorkspaceActionType =
  | "switch_file"
  | "fill_fields"
  | "save"
  | "download"
  | "find_replace"
  | "create_file"
  | "create_project"
  | "unknown";

export interface WorkspaceAction {
  type: WorkspaceActionType;
  /** For switch_file: the best-guess file/project name the user named. */
  targetFileName?: string;
  /** For find_replace: what to look for and what to put in its place. */
  find?: string;
  replace?: string;
  /** For create_file/create_project: the name given, if any. Missing
   *  for create_project means "ask the user for a name". */
  name?: string;
}

// Longest phrases first so "switch to" wins over the bare "switch".
const SWITCH_PHRASES = [
  "switch to",
  "switch open",
  "pull up",
  "open up",
  "go to",
  "show me",
  "switch",
  "open",
  "display",
];

const SAVE_PHRASES = [
  "save changes",
  "save this",
  "save it",
  "save now",
  "save",
];

const DOWNLOAD_PHRASES = [
  "download this",
  "download it",
  "download the file",
  "download",
];

const FILL_PHRASES = [
  "fill this in",
  "fill it in",
  "fill in",
  "autofill",
  "auto fill",
  "auto-fill",
  "fill",
  "complete this",
];

const REPLACE_PATTERN =
  /^(?:change|replace|set|update|make)\s+(.+?)\s+(?:to|with|as)\s+(.+)$/i;

const CREATE_FILE_PATTERN =
  /^(?:create|make|start|new)\s+(?:a\s+|an\s+)?(?:new\s+)?file\b(?:\s+(?:called|named)\s+(.+)|\s+(.+))?$/i;

const CREATE_PROJECT_PATTERN =
  /^(?:create|make|start|new)\s+(?:a\s+|an\s+)?(?:new\s+)?project\b(?:\s+(?:called|named)\s+(.+)|\s+(.+))?$/i;

function stripTrailingPunctuation(text: string) {
  return text.replace(/[.!?]+$/, "").trim();
}

export function matchWorkspaceRule(rawInput: string): WorkspaceAction {
  const input = stripTrailingPunctuation(rawInput.trim());
  const lower = input.toLowerCase();

  const createProjectMatch = input.match(CREATE_PROJECT_PATTERN);
  if (createProjectMatch) {
    const name = (createProjectMatch[1] ?? createProjectMatch[2] ?? "").trim();
    return { type: "create_project", name: name || undefined };
  }

  const createFileMatch = input.match(CREATE_FILE_PATTERN);
  if (createFileMatch) {
    const name = (createFileMatch[1] ?? createFileMatch[2] ?? "").trim();
    return { type: "create_file", name: name || undefined };
  }

  for (const phrase of SWITCH_PHRASES) {
    if (lower === phrase) continue; // "open" with nothing after it isn't a switch
    if (lower.startsWith(`${phrase} `)) {
      const targetFileName = input.slice(phrase.length).trim();
      if (targetFileName) {
        return { type: "switch_file", targetFileName };
      }
    }
  }

  if (SAVE_PHRASES.some((phrase) => lower === phrase || lower.startsWith(phrase))) {
    return { type: "save" };
  }

  if (DOWNLOAD_PHRASES.some((phrase) => lower === phrase || lower.startsWith(phrase))) {
    return { type: "download" };
  }

  if (FILL_PHRASES.some((phrase) => lower === phrase || lower.startsWith(phrase))) {
    return { type: "fill_fields" };
  }

  const replaceMatch = input.match(REPLACE_PATTERN);
  if (replaceMatch) {
    return {
      type: "find_replace",
      find: replaceMatch[1].trim(),
      replace: replaceMatch[2].trim(),
    };
  }

  return { type: "unknown" };
}

/** A short, human explanation of the recognized keywords — shown the
 *  first time a user opens the command bar, or when Anna doesn't
 *  understand something. */
export const WORKSPACE_RULE_HINT =
  "Try things like \"open <file>\", \"switch to <file>\", \"change X to Y\", \"fill this in\", \"create a file called X\", \"create a project called X\", or \"save\".";
