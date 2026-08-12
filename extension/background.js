// extension/background.js
//
// Three jobs live here, all deliberately kept out of page context:
//
//   1. onMessageExternal — receives the profile, authorized files,
//      and (new) device/session credentials pushed from the Anna web
//      app (see src/extensionBridge.ts + src/devices.ts on that
//      side). The web app is the source of truth for identity; this
//      extension doesn't maintain its own separate one.
//
//   2. onMessage (from popup.js) — plans BrowserActions for the
//      active tab's form fields via Gemini, and handles a manual
//      "check for incoming files" request from the popup.
//
//   3. checkForIncomingFiles / chrome.alarms — this is what makes the
//      extension an actual landing point rather than just a form
//      filler: it polls Supabase directly (no bundler in this
//      package, so plain REST over fetch rather than the supabase-js
//      client) for files addressed to this device, downloads them via
//      chrome.downloads, and marks them delivered.

const GEMINI_MODEL = "gemini-3.1-flash-lite";
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

const FILE_CHECK_ALARM = "anna-check-files";

chrome.alarms.create(FILE_CHECK_ALARM, { periodInMinutes: 1 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === FILE_CHECK_ALARM) checkForIncomingFiles();
});

function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^\w\s@.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function findDeterministicAnswer(label, profile) {
  const text = normalizeText(label);

  if (!profile) return null;

  // Full name
  if (
    /\b(full name|your name|applicant name|applicants name)\b/.test(text) ||
    text === "name"
  ) {
    if (profile.name) {
      return {
        value: profile.name,
        confidence: "high",
        source: "personal",
      };
    }
  }

  // First name
  if (
    /\b(first name|given name|forename)\b/.test(text) &&
    !/\blast name\b/.test(text)
  ) {
    if (profile.name) {
      const firstName = profile.name.trim().split(/\s+/)[0];

      return {
        value: firstName,
        confidence: "high",
        source: "personal",
      };
    }
  }

  // Last name
  if (
    /\b(last name|surname|family name)\b/.test(text)
  ) {
    if (profile.name) {
      const parts = profile.name.trim().split(/\s+/);

      if (parts.length > 1) {
        return {
          value: parts[parts.length - 1],
          confidence: "high",
          source: "personal",
        };
      }
    }
  }

  // Email
  if (
    /\b(email|e mail|email address)\b/.test(text)
  ) {
    if (profile.email) {
      return {
        value: profile.email,
        confidence: "high",
        source: "personal",
      };
    }
  }

  // Age
  if (/\bage\b/.test(text)) {
    if (profile.age !== undefined && profile.age !== null) {
      return {
        value: String(profile.age),
        confidence: "high",
        source: "personal",
      };
    }
  }

  return null;
}


function mustNeverGuess(label) {
  const text = normalizeText(label);

  const forbidden = [
    "date of birth",
    "birth date",
    "dob",
    "address",
    "street",
    "city",
    "zip",
    "postal",
    "postal code",
    "gender",
    "sex",
    "pronouns",
    "signature",
    "ssn",
    "social security",
    "passport",
    "passport number",
    "marital status",
    "nationality",
    "citizenship",
    "tax id",
    "tax number",
    "iban",
    "bank account",
  ];

  return forbidden.some((term) => text.includes(term));
}

// ── 1. Sync from the web app ───────────────────────────────────────

chrome.runtime.onMessageExternal.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "ANNA_SYNC") return undefined;

  const payload = message.payload || {};

  const updates = {
    annaProfile: payload.profile ?? null,
    annaAuthorizedFiles: Array.isArray(payload.files) ? payload.files : [],
  };

  // `device: null` is an explicit sign-out signal — clears whatever
  // credentials are stored so a stale access token doesn't linger
  // here after the user signs out of the web app.
  if ("device" in payload) {
    updates.annaDeviceCredentials = payload.device ?? null;
  }

  chrome.storage.local
    .set(updates)
    .then(() => {
      sendResponse(true);
      if (payload.device) checkForIncomingFiles();
    })
    .catch(() => sendResponse(false));

  return true;
});

