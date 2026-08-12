// plugins.ts
// Data + logic behind the plug-in station. Anna has 4 broad capability
// hubs instead of a pile of little integrations:
//
//   Personal  — "Who am I?"     CV, personal info, education, work history
//   Files     — "What do I have?" any other document, image, or note
//   Web       — "What's out there?" search / browse / fill things online
//   Computer  — "What can I do?" see the screen and act on it directly
//
// Personal and Files accept file attachments Anna reads (text extracted
// client-side, PDFs via pdf.js). Web and Computer are capability
// toggles rather than file drops, and both require Annastasia 15.3.

// pdfjs-dist is sizable, so it's only pulled into a separate chunk and
// loaded the first time someone actually plugs in a PDF. The worker
// asset is also resolved lazily inside this same dynamic import so a
// missing/mismatched pdfjs-dist install can't break the whole app on
// startup — it only surfaces as an error when a PDF is actually read.
let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;
export function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]).then(([mod, workerUrlModule]) => {
      mod.GlobalWorkerOptions.workerSrc = workerUrlModule.default;
      return mod;
    });
  }
  return pdfjsPromise;
}

export type HubId = "personal" | "files" | "web" | "computer";
export type PortSide = "left" | "right";

export interface PluginPortDef {
  id: HubId;
  slot: number; // 1–4, just the physical port position in the socket
  side: PortSide;
  icon: string;
  title: string;
  question: string;
  helpText: string;
  /** Web and Computer need Annastasia 15.3. */
  requiresAdvanced: boolean;
  /** Personal and Files take file attachments; Web and Computer are toggles. */
  acceptsFiles: boolean;
  accept?: string;
  capabilities: string[];
}

export const PLUGIN_PORTS: PluginPortDef[] = [
  {
    id: "personal",
    slot: 1,
    side: "left",
    icon: "👤",
    title: "Personal",
    question: "Who am I?",
    helpText:
      "If you connect a CV/Lebenslauf, personal details, education, or work history, Anna can fill information out accurately. For this reason, please ensure the files contain accurate information.",
    requiresAdvanced: false,
    acceptsFiles: true,
    accept: "application/pdf,.pdf,.doc,.docx,.txt,.md",
    capabilities: ["CV / Lebenslauf", "Personal information", "Education", "Work experience", "Personal profile"],
  },
  {
    id: "files",
    slot: 2,
    side: "left",
    icon: "📁",
    title: "Files",
    question: "What do I have?",
    helpText:
      "Attach PDFs, documents, images, or notes and Anna will read through them, only with your permission — separate from your personal profile.",
    requiresAdvanced: false,
    acceptsFiles: true,
    capabilities: ["PDFs", "Word documents", "Images", "Notes", "Projects"],
  },
  {
    id: "web",
    slot: 3,
    side: "right",
    icon: "🌐",
    title: "Web",
    question: "What's out there?",
    helpText:
      "Lets Anna search, open websites, and fill things out online for you. Requires Annastasia 15.3.",
    requiresAdvanced: true,
    acceptsFiles: false,
    capabilities: ["Current webpage", "Search", "Websites", "Browser tabs", "Web navigation", "Web forms", "Research"],
  },
  {
    id: "computer",
    slot: 4,
    side: "right",
    icon: "🖥️",
    title: "Computer",
    question: "What can I do?",
    helpText:
      "Lets Anna see your screen and act on your computer directly — clicking, typing, switching windows. Requires Annastasia 15.3.",
    requiresAdvanced: true,
    acceptsFiles: false,
    capabilities: ["Screen", "Mouse", "Keyboard", "Applications", "Clipboard", "Window switching"],
  },
];

export function getPortDef(id: HubId): PluginPortDef {
  return PLUGIN_PORTS.find((p) => p.id === id)!;
}

export interface ConnectedItem {
  id: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  content: string;
  readable: boolean;
  connectedAt: number;
}

export type PluginState = Record<HubId, ConnectedItem[]>;

const STORAGE_KEY = "anna-plugins-v2";

function emptyState(): PluginState {
  return { personal: [], files: [], web: [], computer: [] };
}

export function loadPluginState(): PluginState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as Partial<PluginState>;
    return { ...emptyState(), ...parsed };
  } catch {
    return emptyState();
  }
}

function savePluginState(state: PluginState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // storage unavailable — connection just won't survive a reload
  }
}

/** Attach a file (or capability toggle) to a hub. */
export function addConnectedItem(hub: HubId, item: ConnectedItem): PluginState {
  const state = loadPluginState();
  state[hub] = [...state[hub], item];
  savePluginState(state);
  return state;
}

