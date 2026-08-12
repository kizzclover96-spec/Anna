// src/annaFiles.ts
//
// Anna's "project memory": the working copies of every file that has
// entered the workspace during this session, kept in the Addons panel
// under "Anna's project memory".
//
// Exactly one file is ever `visible` at a time — the one currently
// shown on the white board. That's the single strongest signal for
// what a bare command like "change the address" refers to: build the
// context Anna's brain sees with buildAnnaContext() and it will always
// carry the visible file first.

import type { ReadyFile } from "./components/FileUploadPopup";

export interface AnnaFile {
  id: string;
  name: string;
  /** Original File — kept so native previews (pdf/image) and any
   *  future byte-accurate editing (pdf-lib, mammoth, etc.) still have
   *  the real thing to work from. */
  raw: File;
  /** Anna's working copy of the text content. This is what gets
   *  edited in real time and what gets saved back permanently. */
  content: string;
  readable: boolean;
  isImage: boolean;
  isPdf: boolean;
  visible: boolean;
  modified: boolean;
  addedAt: number;
}

let counter = 0;
function nextId(name: string) {
  counter += 1;
  return `${name}-${Date.now()}-${counter}`;
}

export function createAnnaFile(file: ReadyFile): AnnaFile {
  const isImage = file.raw.type.startsWith("image/");
  const isPdf =
    file.raw.type === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf");

  // If we saved edits to a file with this name before, pick the
  // working copy back up instead of the freshly-read original.
  const persisted = !isImage && !isPdf ? loadPersistedContent(file.name) : null;

  return {
    id: nextId(file.name),
    name: file.name,
    raw: file.raw,
    content: persisted ?? file.content,
    readable: file.readable,
    isImage,
    isPdf,
    visible: true,
    modified: persisted !== null && persisted !== file.content,
    addedAt: Date.now(),
  };
}

/** A brand-new, empty file — created straight from a workspace
 *  command like "create a file called notes.txt" rather than an
 *  upload. It still joins project memory exactly the same way. */
export function createEmptyAnnaFile(name: string): AnnaFile {
  const trimmed = name.trim() || "Untitled";
  const fileName = /\.[a-z0-9]+$/i.test(trimmed) ? trimmed : `${trimmed}.txt`;
  const raw = new File([""], fileName, { type: "text/plain" });

  return {
    id: nextId(fileName),
    name: fileName,
    raw,
    content: "",
    readable: true,
    isImage: false,
    isPdf: false,
    visible: true,
    modified: true,
    addedAt: Date.now(),
  };
}

/** A file hydrated from the library rather than from disk or a blank
 *  slate — same shape either way, `modified: false` since it's
 *  already exactly what's saved. */
export function createAnnaFileFromText(name: string, content: string): AnnaFile {
  const raw = new File([content], name, { type: "text/plain" });

  return {
    id: nextId(name),
    name,
    raw,
    content,
    readable: true,
    isImage: false,
    isPdf: false,
    visible: true,
    modified: false,
    addedAt: Date.now(),
  };
}

/** Adds an already-built AnnaFile (e.g. from createEmptyAnnaFile)
 *  straight into memory and makes it the visible one. */
export function addNewFile(memory: AnnaFile[], entry: AnnaFile): AnnaFile[] {
  return [...memory.map((e) => ({ ...e, visible: false })), entry];
}

/** Marks a single file visible and every other file not-visible. This
 *  is the operation that fires whenever the user (or Anna) switches
 *  which file is being looked at. */
export function withVisible(memory: AnnaFile[], id: string): AnnaFile[] {
  return memory.map((entry) => ({ ...entry, visible: entry.id === id }));
}

/** Adds a file to project memory (or re-selects it if a file with the
 *  same name is already in memory) and makes it the visible one. */
export function addOrSelectFile(memory: AnnaFile[], file: ReadyFile): AnnaFile[] {
  const existing = memory.find((entry) => entry.name === file.name);

  if (existing) {
    return withVisible(memory, existing.id);
  }

  const entry = createAnnaFile(file);
  return [...memory.map((e) => ({ ...e, visible: false })), entry];
}

export function getVisibleFile(memory: AnnaFile[]): AnnaFile | null {
  return memory.find((entry) => entry.visible) ?? null;
}

/** The context object Anna's brain should be given on every turn: which
 *  file is on screen right now, and what else exists in memory — so a
 *  bare command resolves to the visible file unless the user names
 *  another one explicitly ("open the invoice", "switch to...", etc). */
export function buildAnnaContext(memory: AnnaFile[]) {
  const visible = getVisibleFile(memory);

  return {
    visibleFile: visible
      ? { id: visible.id, name: visible.name, modified: visible.modified }
      : null,
    availableFiles: memory.map((entry) => ({
      id: entry.id,
      name: entry.name,
      modified: entry.modified,
    })),
  };
}

// ---------------------------------------------------------------------
// Persistence — "save changes permanently" for editable text content.
// Binary previews (PDF/image) stay session-only for now; their bytes
// aren't something worth round-tripping through localStorage yet — a
// real backing store (Firestore/Storage/OPFS) is the right place for
// that once the workspace needs it.
// ---------------------------------------------------------------------

const STORAGE_KEY = "anna.projectMemory.v1";

interface PersistedEntry {
  name: string;
  content: string;
  savedAt: number;
}

function readManifest(): PersistedEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PersistedEntry[]) : [];
  } catch {
    return [];
  }
}

/** Persists every modified, editable file in memory. Call this when
 *  the user confirms "Save changes" on the way out of the workspace. */
export function persistFiles(memory: AnnaFile[]): AnnaFile[] {
  const editable = memory.filter((entry) => entry.modified && !entry.isImage && !entry.isPdf);

  if (editable.length > 0) {
    const manifest = readManifest();
    const byName = new Map(manifest.map((entry) => [entry.name, entry]));

    for (const entry of editable) {
      byName.set(entry.name, {
        name: entry.name,
        content: entry.content,
        savedAt: Date.now(),
      });
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...byName.values()]));
    } catch {
      // Storage full/unavailable — edits still hold for the rest of
      // this session, just not across a reload.
    }
  }

  return memory.map((entry) => (entry.modified ? { ...entry, modified: false } : entry));
}

export function loadPersistedContent(name: string): string | null {
  return readManifest().find((entry) => entry.name === name)?.content ?? null;
}