// ── 2. Requests from the popup ──────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "ANNA_PLAN_ACTIONS") {
    planActions(message.fields)
      .then((actions) => sendResponse({ ok: true, actions }))
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  }

  if (message?.type === "ANNA_CHECK_FILES") {
    checkForIncomingFiles().then((result) => sendResponse(result));
    return true;
  }

  return undefined;
});

async function planActions(fields) {
  const { annaGeminiApiKey, annaProfile, annaAuthorizedFiles } = await chrome.storage.local.get([
    "annaGeminiApiKey",
    "annaProfile",
    "annaAuthorizedFiles",
  ]);

  if (!annaGeminiApiKey) {
    throw new Error("No Gemini API key set — open the extension's options page and add one.");
  }

  const deterministicActions = [];
  const unresolvedFields = [];

  for (const field of fields) {
    // Never guess sensitive fields.
    if (mustNeverGuess(field.label)) {
      unresolvedFields.push(field);
      continue;
    }

    // Only deterministic matching for text/select fields.
    if (field.kind === "text" || field.kind === "select") {
      const answer = findDeterministicAnswer(field.label, annaProfile);

      if (answer) {
        deterministicActions.push({
          type: field.kind === "select" ? "select" : "fill",
          field: field.markerId,
          value: answer.value,
          confidence: answer.confidence,
          source: answer.source,
        });

        continue;
      }
    }

    unresolvedFields.push(field);
  }

  const profileLines = annaProfile
    ? Object.entries(annaProfile)
        .filter(([, value]) => value)
        .map(([key, value]) => `${key}: ${value}`)
        .join("\n")
    : "";

  const fileLines = (annaAuthorizedFiles || [])
    .map(
      (file) =>
        `- id="${file.id}" name="${file.name}"${
          file.content ? " (content available)" : " (name only — not uploadable yet)"
        }`
    )
    .join("\n");

  const fieldLines = unresolvedFields
  .map(describeFieldForPrompt)
  .join("\n");

  if (unresolvedFields.length === 0) {
    return deterministicActions;
  }

  const prompt = [
    "You are Anna, planning how to fill in a form on the user's current web page.",
    "Below is the user's profile, a list of files they've authorized you to use, and the form fields found on the page.",
    "",
    "Produce a JSON array of actions. Each action is one of:",
    `  {"type": "fill", "field": "<id>", "value": "<text>"}                 — text/textarea fields`,
    `  {"type": "select", "field": "<id>", "value": "<exact option text>"} — dropdowns`,
    `  {"type": "check", "field": "<id>", "checked": true|false}            — a single checkbox`,
    `  {"type": "choose", "field": "<id>", "optionId": "<option id>"}       — one radio group`,
    `  {"type": "upload", "field": "<id>", "fileId": "<authorized file id>"} — a file input`,
    "",
    "Rules:",
    "- Only use information actually given below. Never invent a value.",
    "- If nothing supports a field, omit it from the array entirely rather than guessing.",
    "- For upload actions, only use a fileId from the authorized files list, and only ones marked \"(content available)\".",
    "- Never guess personal or sensitive information.",
    "- For checkboxes and radios, only propose an answer when the supplied profile/files clearly support it.",
    "- If the supplied information does not clearly support the checkbox or radio answer, omit it.",
    "- Never infer nationality, gender, marital status, legal status, medical information, financial information, or other sensitive facts.",
    "",
    "User profile:",
    profileLines || "(none provided)",
    "",
    "Authorized files:",
    fileLines || "(none)",
    "",
    "Form fields:",
    fieldLines,
    "",
    "Respond with ONLY the JSON array — no prose, no code fences.",
  ].join("\n");

  const response = await fetch(`${GEMINI_ENDPOINT}?key=${annaGeminiApiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json" },
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Gemini request failed (${response.status}): ${detail.slice(0, 300)}`);
  }

  const data = await response.json();

  const text = data?.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";

  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

 const geminiActions = JSON.parse(cleaned);

  return [
    ...deterministicActions,
    ...geminiActions,
  ];
}