/** Remove a single attached item from a hub (e.g. one file). */
export function removeConnectedItem(hub: HubId, itemId: string): PluginState {
  const state = loadPluginState();
  state[hub] = state[hub].filter((item) => item.id !== itemId);
  savePluginState(state);
  return state;
}

/** Disconnect a whole hub (used for the Web/Computer toggle). */
export function clearHub(hub: HubId): PluginState {
  const state = loadPluginState();
  state[hub] = [];
  savePluginState(state);
  return state;
}

/** Overwrite one connected item's content — used by the edit rule. */
export function updateItemContent(hub: HubId, itemId: string, newContent: string): PluginState {
  const state = loadPluginState();
  state[hub] = state[hub].map((item) => (item.id === itemId ? { ...item, content: newContent } : item));
  savePluginState(state);
  return state;
}

export function isHubConnected(hub: HubId): boolean {
  return loadPluginState()[hub].length > 0;
}

/**
 * Finds a connected Personal/Files item by (partial) filename — e.g.
 * "resume.pdf", or just "resume" / "insurance". Matches either
 * direction: the query can be a substring of the filename, or vice
 * versa, so "resume" matches "resume.pdf" and "my resume file" also
 * matches it.
 */
export function findConnectedItemByFilename(
  query: string
): { hub: HubId; item: ConnectedItem } | null {
  const normalizedQuery = query.toLowerCase().trim();
  if (!normalizedQuery) return null;

  const state = loadPluginState();

  for (const hub of ["personal", "files"] as HubId[]) {
    for (const item of state[hub]) {
      const name = item.fileName.toLowerCase();
      const stem = name.replace(/\.[a-z0-9]+$/, "");
      if (normalizedQuery.includes(name) || normalizedQuery.includes(stem) || name.includes(normalizedQuery)) {
        return { hub, item };
      }
    }
  }

  return null;
}

/** Every connected Personal + Files item, in connection order. */
export function listReadableItems(): { hub: HubId; item: ConnectedItem }[] {
  const state = loadPluginState();
  return [
    ...state.personal.map((item) => ({ hub: "personal" as HubId, item })),
    ...state.files.map((item) => ({ hub: "files" as HubId, item })),
  ];
}

export function truncateText(content: string, maxLength = 220): string {
  const trimmed = content.trim().replace(/\s+/g, " ");
  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength).trim()}…` : trimmed;
}

// ---------------------------------------------------------------------
// File reading — text-like files are read directly, PDFs go through
// pdf.js, and anything else is kept as metadata only (Anna still knows
// the file is there, just not its raw content).
// ---------------------------------------------------------------------

const TEXT_EXTENSIONS = [
  ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".yml", ".yaml",
  ".xml", ".html", ".htm", ".css", ".js", ".jsx", ".ts", ".tsx", ".py",
  ".rtf", ".log", ".ini", ".cfg", ".conf",
];

function looksLikeText(file: File): boolean {
  if (file.type.startsWith("text/")) return true;
  if (file.type === "application/json") return true;
  const lower = file.name.toLowerCase();
  return TEXT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

async function readAsPdfText(file: File): Promise<string> {
  const pdfjs = await loadPdfjs();
  const buffer = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buffer }).promise;
  const pages: string[] = [];

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
    const page = await doc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageText = textContent.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ");
    pages.push(pageText);
  }

  return pages.join("\n\n").trim();
}

export interface ReadResult {
  content: string;
  readable: boolean;
}

/**
 * Reads whatever we can out of a file. PDFs get their text extracted
 * page by page; recognizably text-based files are read directly;
 * everything else falls back to just metadata so Anna still "knows"
 * about the file without garbling binary content.
 */
export async function readFileContent(file: File): Promise<ReadResult> {
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

  try {
    if (isPdf) {
      const text = await readAsPdfText(file);
      return { content: text || "(No extractable text found in this PDF.)", readable: true };
    }

    if (looksLikeText(file)) {
      const text = await readAsText(file);
      return { content: text, readable: true };
    }

    return {
      content: `Binary file (${file.type || "unknown type"}, ${Math.round(file.size / 1024)} KB) — content isn't readable as text, but Anna knows this file is attached.`,
      readable: false,
    };
  } catch {
    return {
      content: "Anna wasn't able to read this file's contents.",
      readable: false,
    };
  }
}

