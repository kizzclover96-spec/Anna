// components/Workspace.tsx

import { useEffect, useMemo, useRef, useState } from "react";
import { findInformation } from "../formEngine";
import { isHubConnected, PLUGIN_PORTS, type HubId } from "../plugins";
import { AnimeOrb } from "./AnimeOrb";
import type { ReadyFile } from "./FileUploadPopup";
import type { ModelOption } from "../models";
import { MODELS } from "../models";
import {
  addNewFile,
  addOrSelectFile,
  createEmptyAnnaFile,
  createAnnaFileFromText,
  getVisibleFile,
  persistFiles,
  withVisible,
  type AnnaFile,
} from "../annaFiles";
import {
  attachFileToProject,
  createProject,
  findProjectByName,
  loadProjects,
  setProjectCloudFolderId,
  type AnnaProject,
} from "../annaProjects";
import {
  createLibraryFolder,
  isLibraryAvailable,
  listLibraryFiles,
  listLibraryFolders,
  loadLibraryFileContent,
  saveLibraryFile,
} from "../annaLibrary";
import { matchWorkspaceRule, WORKSPACE_RULE_HINT } from "../workspaceRules";
import { useVoiceInput } from "../useVoiceInput";
import { syncToExtension, buildExtensionFilePayload } from "../extensionBridge";
import { loadProfile } from "../profile";
import { listConnectedDevices, type AnnaDevice } from "../devices";
import { sendFileToDevice } from "../deviceFiles";

interface WorkspaceProps {
  file: ReadyFile | null;
  model: ModelOption;
  onSelectModel: (model: ModelOption) => void;
  profileInitial?: string;
  onOpenProfile: () => void;
  onRequestUpload: () => void;
  onExit: () => void;
}

type LineStatus = "plain" | "pending" | "typing" | "filled";

interface LineState {
  text: string;
  label?: string;
  status: LineStatus;
  /** Formatted markup for this line, when any word-size formatting has
   *  been applied — undefined means "just render `text` plainly." The
   *  saved/synced content always comes from `text`, never this; see
   *  the real-time sync effect below. */
  html?: string;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// A "Label:" or "Label =" line with nothing after the delimiter
// is treated as a blank field worth filling.
const FIELD_LINE = /^(\s*)([^:=\n]{1,60}?)\s*([:=])\s*(.*)$/;

function splitLines(content: string): LineState[] {
  return content.split(/\r?\n/).map((raw) => {
    const m = raw.match(FIELD_LINE);

    if (!m) {
      return {
        text: raw,
        status: "plain",
      };
    }

    const [, , labelRaw, , existing] = m;
    const label = labelRaw.trim();

    if (!label || existing.trim()) {
      return {
        text: raw,
        status: "plain",
      };
    }

    return {
      text: raw,
      label,
      status: "pending",
    };
  });
}

const ADDON_FOLDERS = ["Templates", "Recent files", "Shared with me"];

export function Workspace({
  file,
  model,
  onSelectModel,
  profileInitial,
  onOpenProfile,
  onRequestUpload,
  onExit,
}: WorkspaceProps) {
  const isAdvanced = model.version === "15.3";

  const [modelOpen, setModelOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [addonsOpen, setAddonsOpen] = useState(false);

  const [projectPlugins, setProjectPlugins] = useState<string[]>([]);
  const [devices, setDevices] = useState<string[]>([]);

  const [commandOpen, setCommandOpen] = useState(false);
  const [commandDraft, setCommandDraft] = useState("");
  const [lockedNote, setLockedNote] = useState(false);

  const voice = useVoiceInput((text) => handleCommandSubmit(text));

  // Files with unsaved edits when the user asked to leave — shown in
  // the "Save changes before leaving?" prompt. `null` = prompt closed.
  const [exitPrompt, setExitPrompt] = useState<AnnaFile[] | null>(null);

  // The little chat between the user and Anna inside the orb command
  // bar — every command typed there, and Anna's reply, lands here.
  const [annaChat, setAnnaChat] = useState<
    { role: "user" | "anna"; text: string }[]
  >([]);

  function pushChat(role: "user" | "anna", text: string) {
    setAnnaChat((previous) => [...previous, { role, text }]);
  }

  const chatLogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (chatLogRef.current) {
      chatLogRef.current.scrollTop = chatLogRef.current.scrollHeight;
    }
  }, [annaChat]);

  /*
   * ============================================================
   * ANNA'S PROJECT MEMORY
   * ============================================================
   *
   * `memory` holds a working copy of every file that has entered the
   * workspace this session. Exactly one entry is ever `visible` —
   * that's the file on the white board right now, and the one any
   * bare command from the user ("change the address") is assumed to
   * mean, unless they name another file explicitly.
   */
  const [memory, setMemory] = useState<AnnaFile[]>([]);

  // A newly opened/selected file (from the upload flow, or "Open a
  // file…" while already inside the workspace) joins project memory
  // and becomes the visible one. This has to be an effect, not a
  // render-time derivation — `memory` accumulates across every file
  // the prop has ever pointed at, it isn't purely a function of the
  // current `file` value.
  useEffect(() => {
    if (!file) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- `memory` accumulates every file the `file` prop has ever pointed at; it isn't a pure derivation of the current prop value, so this can't move to render.
    setMemory((previous) => addOrSelectFile(previous, file));
  }, [file]);

  const visibleFile = useMemo(() => getVisibleFile(memory), [memory]);

  function selectMemoryFile(id: string) {
    setMemory((previous) => withVisible(previous, id));
  }

