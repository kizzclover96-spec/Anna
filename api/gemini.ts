
import type { VercelRequest, VercelResponse } from "@vercel/node";

const GEMINI_MODEL = "gemini-3.1-flash-lite";

const GEMINI_ENDPOINT =
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

interface GeminiImagePart {
  base64: string;
  mimeType: string;
}

interface RequestBody {
  prompt?: string;
  image?: GeminiImagePart;
  jsonOnly?: boolean;
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  // Only allow POST.
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed.",
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error("GEMINI_API_KEY is not configured.");
    return res.status(500).json({
      error: "Gemini is not configured on the server.",
    });
  }

  const body = req.body as RequestBody;

  const prompt = body?.prompt?.trim();

  if (!prompt) {
    return res.status(400).json({
      error: "A prompt is required.",
    });
  }

  const parts: Record<string, unknown>[] = [
    {
      text: prompt,
    },
  ];

  // Optional image.
  if (body.image?.base64 && body.image?.mimeType) {
    parts.push({
      inline_data: {
        mime_type: body.image.mimeType,
        data: body.image.base64,
      },
    });
  }

  const requestBody: Record<string, unknown> = {
    contents: [
      {
        role: "user",
        parts,
      },
    ],
  };

  if (body.jsonOnly) {
    requestBody.generationConfig = {
      responseMimeType: "application/json",
    };
  }

  try {
    const response = await fetch(`${GEMINI_ENDPOINT}?key=${apiKey}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      console.error("Gemini API error:", response.status, data);

      return res.status(response.status).json({
        error: "Gemini request failed.",
      });
    }

    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((part: { text?: string }) => part.text ?? "")
        .join("") ?? "";

    if (!text) {
      return res.status(502).json({
        error: "Gemini returned an empty response.",
      });
    }

    return res.status(200).json({
      text,
    });
  } catch (error) {
    console.error("Gemini server error:", error);

    return res.status(500).json({
      error: "Couldn't reach Gemini.",
    });
  }
}