// ---------------------------------------------------------------------
// Very light-touch CV parsing — just enough to prefill a blank profile
// field, never to overwrite something the user already told Anna.
// ---------------------------------------------------------------------

export interface CvProfileGuess {
  name?: string;
  email?: string;
}

export function guessProfileFromCvText(text: string): CvProfileGuess {
  const guess: CvProfileGuess = {};

  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch) guess.email = emailMatch[0];

  const firstLines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 6);

  const nameLine = firstLines.find(
    (line) =>
      line.length > 1 &&
      line.length < 40 &&
      !line.includes("@") &&
      !/\d/.test(line) &&
      /^[A-Za-zÀ-ÖØ-öø-ÿ\s.'-]+$/.test(line)
  );
  if (nameLine) guess.name = nameLine;

  return guess;
}

// ---------------------------------------------------------------------
// Simple keyword search across attached Personal + Files content, so
// "find the PDF about my insurance" can actually return something.
// ---------------------------------------------------------------------

const STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "what", "does", "did", "do", "this",
  "that", "find", "about", "my", "me", "anna", "please", "can", "you", "could", "would",
  "in", "of", "to", "and", "for", "on", "with", "it", "document", "file",
  "see", "know", "tell", "show", "check", "look", "read", "want", "need", "there",
]);

export function extractTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9À-ÖØ-öø-ÿ]+/)
    .filter((term) => term.length > 1 && !STOPWORDS.has(term));
}

/** Is there anything actually worth searching for here, once filler's stripped out? */
export function hasSearchableTerms(query: string): boolean {
  return extractTerms(query).length > 0;
}

/** Finds the first term from `query` inside `content` and returns a snippet around it. */
function findSnippet(content: string, query: string): string | null {
  const terms = extractTerms(query);
  if (terms.length === 0) return null;

  const lowerContent = content.toLowerCase();
  const hitTerm = terms.find((term) => lowerContent.includes(term));
  if (!hitTerm) return null;

  const idx = lowerContent.indexOf(hitTerm);
  const start = Math.max(0, idx - 60);
  const end = Math.min(content.length, idx + 120);
  return `${start > 0 ? "…" : ""}${content.slice(start, end).trim()}${end < content.length ? "…" : ""}`;
}

export interface FileSearchMatch {
  hub: HubId;
  fileName: string;
  snippet: string;
}

export function searchPluginFiles(query: string, preferredHub?: HubId): FileSearchMatch[] {
  const state = loadPluginState();
  // Search the hub the question was routed to first, so an incidental
  // keyword hit in the other hub doesn't outrank the intended source.
  const searchOrder: HubId[] = preferredHub === "files" ? ["files", "personal"] : ["personal", "files"];
  const results: FileSearchMatch[] = [];

  searchOrder.forEach((hub) => {
    for (const item of state[hub]) {
      if (!item.readable) continue;
      const snippet = findSnippet(item.content, query);
      if (snippet) results.push({ hub, fileName: item.fileName, snippet });
    }
  });

  return results.slice(0, 3);
}

/** Searches a single connected item's content for a term from `query`. */
export function searchWithinItem(hub: HubId, itemId: string, query: string): string | null {
  const state = loadPluginState();
  const item = state[hub].find((i) => i.id === itemId);
  if (!item || !item.readable) return null;
  return findSnippet(item.content, query);
}

/**
 * Applies a simple "change X to Y" edit to a piece of content. If the
 * target text is literally found (case-insensitive), it's replaced in
 * place; otherwise the change is appended as a labeled update so it's
 * still there for future Q&A even though the surrounding sentence
 * couldn't be located automatically.
 */
export function applyTextEdit(content: string, target: string, newValue: string): string {
  const lower = content.toLowerCase();
  const idx = lower.indexOf(target.toLowerCase());
  if (idx === -1) {
    return `${content.trim()}\n\n[Updated] ${target}: ${newValue}`;
  }
  return content.slice(0, idx) + newValue + content.slice(idx + target.length);
}

/**
 * A plain preview of the most recently connected item in a hub — used
 * when a question is too generic ("what's in my CV?") to match on a
 * specific keyword, so Anna still has something concrete to say.
 */
export function previewLatestItem(hub: HubId, maxLength = 220): FileSearchMatch | null {
  const state = loadPluginState();
  const items = state[hub].filter((item) => item.readable && item.content.trim().length > 0);
  if (items.length === 0) return null;

  const latest = items[items.length - 1];
  return { hub, fileName: latest.fileName, snippet: truncateText(latest.content, maxLength) };
}