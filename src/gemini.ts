
// src/gemini.ts
//
// Client-side Gemini interface for Anna.
//
// IMPORTANT:
// This file NEVER contains or accesses the Gemini API key.
// The actual Gemini request is handled by /api/gemini on Vercel.

import type { ModelOption } from "./models";

export function isGeminiAvailable(model: ModelOption): boolean {
  return model.version === "15.3";
}

export interface GeminiImagePart {
  /** Base64 image data — no "data:image/...;base64," prefix. */
  base64: string;
  mimeType: string;
}

interface GeminiCallOptions {
  prompt: string;
  image?: GeminiImagePart;

  /** Ask Gemini to return JSON. */
  jsonOnly?: boolean;
}

export class GeminiError extends Error {}

export async function callGeminiFlash({
  prompt,
  image,
  jsonOnly,
}: GeminiCallOptions): Promise<string> {
  if (!prompt?.trim()) {
    throw new GeminiError("Gemini needs a prompt.");
  }

  let response: Response;

  try {
    response = await fetch("/api/gemini", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt,
        image,
        jsonOnly,
      }),
    });
  } catch {
    throw new GeminiError(
      "Couldn't reach Anna's Gemini service — check your connection and try again."
    );
  }

  let data: unknown;

  try {
    data = await response.json();
  } catch {
    throw new GeminiError(
      `Gemini service returned an invalid response (${response.status}).`
    );
  }

  if (!response.ok) {
    const message =
      typeof data === "object" &&
      data !== null &&
      "error" in data &&
      typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : `Gemini request failed (${response.status}).`;

    throw new GeminiError(message);
  }

  const text =
    typeof data === "object" &&
    data !== null &&
    "text" in data &&
    typeof (data as { text?: unknown }).text === "string"
      ? (data as { text: string }).text
      : "";

  if (!text) {
    throw new GeminiError("Gemini returned an empty response.");
  }

  return text;
}

/**
 * Strips ```json fences (or stray prose around them)
 * so callers can JSON.parse the result safely.
 */
export function cleanJsonResponse(text: string): string {
  return text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}