  /*
   * ============================================================
   * TEMPLATES / PROJECTS
   * ============================================================
   *
   * A project is a named folder under Addons > Templates. Creating
   * one makes it "active" — any file Anna creates afterward gets
   * tagged as belonging to it, so "open <project>" can find its way
   * back to those files later in the session.
   */
  const [projects, setProjects] = useState<AnnaProject[]>(() => loadProjects());
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);

  // Pulls in any Templates created from a different device — the
  // local list above is instant but session/browser-scoped, so this
  // fills in whatever the library knows about that this browser
  // hasn't seen yet. Not persisted back into the local list; it's a
  // read merge, not a write.
  useEffect(() => {
    if (!isLibraryAvailable()) return;

    listLibraryFolders().then((cloudFolders) => {
      setProjects((previous) => {
        const existingNames = new Set(previous.map((p) => p.name));
        const additions: AnnaProject[] = cloudFolders
          .filter((folder) => !existingNames.has(folder.name))
          .map((folder) => ({
            id: `cloud-${folder.id}`,
            name: folder.name,
            createdAt: Date.parse(folder.createdAt) || Date.now(),
            fileIds: [],
            cloudFolderId: folder.id,
          }));

        return additions.length > 0 ? [...previous, ...additions] : previous;
      });
    });
  }, []);

  const [projectNamePrompt, setProjectNamePrompt] = useState(false);
  const [projectNameDraft, setProjectNameDraft] = useState("");

  // Pushes whatever's saved and shareable to the extension, if one's
  // installed and configured — see extensionBridge.ts for why this is
  // best-effort and silent when it isn't.
  function syncFilesToExtension(saved: AnnaFile[]) {
    void syncToExtension({
      profile: loadProfile(),
      files: buildExtensionFilePayload(saved),
    });
  }

  // This is the actual persistence — localStorage (via persistFiles)
  // is a same-browser cache, not durable storage. If the library's
  // configured and the user's signed in, every save also lands in
  // Supabase, scoped to whichever project (if any) is active.
  async function syncFilesToLibrary(dirty: AnnaFile[]) {
    if (!isLibraryAvailable() || dirty.length === 0) return;

    const activeProject = projects.find((project) => project.id === activeProjectId);
    const folderId = activeProject?.cloudFolderId ?? null;

    for (const file of dirty) {
      if (file.isImage || file.isPdf) continue;
      await saveLibraryFile({ name: file.name, content: file.content, mimeType: "text/plain" }, folderId);
    }
  }

  function handleExitRequest() {
    const dirty = memory.filter((entry) => entry.modified);

    if (dirty.length === 0) {
      onExit();
      return;
    }

    setExitPrompt(dirty);
  }

  function handleSaveAndExit() {
    setMemory((previous) => {
      const dirty = previous.filter((entry) => entry.modified);
      const saved = persistFiles(previous);
      syncFilesToExtension(saved);
      void syncFilesToLibrary(dirty);
      return saved;
    });
    setExitPrompt(null);
    onExit();
  }

  function handleDiscardAndExit() {
    setExitPrompt(null);
    onExit();
  }

  /*
   * ============================================================
   * SEND TO DEVICE
   * ============================================================
   *
   * The "→ Send" control next to each file in project memory. Opens
   * a small inline picker of connected devices; picking one uploads
   * the file to Supabase Storage and queues it for that device. If
   * the destination is a PC, the extension is what actually lands it
   * on disk — see extension/background.js.
   */
  const [sendMenuFileId, setSendMenuFileId] = useState<string | null>(null);
  const [sendDevices, setSendDevices] = useState<AnnaDevice[]>([]);
  const [sendDevicesLoading, setSendDevicesLoading] = useState(false);
  const [sendingFileId, setSendingFileId] = useState<string | null>(null);

  async function openSendMenu(fileId: string) {
    if (sendMenuFileId === fileId) {
      setSendMenuFileId(null);
      return;
    }

    setSendMenuFileId(fileId);
    setSendDevicesLoading(true);
    setSendDevices(await listConnectedDevices());
    setSendDevicesLoading(false);
  }

  async function handleSendFile(entry: AnnaFile, targetDeviceId: string, targetDeviceName: string) {
    if (entry.isImage || entry.isPdf) {
      pushChat("anna", `I can't send ${entry.name} yet — only text files can transfer for now.`);
      setSendMenuFileId(null);
      return;
    }

    setSendingFileId(entry.id);

    const result = await sendFileToDevice(
      { name: entry.name, content: entry.content, mimeType: "text/plain" },
      targetDeviceId
    );

    setSendingFileId(null);
    setSendMenuFileId(null);

    pushChat(
      "anna",
      result.ok
        ? `Sent ${entry.name} to ${targetDeviceName}. If that's a PC with the extension running, it'll land in its Anna downloads folder shortly.`
        : `Couldn't send ${entry.name}: ${result.error}`
    );
  }

  async function createNewProject(name: string) {
    const trimmed = name.trim();

    if (!trimmed) {
      setProjectNamePrompt(true);
      return;
    }

    let createdId: string | null = null;

    setProjects((previous) => {
      const { projects: next, project } = createProject(previous, trimmed);
      createdId = project.id;
      setActiveProjectId(project.id);
      return next;
    });

    pushChat(
      "anna",
      `Created the "${trimmed}" project — it's in Templates now, and any file you create next goes into it.`
    );

    if (isLibraryAvailable() && createdId) {
      const folder = await createLibraryFolder(trimmed);
      if (folder) {
        setProjects((previous) => setProjectCloudFolderId(previous, createdId!, folder.id));
      }
    }
  }

  function handleProjectNameConfirm() {
    const name = projectNameDraft.trim();
    if (!name) return;

    setProjectNameDraft("");
    setProjectNamePrompt(false);
    void createNewProject(name);
  }

  async function openProjectFromList(project: AnnaProject) {
    setActiveProjectId(project.id);

    const loadedFile = memory.find((entry) => project.fileIds.includes(entry.id));

    if (loadedFile) {
      selectMemoryFile(loadedFile.id);
      pushChat("anna", `Opened "${project.name}" — showing ${loadedFile.name}.`);
      return;
    }

    if (isLibraryAvailable() && project.cloudFolderId) {
      const cloudFiles = await listLibraryFiles(project.cloudFolderId);

      if (cloudFiles.length > 0) {
        pushChat(
          "anna",
          `Opened "${project.name}" — pulling ${cloudFiles.length} saved file${
            cloudFiles.length === 1 ? "" : "s"
          } from your library…`
        );

        let firstEntryId: string | null = null;

        for (const cloudFile of cloudFiles) {
          const content = await loadLibraryFileContent(cloudFile);
          if (content === null) continue;

          const entry = createAnnaFileFromText(cloudFile.name, content);
          firstEntryId = firstEntryId ?? entry.id;

          setMemory((previous) => addNewFile(previous, entry));
          setProjects((previous) => attachFileToProject(previous, project.id, entry.id));
        }

        if (firstEntryId) selectMemoryFile(firstEntryId);
        return;
      }
    }

    if (project.fileIds.length > 0) {
      pushChat("anna", `Opened "${project.name}", but none of its files are loaded this session yet.`);
    } else {
      pushChat("anna", `Opened "${project.name}" — it's empty so far.`);
    }
  }

  const isImage = !!visibleFile && visibleFile.raw.type.startsWith("image/");
  const isPdf =
    !!visibleFile &&
    (visibleFile.raw.type === "application/pdf" ||
      visibleFile.name.toLowerCase().endsWith(".pdf"));

  const isNative = isImage || isPdf;

  /*
   * ============================================================
   * ANNA ORB / TEXT SELECTION STATE
   * ============================================================
   *
   * orbPosition === null
   *     -> orb is in its normal top-right home position
   *
   * orbPosition !== null
   *     -> orb has been moved beside a real text selection
   *
   * isSelectionActive
   *     -> a highlighted selection is currently controlling the orb
   */

  const [orbPosition, setOrbPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const [isSelectionActive, setIsSelectionActive] = useState(false);

  const [selectionTier, setSelectionTier] = useState<
    "small" | "medium" | "large"
  >("small");

  const [activeEffect, setActiveEffect] = useState<string | null>(null);

  const [hasArrived, setHasArrived] = useState(false);

  /*
   * Detect an actual highlighted text selection.
   *
   * IMPORTANT:
   * We intentionally do NOT reset the orb when the selection
   * becomes collapsed here.
   *
   * The outside-click handler controls when the orb returns home.
   */
  useEffect(() => {
    function handleSelectionChange() {
      const selection = window.getSelection();

      if (!selection) return;

      // There is no real highlight.
      if (selection.isCollapsed) {
        return;
      }

      const text = selection.toString().trim();

      if (!text) {
        return;
      }

      if (selection.rangeCount === 0) {
        return;
      }

      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();

      // Ignore selections that don't have a visible bounding box.
      if (rect.width === 0 && rect.height === 0) {
        return;
      }

      /*
       * Determine how large the selected text is.
       */
      const length = text.length;

      let tier: "small" | "medium" | "large" = "small";

      if (length > 80) {
        tier = "large";
      } else if (length > 25) {
        tier = "medium";
      }

      setSelectionTier(tier);

      /*
       * Pick Anna's little reaction.
       */
      const effectsByTier = {
        small: ["🌚 what's that?", "🤔 uhn?"],
        medium: ["😼 ok, not that big", "😅 bruhh that's some selection"],
        large: ["🙄 damn, that's huge", "😨 okay, that's a big selection"],
      };

      const pool = effectsByTier[tier];
      const randomEffect =
        pool[Math.floor(Math.random() * pool.length)];

      setActiveEffect(randomEffect);

      /*
       * The orb goes slightly to the right of the selection
       * and slightly above it.
       *
       * We only do this because a REAL highlight exists.
       */
      setOrbPosition({
        x: rect.right + 12,
        y: rect.top - 10,
      });

      /*
       * Tell the UI that the orb is now controlled by
       * the current selection.
       */
      setIsSelectionActive(true);

      /*
       * Hide the reaction until the orb finishes travelling.
       */
      setHasArrived(false);
    }

    document.addEventListener(
      "selectionchange",
      handleSelectionChange
    );

    return () => {
      document.removeEventListener(
        "selectionchange",
        handleSelectionChange
      );
    };
  }, []);

  /*
   * ============================================================
   * OUTSIDE CLICK
   * ============================================================
   *
   * The orb ONLY returns home when the user clicks somewhere
   * outside the orb.
   */
  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      const target = event.target as Node;

      const orbElement = document.querySelector(
        ".ws-orb-wrap"
      );

      /*
       * Clicking anywhere inside the orb wrapper does nothing.
       *
       * This includes:
       * - the orb
       * - the comment
       * - the command input
       * - the Go button
       */
      if (orbElement && orbElement.contains(target)) {
        return;
      }

      /*
       * Nothing to dismiss.
       */
      if (!isSelectionActive) {
        return;
      }

      /*
       * Remove the browser highlight.
       */
      window.getSelection()?.removeAllRanges();

      /*
       * Return Anna to her home position.
       */
      setIsSelectionActive(false);
      setHasArrived(false);
      setActiveEffect(null);
      setOrbPosition(null);
    }

    document.addEventListener(
      "mousedown",
      handleOutsideClick
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick
      );
    };
  }, [isSelectionActive]);

  /*
   * Called when the orb finishes travelling to the selection.
   */
  function handleArrival() {
    if (!isSelectionActive) return;

    setHasArrived(true);
  }

  const previewUrl = useMemo(() => {
    if (!visibleFile || !isNative) return null;

    return URL.createObjectURL(visibleFile.raw);
  }, [visibleFile, isNative]);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const initialLines = useMemo(
    () =>
      visibleFile && !isNative
        ? splitLines(visibleFile.content)
        : [],
    [visibleFile, isNative]
  );

  const [lines, setLines] = useState<LineState[]>(
    initialLines
  );

  const [status, setStatus] = useState<
    "idle" | "scanning" | "done"
  >("idle");

  const [filledCount, setFilledCount] = useState(0);

  const timers = useRef<number[]>([]);
  const intervals = useRef<number[]>([]);

  /*
   * Reset document state when a different file becomes visible.
   */
  const fileKey = visibleFile ? visibleFile.id : null;

  const [trackedFileKey, setTrackedFileKey] =
    useState<string | null>(fileKey);

  if (fileKey !== trackedFileKey) {
    setTrackedFileKey(fileKey);
    setLines(initialLines);
    setStatus("idle");
    setFilledCount(0);
  }

  /*
   * ============================================================
   * REAL-TIME SYNC BACK INTO PROJECT MEMORY
   * ============================================================
   *
   * Any edit to `lines` (Anna filling a field, typing, etc.) is
   * mirrored straight back into the visible file's working copy —
   * that's what makes the white board and Anna's project memory the
   * same live document instead of two copies that drift apart.
   *
   * We skip the very first render after a file becomes visible
   * (`lines === initialLines`, same array reference), since that's
   * just the file loading in, not an edit.
   */
  useEffect(() => {
    if (!visibleFile || isNative) return;
    if (lines === initialLines) return;

    const joined = lines.map((line) => line.text).join("\n");
    if (joined === visibleFile.content) return;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- this IS the synchronization: an edit to `lines` (Anna's or the user's) needs to mirror into `memory` so the board and project memory never drift apart. There's no non-effect trigger point that covers every place `lines` changes.
    setMemory((previous) =>
      previous.map((entry) =>
        entry.id === visibleFile.id
          ? { ...entry, content: joined, modified: true }
          : entry
      )
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines]);

  /*
   * Cleanup timers.
   */
  useEffect(() => {
    const timerList = timers.current;
    const intervalList = intervals.current;

    return () => {
      timerList.forEach((timer) =>
        window.clearTimeout(timer)
      );

      intervalList.forEach((interval) =>
        window.clearInterval(interval)
      );
    };
  }, []);

  /*
   * ============================================================
   * DOCUMENT FILLING
   * ============================================================
   */

  /*
   * ============================================================
   * MANUAL EDITING
   * ============================================================
   *
   * The user can click straight into the board and type — this is
   * the same `lines` state Anna fills in, so a manual edit and an
   * Anna edit both flow through the same real-time sync into project
   * memory.
   */
  function handleLineEdit(
    index: number,
    event: React.FocusEvent<HTMLParagraphElement>
  ) {
    const element = event.currentTarget;
    const text = element.innerText.replace(/\u00A0/g, "");
    const html = element.innerHTML;

    setLines((previous) => {
      if (previous[index].text === text && previous[index].html === html) return previous;

      const next = [...previous];
      next[index] = { ...next[index], text, html, status: "plain" };
      return next;
    });
  }

  /*
   * ============================================================
   * WORD SIZE
   * ============================================================
   *
   * A small floating toolbar appears over any text the user selects
   * on the board, letting them resize just that selection — not the
   * whole line. The wrap happens directly in the DOM (contentEditable
   * already owns it), then gets committed into `lines` the same way a
   * manual edit does: `text` stays the plain canonical copy used for
   * saving/search, `html` carries the formatting for display only.
   */
  const docPageRef = useRef<HTMLDivElement>(null);
  const [sizeToolbar, setSizeToolbar] = useState<{ lineIndex: number; top: number; left: number } | null>(null);

  function handleDocSelection() {
    const selection = window.getSelection();
    const container = docPageRef.current;

    if (!selection || selection.isCollapsed || selection.rangeCount === 0 || !container) {
      setSizeToolbar(null);
      return;
    }

    const range = selection.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) {
      setSizeToolbar(null);
      return;
    }

    let node: Node | null = range.commonAncestorContainer;
    while (node && !(node instanceof HTMLElement && node.dataset.lineIndex !== undefined)) {
      node = node.parentNode;
    }

    if (!node) {
      setSizeToolbar(null);
      return;
    }

    const lineIndex = Number((node as HTMLElement).dataset.lineIndex);
    const rect = range.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();

    setSizeToolbar({
      lineIndex,
      top: rect.top - containerRect.top - 38,
      left: Math.max(0, rect.left - containerRect.left),
    });
  }

  function commitLineFormatting(index: number, element: HTMLElement) {
    const html = element.innerHTML;
    const text = element.innerText.replace(/\u00A0/g, "");

    setLines((previous) => {
      const next = [...previous];
      next[index] = { ...next[index], text, html, status: "plain" };
      return next;
    });
  }

  function applyFontSize(sizePx: number) {
    if (!sizeToolbar) return;

    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
      setSizeToolbar(null);
      return;
    }

    const range = selection.getRangeAt(0);

    try {
      const span = document.createElement("span");
      span.style.fontSize = `${sizePx}px`;
      range.surroundContents(span);
    } catch {
      pushChat(
        "anna",
        "That selection crosses more than I can resize at once — try selecting within a single line."
      );
      setSizeToolbar(null);
      return;
    }

    const element = docPageRef.current?.querySelector<HTMLElement>(
      `[data-line-index="${sizeToolbar.lineIndex}"]`
    );
    if (element) commitLineFormatting(sizeToolbar.lineIndex, element);

    selection.removeAllRanges();
    setSizeToolbar(null);
  }

  /*
   * ============================================================
   * DOWNLOAD
   * ============================================================
   *
   * Gets the visible file's current content onto the user's actual
   * disk — separate from "save," which only makes it permanent inside
   * Anna's project memory/library. Text files only, same boundary as
   * everywhere else PDFs/images stay native-only.
   */
  function handleDownload() {
    if (!visibleFile || isNative) return;

    const blob = new Blob([lines.map((line) => line.text).join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = visibleFile.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
  }

  function runFillScan() {
    setStatus("scanning");

    const targets = lines
      .map((line, index) => ({
        line,
        index,
      }))
      .filter(
        ({ line }) =>
          line.status === "pending" && line.label
      );

    if (targets.length === 0) {
      setStatus("done");
      return;
    }

    let delay = 300;
    let filled = 0;
    let completed = 0;

    function markComplete() {
      completed += 1;

      if (completed === targets.length) {
        setStatus("done");
      }
    }

    targets.forEach(({ line, index }) => {
      const hit = findInformation(line.label!);

      timers.current.push(
        window.setTimeout(() => {
          if (!hit || hit.confidence === "low") {
            markComplete();
            return;
          }

          const prefixMatch =
            line.text.match(FIELD_LINE);

          const prefix = prefixMatch
            ? `${prefixMatch[1]}${prefixMatch[2]} ${prefixMatch[3]} `
            : `${line.text} `;

          const value = hit.value;

          let shown = 0;

          const typingId = window.setInterval(() => {
            shown = Math.min(
              value.length,
              shown + 2
            );

            setLines((previous) => {
              const next = [...previous];

              next[index] = {
                ...next[index],
                text:
                  prefix + value.slice(0, shown),
                status:
                  shown >= value.length
                    ? "filled"
                    : "typing",
              };

              return next;
            });

            if (shown >= value.length) {
              window.clearInterval(typingId);

              filled += 1;
              setFilledCount(filled);

              markComplete();
            }
          }, 26);

          intervals.current.push(typingId);
        }, delay)
      );

      delay += 450;
    });
  }

  /*
   * ============================================================
   * ORB COMMAND
   * ============================================================
   */

  function handleOrbClick() {
    /*
     * The orb itself does NOT dismiss the selection.
     */
    if (!isAdvanced) {
      setLockedNote(true);

      window.setTimeout(() => {
        setLockedNote(false);
      }, 3200);

      return;
    }

    setCommandOpen((value) => !value);
  }

  function handleCommandSubmit(overrideValue?: string) {
    const value = (overrideValue ?? commandDraft).trim();

    if (!value) return;

    setCommandDraft("");
    pushChat("user", value);

    const action = matchWorkspaceRule(value);

    switch (action.type) {
      case "switch_file": {
        const wanted = action.targetFileName!.toLowerCase();

        const project = findProjectByName(projects, wanted);
        if (project) {
          void openProjectFromList(project);
          break;
        }

        const match = memory.find((entry) => {
          const base = entry.name.toLowerCase().replace(/\.[a-z0-9]+$/, "");
          return (
            entry.name.toLowerCase().includes(wanted) ||
            wanted.includes(base)
          );
        });

        if (match) {
          selectMemoryFile(match.id);
          pushChat("anna", `Switched to ${match.name} — that's on the board now.`);
        } else {
          pushChat(
            "anna",
            `I don't have a file or project called "${action.targetFileName}" yet. Open or create it first and I can switch to it.`
          );
        }
        break;
      }

      case "save": {
        if (!visibleFile) {
          pushChat("anna", "There's nothing open to save yet.");
          break;
        }

        const hadChanges = memory.some((entry) => entry.modified);
        setMemory((previous) => {
          const dirty = previous.filter((entry) => entry.modified);
          const saved = persistFiles(previous);
          syncFilesToExtension(saved);
          void syncFilesToLibrary(dirty);
          return saved;
        });

        pushChat(
          "anna",
          hadChanges
            ? isLibraryAvailable()
              ? "Saved — permanent, and backed up to your library."
              : "Saved — your changes are permanent now."
            : "Nothing's changed since the last save, but you're all set."
        );
        break;
      }

      case "download": {
        if (!visibleFile) {
          pushChat("anna", "There's nothing open to download yet.");
          break;
        }

        if (isNative) {
          pushChat("anna", "I can't repackage a PDF or image for download yet — right-click it and save from there.");
          break;
        }

        handleDownload();
        pushChat("anna", `Downloaded ${visibleFile.name} to your device.`);
        break;
      }

      case "fill_fields": {
        if (isNative || lines.length === 0) {
          pushChat("anna", "This file doesn't have fillable text fields I can scan for.");
          break;
        }

        runFillScan();
        pushChat("anna", `On it — scanning ${visibleFile?.name ?? "this file"} for fields to fill in.`);
        break;
      }

      case "find_replace": {
        if (isNative) {
          pushChat("anna", "I can't edit text directly inside a PDF or image yet — only in text documents.");
          break;
        }

        const find = action.find!;
        const replace = action.replace!;
        const needle = find.toLowerCase();

        let hits = 0;

        setLines((previous) =>
          previous.map((line) => {
            if (!line.text.toLowerCase().includes(needle)) return line;
            hits += 1;

            const pattern = new RegExp(
              find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
              "ig"
            );

            return {
              ...line,
              text: line.text.replace(pattern, replace),
              status: "filled",
            };
          })
        );

        pushChat(
          "anna",
          hits > 0
            ? `Changed "${find}" to "${replace}" — you'll see it update on the board.`
            : `I couldn't find "${find}" in ${visibleFile?.name ?? "this file"}.`
        );
        break;
      }

      case "create_file": {
        const entry = createEmptyAnnaFile(action.name ?? `Untitled ${memory.length + 1}`);
        setMemory((previous) => addNewFile(previous, entry));

        if (activeProjectId) {
          setProjects((previous) => attachFileToProject(previous, activeProjectId, entry.id));
        }

        pushChat(
          "anna",
          activeProjectId
            ? `Created ${entry.name} in the current project — it's open on the board.`
            : `Created ${entry.name} — it's open on the board and in project memory.`
        );
        break;
      }

      case "create_project": {
        if (action.name) {
          void createNewProject(action.name);
        } else {
          setProjectNamePrompt(true);
          pushChat("anna", "Sure — what should I call the project?");
        }
        break;
      }

      default: {
        pushChat(
          "anna",
          `I didn't catch a specific instruction there. ${WORKSPACE_RULE_HINT}`
        );
      }
    }
  }

  /*
   * ============================================================
   * PROJECT / DEVICE ACTIONS
   * ============================================================
   */

  function addProjectPlugin() {
    const name = window.prompt(
      "Name this project's plug-in:"
    );

    if (name && name.trim()) {
      setProjectPlugins((previous) => [
        ...previous,
        name.trim(),
      ]);
    }
  }

  function addDevice() {
    const name = window.prompt("Device name:");

    if (name && name.trim()) {
      setDevices((previous) => [
        ...previous,
        name.trim(),
      ]);
    }
  }

  /*
   * ============================================================
   * RENDER
   * ============================================================
   */

  return (
    <div className="ws-shell">

      {/* ======================================================
          LEFT RAIL
      ====================================================== */}

      <aside className="ws-rail">

        <div className="ws-rail-section">
          <span className="ws-rail-heading">
            Available plugins
          </span>

          <ul className="ws-rail-list">
            {PLUGIN_PORTS.map((plugin) => (
              <li
                key={plugin.id}
                className="ws-rail-item"
              >
                <span
                  className="ws-rail-item-icon"
                  aria-hidden="true"
                >
                  {plugin.icon}
                </span>

                <span className="ws-rail-item-label">
                  {plugin.title}
                </span>

                <span
                  className={`ws-dot ${
                    isHubConnected(
                      plugin.id as HubId
                    )
                      ? "ws-dot--on"
                      : ""
                  }`}
                  aria-hidden="true"
                />
              </li>
            ))}
          </ul>
        </div>

        <div className="ws-rail-section">
          <span className="ws-rail-heading">
            Project plugins
          </span>

          <ul className="ws-rail-list">
            {projectPlugins.length === 0 && (
              <li className="ws-rail-empty">
                None added for this project yet.
              </li>
            )}

            {projectPlugins.map((plugin, index) => (
              <li
                key={index}
                className="ws-rail-item"
              >
                <span
                  className="ws-rail-item-icon"
                  aria-hidden="true"
                >
                  ✦
                </span>

                <span className="ws-rail-item-label">
                  {plugin}
                </span>
              </li>
            ))}
          </ul>

          <button
            className="ws-rail-add"
            onClick={addProjectPlugin}
          >
            + Add plug-in for this project
          </button>
        </div>

        <div className="ws-rail-section">
          <span className="ws-rail-heading">
            Connected devices
          </span>

          <ul className="ws-rail-list">
            {devices.length === 0 && (
              <li className="ws-rail-empty">
                No devices connected.
              </li>
            )}

            {devices.map((device, index) => (
              <li
                key={index}
                className="ws-rail-item"
              >
                <span
                  className="ws-rail-item-icon"
                  aria-hidden="true"
                >
                  📶
                </span>

                <span className="ws-rail-item-label">
                  {device}
                </span>
              </li>
            ))}
          </ul>

          <button
            className="ws-rail-add"
            onClick={addDevice}
          >
            + Connect a device
          </button>
        </div>

        <div className="ws-rail-section ws-rail-section--pinned">
          <button
            className="ws-pill ws-addons-pill"
            onClick={() =>
              setAddonsOpen((value) => !value)
            }
          >
            <span>Addons</span>

            <svg
              className={`ws-chevron ${
                addonsOpen
                  ? "ws-chevron--up"
                  : ""
              }`}
              viewBox="0 0 24 24"
              width="12"
              height="12"
              stroke="currentColor"
              strokeWidth="2"
              fill="none"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>

          {addonsOpen && (
            <ul className="ws-folder-list">
              {ADDON_FOLDERS.map((folder) =>
                folder === "Templates" ? (
                  <li
                    key={folder}
                    className="ws-folder-item ws-folder-item--expand"
                    onClick={() => setTemplatesOpen((value) => !value)}
                  >
                    <span aria-hidden="true">🗂️</span>
                    {folder}
                    <span className="ws-folder-count">
                      {projects.length}
                    </span>
                  </li>
                ) : (
                  <li
                    key={folder}
                    className="ws-folder-item"
                  >
                    <span aria-hidden="true">
                      🗂️
                    </span>

                    {folder}
                  </li>
                )
              )}

              {/* ==============================================
                  TEMPLATES — ANNA'S PROJECTS

                  Projects Anna creates on request live here.
                  Opening one makes it the active project — new
                  files get attached to it, and if any of its
                  files are already in memory it jumps to one.
              ============================================== */}

              {templatesOpen && projects.length === 0 && (
                <li className="ws-folder-empty">
                  No projects yet — try "create a project"
                </li>
              )}

              {templatesOpen &&
                projects.map((project) => (
                  <li
                    key={project.id}
                    className={`ws-folder-item ws-folder-item--file ws-folder-item--nested ${
                      project.id === activeProjectId
                        ? "ws-folder-item--active"
                        : ""
                    }`}
                    onClick={() => void openProjectFromList(project)}
                  >
                    <span aria-hidden="true">📁</span>
                    {project.name}
                  </li>
                ))}

              {/* ==============================================
                  ANNA'S PROJECT MEMORY

                  Every file that has entered the workspace this
                  session lives here. Clicking one makes it the
                  visible file — the same file both the white
                  board and Anna are now looking at.
              ============================================== */}

              <li className="ws-folder-item ws-folder-item--memory">
                <span aria-hidden="true">🧠</span>
                Anna's project memory
              </li>

              {memory.length === 0 && (
                <li className="ws-folder-empty">
                  No files yet
                </li>
              )}

              {memory.map((entry) => (
                <li
                  key={entry.id}
                  className={`ws-folder-item ws-folder-item--file ${
                    entry.visible
                      ? "ws-folder-item--active"
                      : ""
                  }`}
                >
                  <span
                    aria-hidden="true"
                    onClick={() => selectMemoryFile(entry.id)}
                    style={{ display: "contents" }}
                  >
                    {entry.isImage
                      ? "🖼️"
                      : entry.isPdf
                      ? "📄"
                      : "📝"}
                  </span>

                  <span
                    onClick={() => selectMemoryFile(entry.id)}
                    style={{ flex: 1, cursor: "pointer" }}
                  >
                    {entry.name}
                  </span>

                  {entry.modified && (
                    <span
                      className="ws-folder-dot"
                      aria-hidden="true"
                      title="Unsaved changes"
                    />
                  )}

                  <button
                    className="ws-send-btn"
                    title="Send to a connected device"
                    onClick={(event) => {
                      event.stopPropagation();
                      openSendMenu(entry.id);
                    }}
                  >
                    →
                  </button>

                  {sendMenuFileId === entry.id && (
                    <div
                      className="ws-send-menu"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {sendDevicesLoading && <div className="ws-send-menu-note">Loading devices…</div>}

                      {!sendDevicesLoading && sendDevices.length === 0 && (
                        <div className="ws-send-menu-note">No connected devices — pair one in Settings.</div>
                      )}

                      {!sendDevicesLoading &&
                        sendDevices.map((device) => (
                          <button
                            key={device.id}
                            className="ws-send-menu-item"
                            disabled={sendingFileId === entry.id}
                            onClick={() => handleSendFile(entry, device.deviceId, device.deviceName)}
                          >
                            {device.deviceName}
                            <span className="ws-send-menu-item-id">{device.deviceId}</span>
                          </button>
                        ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {/* ======================================================
          MODEL SELECT
      ====================================================== */}

      <div className="ws-model-wrap">
        <button
          className="ws-pill ws-model-pill"
          onClick={() =>
            setModelOpen((value) => !value)
          }
        >
          <span className="ws-pill-name">
            Anna
          </span>

          <span className="ws-pill-version">
            {model.version}
          </span>

          <svg
            className={`ws-chevron ${
              modelOpen
                ? "ws-chevron--up"
                : ""
            }`}
            viewBox="0 0 24 24"
            width="12"
            height="12"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>

        {modelOpen && (
          <div className="ws-dropdown">
            <span className="ws-dropdown-label">
              Select model
            </span>

            {MODELS.map((modelOption) => (
              <button
                key={modelOption.id}
                className={`ws-model-row ${
                  modelOption.status ===
                  "unavailable"
                    ? "ws-model-row--disabled"
                    : ""
                } ${
                  modelOption.id === model.id
                    ? "ws-model-row--active"
                    : ""
                }`}
                disabled={
                  modelOption.status ===
                  "unavailable"
                }
                onClick={() => {
                  onSelectModel(modelOption);
                  setModelOpen(false);
                }}
              >
                Annastasis {modelOption.version}{" "}
                {modelOption.tag ?? ""}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ======================================================
          TOP RIGHT
      ====================================================== */}

      <div className="ws-top-right">

        <div className="ws-more-wrap">
          <button
            className="ws-icon-btn"
            onClick={() =>
              setMenuOpen((value) => !value)
            }
            aria-label="More options"
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="currentColor"
            >
              <circle
                cx="5"
                cy="12"
                r="1.6"
              />
              <circle
                cx="12"
                cy="12"
                r="1.6"
              />
              <circle
                cx="19"
                cy="12"
                r="1.6"
              />
            </svg>
          </button>

          {menuOpen && (
            <div className="ws-dropdown ws-dropdown--right">
              <button
                className="ws-model-row"
                onClick={() => {
                  setMenuOpen(false);
                  onRequestUpload();
                }}
              >
                Open a file…
              </button>

              <button
                className="ws-model-row"
                onClick={() => {
                  setMenuOpen(false);
                  handleExitRequest();
                }}
              >
                Exit workspace
              </button>
            </div>
          )}
        </div>

        {exitPrompt && (
          <div className="anna-modal-overlay" onClick={() => setExitPrompt(null)}>
            <div
              className="anna-glass-card anna-upload-card"
              onClick={(event) => event.stopPropagation()}
            >
              <h3 className="anna-modal-title">Save changes before leaving?</h3>
              <p className="anna-modal-sub">
                {exitPrompt.length === 1
                  ? `You have unsaved edits in ${exitPrompt[0].name}.`
                  : `You have unsaved edits in ${exitPrompt.length} files: ${exitPrompt
                      .map((entry) => entry.name)
                      .join(", ")}.`}
              </p>

              <div className="anna-modal-actions">
                <button className="anna-btn anna-btn--primary" onClick={handleSaveAndExit}>
                  Save changes
                </button>
                <button className="anna-btn" onClick={handleDiscardAndExit}>
                  Don't save
                </button>
                <button className="anna-btn" onClick={() => setExitPrompt(null)}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================================================
            NAME YOUR PROJECT

            Opens when Anna needs a project name — either the
            user said "create a project" with no name, or asked
            to create one and Anna needs to check first.
        ================================================== */}

        {projectNamePrompt && (
          <div
            className="anna-modal-overlay"
            onClick={() => {
              setProjectNamePrompt(false);
              setProjectNameDraft("");
            }}
          >
            <div
              className="anna-glass-card anna-upload-card"
              onClick={(event) => event.stopPropagation()}
            >
              <h3 className="anna-modal-title">Name your project</h3>
              <p className="anna-modal-sub">
                It'll be saved in Templates so you can reopen it any time.
              </p>

              <input
                autoFocus
                className="anna-command-input ws-project-name-input"
                placeholder="Project name…"
                value={projectNameDraft}
                onChange={(event) => setProjectNameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    handleProjectNameConfirm();
                  }
                }}
              />

              <div className="anna-modal-actions">
                <button
                  className="anna-btn anna-btn--primary"
                  onClick={handleProjectNameConfirm}
                  disabled={!projectNameDraft.trim()}
                >
                  Create project
                </button>
                <button
                  className="anna-btn"
                  onClick={() => {
                    setProjectNamePrompt(false);
                    setProjectNameDraft("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          className="ws-icon-btn"
          onClick={onOpenProfile}
          aria-label="Profile"
        >
          {profileInitial ? (
            <span className="ws-avatar-initial">
              {profileInitial}
            </span>
          ) : (
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              stroke="currentColor"
              strokeWidth="1.6"
              fill="none"
            >
              <circle
                cx="12"
                cy="8"
                r="4"
              />

              <path
                d="M4 20c1.5-4 5-6 8-6s6.5 2 8 6"
                strokeLinecap="round"
              />
            </svg>
          )}
        </button>

        {/* ==================================================
            ANNA ORB

            null position = top-right home
            actual position = beside highlighted text
        ================================================== */}

        <div
          className={`ws-orb-wrap ${
            isSelectionActive
              ? "ws-orb-wrap--selected"
              : ""
          }`}
          onTransitionEnd={handleArrival}
          style={{
            position: "fixed",

            /*
             * HOME POSITION
             *
             * When there is no selection, Anna stays here.
             */
            ...(orbPosition === null
              ? {
                  right: "24px",
                  top: "24px",
                }
              : {
                  /*
                   * SELECTION POSITION
                   *
                   * Once text is highlighted, these values
                   * move Anna beside it.
                   */
                  left: `${orbPosition.x}px`,
                  top: `${orbPosition.y}px`,
                }),

            zIndex: 1000,

            transition:
              "left 0.45s cubic-bezier(0.34, 1.56, 0.64, 1), " +
              "top 0.45s cubic-bezier(0.34, 1.56, 0.64, 1), " +
              "right 0.45s cubic-bezier(0.34, 1.56, 0.64, 1)",
          }}
        >

          {/* ================================================
              SMALL COMMENT PILL

              Appears only AFTER Anna arrives beside the
              highlighted selection.

              It stays there until the user clicks outside
              the orb.
          ================================================ */}

          {isSelectionActive &&
            hasArrived &&
            activeEffect && (
              <div
                className={`ws-orb-effect ws-orb-effect--${selectionTier}`}
              >
                <span className="ws-effect-badge">
                  {activeEffect}
                </span>
              </div>
            )}

          {/* ================================================
              ORB
          ================================================ */}

          <button
            className={`ws-orb-btn ${
              isAdvanced
                ? "ws-orb-btn--glow"
                : ""
            }`}
            onClick={handleOrbClick}
            aria-label="Command Anna"
          >
            <AnimeOrb variant="pill" />
          </button>

          {/* ================================================
              NORMAL HOME INSTRUCTION

              Don't show this while Anna is interacting
              with a highlighted selection.
          ================================================ */}

          {isAdvanced &&
            !commandOpen &&
            !isSelectionActive && (
              <span className="ws-orb-note">
                Tap the orb to command Anna on what
                to do in the workspace
              </span>
            )}

          {/* ================================================
              LOCKED MODEL MESSAGE
          ================================================ */}

          {lockedNote && (
            <span className="ws-orb-note ws-orb-note--locked">
              Switch to Annastasis 15.3 to let Anna
              start editing here
            </span>
          )}

          {/* ================================================
              COMMAND BAR
          ================================================ */}

          {commandOpen && (
            <div
              className="ws-command-bar"
              onMouseDown={(event) =>
                event.stopPropagation()
              }
              onClick={(event) =>
                event.stopPropagation()
              }
            >
              {annaChat.length > 0 && (
                <div className="ws-chat-log" ref={chatLogRef}>
                  {annaChat.map((entry, index) => (
                    <div
                      key={index}
                      className={`ws-chat-row ws-chat-row--${entry.role}`}
                    >
                      <span className="ws-chat-bubble">
                        {entry.text}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="ws-command-input-row">
                <input
                  autoFocus
                  className="ws-command-input"
                  placeholder={
                    voice.listening
                      ? "Listening…"
                      : voice.transcribing
                      ? "Transcribing…"
                      : "Tell Anna what to do…"
                  }
                  value={voice.listening && voice.interimText ? voice.interimText : commandDraft}
                  readOnly={voice.listening || voice.transcribing}
                  onChange={(event) =>
                    setCommandDraft(
                      event.target.value
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      handleCommandSubmit();
                    }
                  }}
                />

                {voice.mode !== "unsupported" && (
                  <button
                    className={`ws-command-mic ${voice.listening ? "ws-command-mic--active" : ""}`}
                    disabled={voice.transcribing}
                    onClick={() => (voice.listening ? voice.stop() : voice.start())}
                    aria-label={voice.listening ? "Stop listening" : "Speak to Anna"}
                  >
                    {voice.transcribing ? (
                      <span className="anna-mic-spinner" aria-hidden="true" />
                    ) : (
                      "🎤"
                    )}
                  </button>
                )}

                <button
                  className="ws-command-send"
                  onClick={() => handleCommandSubmit()}
                  disabled={!commandDraft.trim()}
                >
                  Go
                </button>
              </div>

              {voice.error && <p className="ws-command-mic-error">{voice.error}</p>}
            </div>
          )}
        </div>
      </div>

      {/* ======================================================
          CENTER BOARD
      ====================================================== */}

      <div className="ws-board-wrap">
        <div className="ws-board">

          {!visibleFile && (
            <div className="ws-board-empty">
              <p>Nothing open yet.</p>

              <button
                className="ws-btn"
                onClick={onRequestUpload}
              >
                Open a file
              </button>
            </div>
          )}

          {visibleFile &&
            isNative &&
            previewUrl &&
            isPdf && (
              <iframe
                className="ws-native-frame"
                src={`${previewUrl}#toolbar=1`}
                title={visibleFile.name}
              />
            )}

          {visibleFile &&
            isNative &&
            previewUrl &&
            isImage && (
              <img
                className="ws-native-image"
                src={previewUrl}
                alt={visibleFile.name}
              />
            )}

          {visibleFile && !isNative && (
            <div
              className="ws-doc-page"
              ref={docPageRef}
              onMouseUp={handleDocSelection}
              onKeyUp={(event) => {
                if (event.shiftKey) handleDocSelection();
              }}
            >
              {lines.map((line, index) => (
                <p
                  key={index}
                  data-line-index={index}
                  className={`ws-doc-line ws-doc-line--${line.status}`}
                  contentEditable
                  suppressContentEditableWarning
                  onBlur={(event) => handleLineEdit(index, event)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      (event.target as HTMLElement).blur();
                    }
                  }}
                  dangerouslySetInnerHTML={{
                    __html: line.html ?? escapeHtml(line.text || "\u00A0"),
                  }}
                />
              ))}

              {sizeToolbar && (
                <div
                  className="ws-size-toolbar"
                  style={{ top: sizeToolbar.top, left: sizeToolbar.left }}
                  onMouseDown={(event) => event.preventDefault()}
                >
                  <button onClick={() => applyFontSize(12)}>S</button>
                  <button onClick={() => applyFontSize(14.5)}>M</button>
                  <button onClick={() => applyFontSize(19)}>L</button>
                  <button onClick={() => applyFontSize(26)}>XL</button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ====================================================
            FILE NAME
        ==================================================== */}

        {visibleFile && (
          <div className="ws-filename-tag">
            <span>{visibleFile.name}</span>

            {visibleFile.modified && (
              <span className="ws-filename-status" title="Not yet saved permanently">
                Unsaved
              </span>
            )}

            {status === "scanning" && (
              <span className="ws-filename-status">
                Looking for fields to fill in…
              </span>
            )}

            {status === "done" &&
              filledCount > 0 && (
                <span className="ws-filename-status">
                  Filled in {filledCount} field
                  {filledCount === 1
                    ? ""
                    : "s"}
                  .
                </span>
              )}

            {!isNative && (
              <button
                className="ws-download-btn"
                title="Download this file"
                onClick={handleDownload}
              >
                ⬇ Download
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}