// formEngine.ts
//
// Anna never invents a value: a field either resolves from something
// actually connected (profile / Personal / Files plug-ins) with a
// source + confidence attached, or it comes back unresolved and the
// UI has to leave it for the user to fill in themselves.
//
// (This used to also contain a pdf-lib pipeline that read a PDF's
// real AcroForm fields and wrote answers back into the file directly.
// That auto-fill feature has been removed — PDFs now just display
// natively in the workspace, exactly as they are.)

import { loadProfile } from "./profile";
import { searchPluginFiles, extractTerms } from "./plugins";

// ─────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────

export type FieldSource = "personal" | "files" | "manual";
export type Confidence = "high" | "medium" | "low";

// ─────────────────────────────────────────────
// FILE TYPE HELPERS
// ─────────────────────────────────────────────

export function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

export function isImageFile(file: File): boolean {
  return file.type.startsWith("image/");
}

// ─────────────────────────────────────────────
// FIND USER INFORMATION → MAP TO FIELD
// ─────────────────────────────────────────────

/** Fields Anna should NEVER guess at from a fuzzy content match —
 *  getting one of these subtly wrong (wrong DOB format, an old
 *  address, someone else's name fragment) is worse than just asking.
 *  These always come back unresolved unless recognized exactly. */
const NEVER_GUESS = /\b(date of birth|birth ?date|dob|address|street|city|zip|postal|gender|sex|pronouns|signature|ssn|social security|passport|marital status|nationality)\b/i;

interface Recognizer {
  test: RegExp;
  resolve: () => { value: string; source: FieldSource; confidence: Confidence } | null;
}

function buildRecognizers(): Recognizer[] {
  const profile = loadProfile();

  return [
    {
      test: /\b(full\s*name|applicant('?s)?\s*name|^name$|your\s*name)\b/i,
      resolve: () => (profile?.name ? { value: profile.name, source: "personal", confidence: "high" } : null),
    },
    {
      test: /\bfirst\s*name|given\s*name\b/i,
      resolve: () =>
        profile?.name ? { value: profile.name.trim().split(/\s+/)[0], source: "personal", confidence: "medium" } : null,
    },
    {
      test: /\blast\s*name|surname|family\s*name\b/i,
      resolve: () => {
        if (!profile?.name) return null;
        const parts = profile.name.trim().split(/\s+/);
        return parts.length > 1
          ? { value: parts[parts.length - 1], source: "personal", confidence: "medium" }
          : null;
      },
    },
    {
      test: /\be[- ]?mail\b/i,
      resolve: () => (profile?.email ? { value: profile.email, source: "personal", confidence: "high" } : null),
    },
    {
      test: /\bage\b/i,
      resolve: () => (profile?.age ? { value: profile.age, source: "personal", confidence: "medium" } : null),
    },
  ];
}

/**
 * Tries to find a value for a human-readable field label. Checks the
 * saved profile first (exact, high-confidence), then falls back to a
 * generic search across connected Personal/Files content (a snippet
 * match — lower confidence, since it's keyword proximity rather than
 * a structured fact). NEVER_GUESS fields skip straight to `null` so
 * they always get asked about explicitly instead.
 */
export function findInformation(label: string): { value: string; source: FieldSource; confidence: Confidence } | null {
  // Try exact recognizers FIRST — "Email Address" legitimately contains
  // the word "address", but it's an email field, not a mailing address.
  // Only fall back to the NEVER_GUESS block once no recognizer claimed
  // it, so a real "Mailing Address" (no recognizer exists for it) still
  // correctly refuses to guess.
  for (const recognizer of buildRecognizers()) {
    if (recognizer.test.test(label)) {
      const hit = recognizer.resolve();
      if (hit) return hit;
    }
  }

  if (NEVER_GUESS.test(label)) return null;

  if (extractTerms(label).length === 0) return null;
  const matches = searchPluginFiles(label);
  if (matches.length > 0) {
    return {
      value: matches[0].snippet,
      source: matches[0].hub === "personal" ? "personal" : "files",
      confidence: "low",
    };
  }

  return null;
}
