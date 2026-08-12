// src/gemini.ts
//
// Anna's connection to Gemini Flash. Right now the only caller is the
// screen-share form-fill flow, but this is written as a small, plain
// client so any other Annastasis 15.3 feature can call the same
// function later without a second integration.
//
// isGeminiAvailable() is the single place the "15.3 only" rule lives —
// every caller checks it before doing anything else, so the gate can
// never quietly drift out of sync between features.

import type { ModelOption } from "./models";

// Swap this for whichever Gemini Flash model your API key has access
// to (e.g. "gemini-2.0-flash", "gemini-1.5-flash").
const GEMINI_MODEL = "gemini-2.0-flash";
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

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
  /** Steers Gemini toward answering with nothing but JSON. The
   *  caller still has to parse/validate the result. */
  jsonOnly?: boolean;
}

export class GeminiError extends Error {}

export async function callGeminiFlash({
  prompt,
  image,
  jsonOnly,
}: GeminiCallOptions): Promise<string> {
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;

  if (!apiKey) {
    throw new GeminiError(
      "No Gemini API key is configured — set VITE_GEMINI_API_KEY in your .env file."
    );
  }

  const parts: Record<string, unknown>[] = [{ text: prompt }];

  if (image) {
    parts.push({
      inline_data: {
        mime_type: image.mimeType,
        data: image.base64,
      },
    });
  }

  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts }],
  };

  if (jsonOnly) {
    body.generationConfig = { responseMimeType: "application/json" };
  }

  let response: Response;

  try {
    response = await fetch(`${GEMINI_ENDPOINT}?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new GeminiError("Couldn't reach Gemini — check your connection and try again.");
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new GeminiError(
      `Gemini request failed (${response.status}): ${detail.slice(0, 300)}`
    );
  }

  const data = await response.json();

  const text =
    data?.candidates?.[0]?.content?.parts
      ?.map((part: { text?: string }) => part.text ?? "")
      .join("") ?? "";

  if (!text) {
    throw new GeminiError("Gemini returned an empty response.");
  }

  return text;
}

/** Strips ```json fences (or stray prose around them) so callers can
 *  JSON.parse the result safely. */
export function cleanJsonResponse(text: string): string {
  return text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}