function describeFieldForPrompt(field) {
  switch (field.kind) {
    case "text":
      return `- id="${field.markerId}" kind=text label="${field.label}"`;
    case "select":
      return `- id="${field.markerId}" kind=select label="${field.label}" options=[${(field.options || []).join(", ")}]`;
    case "checkbox":
      return `- id="${field.markerId}" kind=checkbox label="${field.label}" currentlyChecked=${field.checked}`;
    case "radio":
      return `- id="${field.markerId}" kind=radio label="${field.label}" options=[${(field.options || [])
        .map((opt) => `${opt.id}="${opt.label}"`)
        .join(", ")}]`;
    case "file":
      return `- id="${field.markerId}" kind=file label="${field.label}" accept="${field.accept || "any"}"`;
    default:
      return `- id="${field.markerId}" kind=${field.kind} label="${field.label}"`;
  }
}

// ── 3. Landing files sent from other devices ───────────────────────

function normalizeSupabaseUrl(url) {
  return String(url || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/rest\/v1$/i, "")
    .replace(/\/auth\/v1$/i, "");
}

async function supabaseRest(path, credentials, { method = "GET", body } = {}) {
  const baseUrl = normalizeSupabaseUrl(credentials.supabaseUrl);

  const headers = {
    apikey: credentials.supabaseAnonKey,
    Authorization: `Bearer ${credentials.accessToken}`,
    "Content-Type": "application/json",
  };

  if (method !== "GET") {
    headers.Prefer = "return=representation";
  }

  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function checkForIncomingFiles() {
  const { annaDeviceCredentials } = await chrome.storage.local.get("annaDeviceCredentials");
  const credentials = annaDeviceCredentials;

  if (!credentials?.accessToken || !credentials?.deviceRowId || !credentials?.supabaseUrl) {
    const status = { ok: false, reason: "not-configured", at: Date.now() };
    await chrome.storage.local.set({ annaLastCheck: status });
    return status;
  }

  try {
    const query = `/rest/v1/device_files?destination_device=eq.${credentials.deviceRowId}&status=eq.pending&select=id,file_name,mime_type,storage_path`;
    const response = await supabaseRest(query, credentials);

    if (response.status === 401) {
      const status = { ok: false, reason: "unauthorized", at: Date.now() };
      await chrome.storage.local.set({ annaLastCheck: status });
      return status;
    }

    if (!response.ok) {
      const status = { ok: false, reason: "error", at: Date.now() };
      await chrome.storage.local.set({ annaLastCheck: status });
      return status;
    }

    const pending = await response.json();
    let downloaded = 0;

    for (const file of pending) {
      const delivered = await downloadOneFile(file, credentials);
      if (delivered) downloaded += 1;
    }

    const status = { ok: true, downloaded, at: Date.now() };
    await chrome.storage.local.set({ annaLastCheck: status });
    return status;
  } catch (error) {
    const status = { ok: false, reason: error?.message || "network error", at: Date.now() };
    await chrome.storage.local.set({ annaLastCheck: status });
    return status;
  }
}

async function downloadOneFile(file, credentials) {
  try {
    const signResponse = await supabaseRest(
      `/storage/v1/object/sign/anna-files/${encodeURI(file.storage_path)}`,
      credentials,
      { method: "POST", body: { expiresIn: 60 } }
    );

    if (!signResponse.ok) return false;

    const { signedURL } = await signResponse.json();
    if (!signedURL) return false;

    await chrome.downloads.download({
      url: `${credentials.supabaseUrl}/storage/v1${signedURL}`,
      filename: `Anna/${file.file_name}`,
      saveAs: false,
    });

    // Marked delivered as soon as the download starts, not once it
    // finishes — chrome.downloads doesn't guarantee this service
    // worker is still alive to hear about completion later. A
    // download that's canceled or fails after this point won't be
    // retried automatically. See extension/README.md.
    await supabaseRest(`/rest/v1/device_files?id=eq.${file.id}`, credentials, {
      method: "PATCH",
      body: { status: "delivered" },
    });

    return true;
  } catch {
    return false;
  }
}
