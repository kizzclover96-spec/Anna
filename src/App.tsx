import { useEffect, useRef, useState } from "react";
import "./App.css";
import { getResponse, isAssistRequest, isFormFillRequest, isOpenWorkspaceRequest, typingDelay } from "./actions";
import { getPeekIntent, getEditIntent, evaluateRules } from "./rules";
import { getHubIntent } from "./hubIntents";
import { updateItemContent, applyTextEdit, loadPluginState, isHubConnected, listReadableItems, truncateText, type HubId } from "./plugins";
import {
  createInitialContext,
  isBareReferenceQuestion,
  withItem,
  withTopic,
  type ConversationContext,
} from "./conversationContext";
import { personality } from "./personality";
import { TeachAnnaModal, type KnowledgeEntry } from "./knowledge";
import { saveKnowledgeEntry, suggestGlobalKnowledge } from "./knowledgeApi";
import { MODELS, DEFAULT_MODEL_ID, type ModelOption } from "./models";
import { loadProfile, saveProfile, type UserProfile } from "./profile";
import type { CvProfileGuess } from "./plugins";
import { callGeminiFlash, cleanJsonResponse, isGeminiAvailable, GeminiError } from "./gemini";
import { captureScreenFrame } from "./screenCapture";
import { syncToExtension } from "./extensionBridge";
import { ConnectionAnimation } from "./components/ConnectionAnimation";
import { useVoiceInput } from "./useVoiceInput";
import { Header } from "./components/Header";
import { SideDrawer } from "./components/SideDrawer";
import { ProfileModal } from "./components/ProfileModal";
import { CompanionOrb } from "./components/CompanionOrb";
import { DocumentPopup } from "./components/DocumentPopup";
import { FileUploadPopup, type ReadyFile } from "./components/FileUploadPopup";
import { Workspace } from "./components/Workspace";

interface Message {
  id: number;
  role: "user" | "anna";
  text: string;
  blackboard?: { fileName: string; snippet: string };
  isEditing?: boolean;
}

interface PendingPeek {
  hub: HubId;
  itemId: string;
  fileName: string;
  snippet: string;
}

interface PendingEditClarify {
  hub: HubId;
  itemId: string;
  fileName: string;
  target: string;
}

interface EditSession {
  hub: HubId;
  itemId: string;
  fileName: string;
  target: string;
  newValue: string;
  status: "working" | "paused";
  messageId: number;
}

interface LastItem {
  hub: HubId;
  itemId: string;
  fileName: string;
}

/** Where the "help me with this" flow currently sits — asking whether
 *  the thing to work on is on-screen or elsewhere, then (if here)
 *  whether the user has it as a file to hand over. */
type FormFlowStage = "ask-location" | "ask-has-file";

interface DocPopupState {
  fileName: string;
  snippet: string;
}

/** The workspace can be opened blank (via "open workspace") or with a
 *  file already loaded into it (via the upload flow). Any file just
 *  displays in the board exactly as it is — no separate "form" mode. */
interface WorkspaceState {
  file: ReadyFile | null;
}

function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [isTyping, setIsTyping] = useState(false);

  const voice = useVoiceInput((text) => handleSend(text));

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(() => loadProfile());

  const [selectedModel, setSelectedModel] = useState<ModelOption>(
    MODELS.find((m) => m.id === DEFAULT_MODEL_ID)!
  );
  const [internetWarningOpen, setInternetWarningOpen] = useState(false);
  const [companionActive, setCompanionActive] = useState(false);

  const [screenShareActive, setScreenShareActive] = useState(false);
  const [editModeActive, setEditModeActive] = useState(false);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const [connectionAnimation, setConnectionAnimation] = useState<{ active: boolean; deviceCount: number }>({
    active: false,
    deviceCount: 0,
  });

  function handleDeviceConnected(deviceCount: number) {
    setDrawerOpen(false);
    setConnectionAnimation({ active: true, deviceCount });
  }

  const [teach, setTeach] = useState<{ open: boolean; pendingText: string }>({
    open: false,
    pendingText: "",
  });

  const [pendingPeek, setPendingPeek] = useState<PendingPeek | null>(null);
  const [pendingEditClarify, setPendingEditClarify] = useState<PendingEditClarify | null>(null);
  const [editSession, setEditSession] = useState<EditSession | null>(null);
  const [adjustBarOpen, setAdjustBarOpen] = useState(false);
  const [adjustDraft, setAdjustDraft] = useState("");
  const editTimeoutRef = useRef<number | undefined>(undefined);
  // Whatever file "it"/"the plugin" should resolve to right now — set
  // whenever a peek or edit successfully pins down a specific file.
  const [lastItem, setLastItem] = useState<LastItem | null>(null);
  // What the conversation is currently "about" — set as soon as a hub
  // is even mentioned (not just once a specific file is resolved), so
  // a bare follow-up like "what is that?" still has something to
  // resolve against. See conversationContext.ts for the full design.
  const [convContext, setConvContext] = useState<ConversationContext>(createInitialContext());

  // "Help me with this" flow: ask location → (if here) ask for a file
  // → upload popup → action picker → fullscreen workspace.
  const [formFlowStage, setFormFlowStage] = useState<FormFlowStage | null>(null);
  const [docPopup, setDocPopup] = useState<DocPopupState | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);

  const threadEndRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(0);

  const started = messages.length > 0;

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping]);

  useEffect(() => {
    return () => {
      screenStreamRef.current?.getTracks().forEach((track) => track.stop());
      window.clearTimeout(editTimeoutRef.current);
    };
  }, []);

  function nextId() {
    idRef.current += 1;
    return idRef.current;
  }

  function pushAnnaMessage(text: string) {
    setMessages((prev) => [...prev, { id: nextId(), role: "anna", text }]);
  }

  function pushBlackboardMessage(fileName: string, snippet: string) {
    setMessages((prev) => [
      ...prev,
      { id: nextId(), role: "anna", text: "Here it is:", blackboard: { fileName, snippet } },
    ]);
    setDocPopup({ fileName, snippet });
  }

  function startEditSession(hub: HubId, itemId: string, fileName: string, target: string, newValue: string, reply: string) {
    const messageId = nextId();
    setMessages((prev) => [...prev, { id: messageId, role: "anna", text: reply, isEditing: true }]);

    const session: EditSession = { hub, itemId, fileName, target, newValue, status: "working", messageId };
    setEditSession(session);
    editTimeoutRef.current = window.setTimeout(() => completeEdit(session), 3200);
  }

  function completeEdit(session: EditSession) {
    const state = loadPluginState();
    const item = state[session.hub].find((i) => i.id === session.itemId);
    const currentContent = item?.content ?? "";
    const newContent = applyTextEdit(currentContent, session.target, session.newValue);
    updateItemContent(session.hub, session.itemId, newContent);

    pushAnnaMessage(`Done — updated "${session.target}" in "${session.fileName}".`);
    setEditSession(null);
  }

  function handleInterruptEdit() {
    if (!editSession || editSession.status !== "working") return;
    window.clearTimeout(editTimeoutRef.current);
    setEditSession({ ...editSession, status: "paused" });
    setAdjustBarOpen(true);
    setAdjustDraft("");
  }

  function handleAdjustSubmit() {
    const value = adjustDraft.trim();
    if (!value || !editSession) return;

    setAdjustDraft("");
    setAdjustBarOpen(false);

    const saysYes = /\b(yes|yeah|yep|sure|please)\b/i.test(value);

    if (saysYes) {
      pushAnnaMessage("Okay — what should I do instead?");
      setEditSession(null);
      return;
    }

    pushAnnaMessage("Bruh, don't interrupt me while I work 😤");
    const resumed: EditSession = { ...editSession, status: "working" };
    setEditSession(resumed);
    editTimeoutRef.current = window.setTimeout(() => completeEdit(resumed), 1600);
  }

  function stopScreenShare() {
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    setScreenShareActive(false);
    setEditModeActive(false);
  }

  async function requestScreenShare(needsEdit: boolean) {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      screenStreamRef.current = stream;
      setScreenShareActive(true);
      setEditModeActive(needsEdit);

      // If the user closes sharing from the browser/OS chrome directly,
      // reflect that back in the UI instead of leaving stale state.
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        stopScreenShare();
        pushAnnaMessage("Looks like screen sharing stopped on your end — let me know when you want to pick it back up.");
      });

      pushAnnaMessage(
        needsEdit
          ? "Got it, I can see your screen now — go ahead and point me to the fields and I'll fill them in."
          : "Thanks, I can see your screen now. I'll walk you through what to fill in, but you'll need to type it in yourself on 1.00."
      );
    } catch {
      pushAnnaMessage("I didn't get permission to view your screen, so I can't help with the form until that's shared.");
    }
  }

  /*
   * ============================================================
   * GEMINI FORM FILL (Annastasis 15.3 only)
   * ============================================================
   *
   * Triggered when the user asks Anna to fill a form while a screen
   * is already shared. Anna grabs one still frame of the screen,
   * gathers whatever's connected in Personal/Files, and asks Gemini
   * to match the visible fields to that data — never inventing a
   * value that isn't actually backed by something connected.
   */
  async function handleGeminiFormFill(userText: string) {
    if (!isGeminiAvailable(selectedModel)) {
      pushAnnaMessage(
        "Filling a form straight from your screen needs Annastasis 15.3 — switch models and ask me again."
      );
      return;
    }

    if (!screenStreamRef.current) {
      pushAnnaMessage("I don't see a shared screen yet — share it first and I'll take a look.");
      return;
    }

    setIsTyping(true);

    try {
      const frame = await captureScreenFrame(screenStreamRef.current);

      if (!frame) {
        throw new GeminiError("Couldn't capture a frame from your shared screen.");
      }

      const readable = listReadableItems();
      const profile = loadProfile();

      if (readable.length === 0 && !profile) {
        setIsTyping(false);
        pushAnnaMessage(
          "I don't have anything connected to pull answers from yet — connect your Personal or Files plug-in first, then ask me again."
        );
        return;
      }

      const contextLines = [
        profile
          ? `Profile — name: ${profile.name || "unknown"}, age: ${profile.age || "unknown"}, email: ${profile.email || "unknown"}`
          : null,
        ...readable.map(
          ({ hub, item }) => `${hub} file "${item.fileName}": ${truncateText(item.content, 600)}`
        ),
      ]
        .filter(Boolean)
        .join("\n");

      const prompt = [
        "You are Anna, an assistant looking at a screenshot of a form the user just shared from their screen.",
        "Identify the visible form fields, and for each one, suggest a value using ONLY the connected information below.",
        "Never invent a value that isn't actually supported by that information — leave it as an empty string instead.",
        "",
        "Connected information:",
        contextLines || "(nothing connected)",
        "",
        `The user said: "${userText}"`,
        "",
        "Respond with ONLY a JSON array, no prose, no code fences, in this exact shape:",
        `[{"field": "Full name", "value": "Jane Doe", "source": "personal"}, {"field": "Postal code", "value": "", "source": "none"}]`,
      ].join("\n");

      const raw = await callGeminiFlash({
        prompt,
        image: { base64: frame, mimeType: "image/jpeg" },
        jsonOnly: true,
      });

      const parsed = JSON.parse(cleanJsonResponse(raw)) as {
        field: string;
        value: string;
        source: string;
      }[];

      setIsTyping(false);

      const resolved = parsed.filter((entry) => entry.value?.trim());
      const unresolved = parsed.filter((entry) => !entry.value?.trim());

      if (resolved.length === 0) {
        pushAnnaMessage(
          "I looked at the form, but nothing I have connected matches its fields — connect the right file in Personal or Files and ask me again."
        );
        return;
      }

      const lines = resolved.map((entry) => `• ${entry.field}: ${entry.value}`).join("\n");

      pushAnnaMessage(
        `Here's what I'd fill in:\n${lines}` +
          (unresolved.length > 0
            ? `\n\nI couldn't find anything for: ${unresolved.map((entry) => entry.field).join(", ")}.`
            : "")
      );
    } catch (error) {
      setIsTyping(false);
      const message = error instanceof GeminiError ? error.message : "Something went wrong reaching Gemini.";
      pushAnnaMessage(`I ran into a problem trying to fill that in: ${message}`);
    }
  }

  function handleSend(overrideText?: string) {
    const text = (overrideText ?? draft).trim();
    if (!text) return;

    setMessages((prev) => [...prev, { id: nextId(), role: "user", text }]);
    setDraft("");

    // If a screen is already shared and the user is asking Anna to
    // fill the form on it, that takes priority over every other flow
    // below — Gemini looks at the current frame + whatever's
    // connected and reports back what it would fill in.
    if (
      screenShareActive &&
      !pendingEditClarify &&
      !pendingPeek &&
      !formFlowStage &&
      isFormFillRequest(text)
    ) {
      handleGeminiFormFill(text);
      return;
    }

    // A pending "edit X to what exactly?" clarification — this message
    // IS the missing value (or, if target is empty, may contain both
    // the target and the value as "X to Y").
    if (pendingEditClarify) {
      const clarify = pendingEditClarify;
      setPendingEditClarify(null);
      setIsTyping(true);
      window.setTimeout(() => {
        setIsTyping(false);

        if (clarify.target) {
          // Only the value was missing.
          startEditSession(
            clarify.hub,
            clarify.itemId,
            clarify.fileName,
            clarify.target,
            text,
            `Editing "${clarify.fileName}": updating "${clarify.target}" to "${text}"…`
          );
          return;
        }

        // Both target and value were missing — see if this message
        // gives us both at once ("my email to john@new.com").
        const both = text.match(/^(.+?)\s+to\s+(.+)$/i);
        if (both) {
          const [, target, newValue] = both;
          startEditSession(
            clarify.hub,
            clarify.itemId,
            clarify.fileName,
            target.trim(),
            newValue.trim(),
            `Editing "${clarify.fileName}": updating "${target.trim()}" to "${newValue.trim()}"…`
          );
          return;
        }

        // Just a target so far — ask for the value next.
        pushAnnaMessage(`Edit "${text.trim()}" to what exactly?`);
        setPendingEditClarify({ hub: clarify.hub, itemId: clarify.itemId, fileName: clarify.fileName, target: text.trim() });
      }, typingDelay());
      return;
    }

    // A pending "want me to bring it up?" confirmation from getPeekIntent.
    if (pendingPeek) {
      const peek = pendingPeek;
      setPendingPeek(null);
      const peekItem = { hub: peek.hub, itemId: peek.itemId, fileName: peek.fileName };
      setLastItem(peekItem);
      setConvContext((ctx) => withItem(ctx, peekItem));
      const saysYes = /\b(yes|yeah|yep|sure|please|go ahead|show me|bring it up|ok|okay)\b/i.test(text);
      const saysNo = /\b(no|nah|nope|never ?mind)\b/i.test(text);

      if (saysYes) {
        setIsTyping(true);
        window.setTimeout(() => {
          setIsTyping(false);
          pushBlackboardMessage(peek.fileName, peek.snippet);
        }, typingDelay());
        return;
      }

      if (saysNo) {
        setIsTyping(true);
        window.setTimeout(() => {
          setIsTyping(false);
          pushAnnaMessage("No worries.");
        }, typingDelay());
        return;
      }
      // Neither a clear yes nor no — treat this as a new, unrelated
      // message and fall through to normal processing below.
    }

    // Step 1 of the "help me with this" flow — where is the thing to
    // work on?
    if (formFlowStage === "ask-location") {
      setFormFlowStage(null);
      // Checked first and given priority — "not here", "somewhere
      // else, in my browser" etc. all *contain* the bare word "here"
      // too, so elsewhere-phrasing must win over a same-message "here"
      // match rather than requiring the absence of one.
      const elsewhere = /\b(not here|somewhere else|another app|different app|another tab|different tab|in my browser|on my browser|in my computer|on my computer|another device|different device|other screen|elsewhere)\b/i.test(text);

      setIsTyping(true);
      window.setTimeout(() => {
        setIsTyping(false);

        if (elsewhere) {
          const computerOn = isHubConnected("computer");
          const webOn = isHubConnected("web");
          if (!computerOn && !webOn) {
            pushAnnaMessage(
              "I'll need my Computer or Web plug-in connected to reach outside this screen — head to the plug-in station and connect one, then ask me again."
            );
            return;
          }
          pushAnnaMessage("Got it — I'll need to see your screen for that. Sharing it now…");
          requestScreenShare(selectedModel.version === "15.3");
          return;
        }

        // Default to "here" for anything ambiguous.
        pushAnnaMessage("Do you have it as a file on your device?");
        setFormFlowStage("ask-has-file");
      }, typingDelay());
      return;
    }

    // Step 2 — do they have a file to hand over, or should Anna just
    // look at the screen instead?
    if (formFlowStage === "ask-has-file") {
      setFormFlowStage(null);
      setIsTyping(true);
      window.setTimeout(() => {
        setIsTyping(false);
        const saysYes = /\b(yes|yeah|yep|sure|i do|have it|got it)\b/i.test(text);
        const saysNo = /\b(no|nah|nope|don'?t have it)\b/i.test(text);

        if (saysNo && !saysYes) {
          pushAnnaMessage("No worries — you can share your screen instead so I can see it directly.");
          requestScreenShare(selectedModel.version === "15.3");
          return;
        }

        pushAnnaMessage("Perfect — drop it in and let's take a look.");
        setUploadOpen(true);
      }, typingDelay());
      return;
    }

    // "open workspace" — Anna confirms, then the workspace opens.
    if (isOpenWorkspaceRequest(text)) {
      setIsTyping(true);
      window.setTimeout(() => {
        setIsTyping(false);
        pushAnnaMessage("Opening workspace…");
        handleOpenWorkspace();
      }, typingDelay());
      return;
    }

    setIsTyping(true);

    window.setTimeout(() => {
      // The active topic (set as soon as a hub is even mentioned) wins
      // over lastItem's hub as the "what are we talking about" fallback,
      // since it can be set before any specific file is pinned down.
      const lastHub = convContext.activePlugin ?? lastItem?.hub ?? null;

      // "change my email in resume.pdf to john@new.com" — make an edit.
      // Checked first: specific plugin actions should beat generic
      // conversation, and edit phrasing is the most specific of all.
      const editIntent = getEditIntent(text, { lastItem });
      if (editIntent) {
        setIsTyping(false);
        if (editIntent.kind === "clarify") {
          pushAnnaMessage(editIntent.reply);
          setPendingEditClarify({
            hub: editIntent.hub,
            itemId: editIntent.itemId,
            fileName: editIntent.fileName,
            target: editIntent.target,
          });
          const item = { hub: editIntent.hub, itemId: editIntent.itemId, fileName: editIntent.fileName };
          setLastItem(item);
          setConvContext((ctx) => withItem(ctx, item));
        } else if (editIntent.kind === "not-found") {
          pushAnnaMessage(editIntent.reply);
        } else {
          const item = { hub: editIntent.hub, itemId: editIntent.itemId, fileName: editIntent.fileName };
          setLastItem(item);
          setConvContext((ctx) => withItem(ctx, item));
          startEditSession(editIntent.hub, editIntent.itemId, editIntent.fileName, editIntent.target, editIntent.newValue, editIntent.reply);
        }
        return;
      }

      // "check in resume.pdf if my email is correct" — does it exist?
      const peekIntent = getPeekIntent(text, { lastItem });
      if (peekIntent) {
        setIsTyping(false);
        pushAnnaMessage(peekIntent.reply);
        if (peekIntent.kind === "confirm") {
          setPendingPeek({ hub: peekIntent.hub, itemId: peekIntent.itemId, fileName: peekIntent.fileName, snippet: peekIntent.snippet });
          const item = { hub: peekIntent.hub, itemId: peekIntent.itemId, fileName: peekIntent.fileName };
          setLastItem(item);
          setConvContext((ctx) => withItem(ctx, item));
        }
        return;
      }

      // Status-style questions — "is the CV plugin connected?", "how
      // many plugins are connected?"
      const ruleResult = evaluateRules(text, selectedModel.version, lastHub);
      if (ruleResult) {
        setIsTyping(false);
        pushAnnaMessage(ruleResult.reply);
        return;
      }

      // Broader "ask about a hub" questions — "what's on my resume?",
      // or just "can you see my CV?" opening a topic for the first time.
      const hubIntent = getHubIntent(text, selectedModel.version, lastHub);
      if (hubIntent) {
        setIsTyping(false);
        pushAnnaMessage(hubIntent.reply);
        // Always keep the topic pinned to whichever hub this reply was
        // about, even when no specific file got resolved — that's what
        // lets a bare follow-up ("what is that?") keep working.
        if (hubIntent.item) {
          const item = { hub: hubIntent.hub, itemId: hubIntent.item.itemId, fileName: hubIntent.item.fileName };
          setLastItem(item);
          setConvContext((ctx) => withItem(ctx, item));
        } else {
          setConvContext((ctx) => withTopic(ctx, hubIntent.hub));
        }
        return;
      }

      // "Help me with this" style openers — checked after plugin
      // actions so it can't steal a message meant for them. Rather than
      // jumping straight to screen-sharing, Anna first asks where the
      // thing to work on actually is.
      if (isAssistRequest(text)) {
        setIsTyping(false);
        pushAnnaMessage("Is this on your current screen, or somewhere else — another app, tab, or device?");
        setFormFlowStage("ask-location");
        return;
      }

      // A bare reference question ("what?", "what is that", "why") with
      // an active topic already open, but that none of the above could
      // actually resolve (e.g. the topic's plugin has nothing readable
      // connected). Never let this fall through to prompts.ts's generic
      // keyword bank — it would just match the standalone word "what"
      // and reply with unrelated confusion/surprise filler.
      if (isBareReferenceQuestion(text) && convContext.topic && convContext.topic !== "general") {
        setIsTyping(false);
        pushAnnaMessage(
          `I don't have anything more specific to show you about that yet — want me to search for something in particular?`
        );
        return;
      }

      // Learned knowledge, then the general scripted conversation bank.
      const reply = getResponse(text, selectedModel.version);
      setIsTyping(false);

      if (reply) {
        pushAnnaMessage(reply);
      } else {
        pushAnnaMessage("I don't have a great way to answer that yet — mind teaching me one?");
        setTeach({ open: true, pendingText: text });
      }
    }, typingDelay());
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  }

  function handleTeachSave(entry: KnowledgeEntry, suggestGlobal: boolean) {
    saveKnowledgeEntry(entry);
    setTeach({ open: false, pendingText: "" });
    pushAnnaMessage(`Got it — I'll remember that. ${entry.response}`);

    if (suggestGlobal) {
      void suggestGlobalKnowledge(entry).then((result) => {
        pushAnnaMessage(
          result.ok
            ? "I've also sent that in for review — once an admin approves it, every Anna will know it too."
            : `I saved that for you, but couldn't submit it for everyone: ${result.error}`
        );
      });
    }
  }

  function handleSelectModel(model: ModelOption) {
    setSelectedModel(model);
    if (model.status === "dev") {
      setInternetWarningOpen(true);
    } else {
      setCompanionActive(false);
    }
  }

  function handleSaveProfile(next: UserProfile) {
    saveProfile(next);
    setProfile(next);
    setProfileModalOpen(false);
    void syncToExtension({ profile: next, files: [] });
  }

  function handleClearChat() {
    setMessages([]);
    setLastItem(null);
    setConvContext(createInitialContext());
    setFormFlowStage(null);
    setDocPopup(null);
    setUploadOpen(false);
    setWorkspace(null);
  }

  function handleCvProfileDetected(guess: CvProfileGuess) {
    setProfile((prev) => {
      const base: UserProfile = prev ?? { name: "", age: "", email: "" };
      const next: UserProfile = {
        name: base.name || guess.name || base.name,
        age: base.age,
        email: base.email || guess.email || base.email,
      };
      saveProfile(next);
      void syncToExtension({ profile: next, files: [] });
      return next;
    });
    pushAnnaMessage("Thanks for the CV — I've picked up a few details from it to help fill things in later.");
  }

  function handleWorkspaceStart(file: ReadyFile) {
    setUploadOpen(false);
    setWorkspace({ file });
  }

  function handleOpenWorkspace() {
    setWorkspace({ file: null });
  }

  function handleWorkspaceExit() {
    setWorkspace(null);
    pushAnnaMessage("Closed that up — let me know if you want to pick it back up or work on something else.");
  }

  const greetingName = profile?.name ? `, ${profile.name}` : "";

  return (
    <div className="anna-app">
      <div className="anna-bg-ray" aria-hidden="true" />

      <Header
        onOpenDrawer={() => setDrawerOpen(true)}
        selectedModel={selectedModel}
        onSelectModel={handleSelectModel}
        onOpenProfile={() => setProfileModalOpen(true)}
        onClearChat={handleClearChat}
        profileInitial={profile?.name ? profile.name.charAt(0).toUpperCase() : undefined}
        showCompanionToggle={selectedModel.status === "dev"}
        companionActive={companionActive}
        onToggleCompanion={() => setCompanionActive((v) => !v)}
      />

      <main className={`anna-main ${started ? "anna-main--chat" : "anna-main--landing"}`}>
        {!started && (
          <div className="anna-landing">
            <div className="anna-orb anna-orb--lg">
              <div className="anna-orb-inner" />
            </div>
            <div className="anna-greeting">
              <h1>Hey{greetingName}, I'm {personality.name}.</h1>
              <p>What are we working on?</p>
            </div>
          </div>
        )}

        {started && (
          <div className="anna-thread">
            {messages.map((message) => (
              <div key={message.id} className={`anna-row anna-row--${message.role}`}>
                {message.role === "anna" && (
                  <div className="anna-orb anna-orb--xs">
                    <div className="anna-orb-inner" />
                  </div>
                )}
                <div className={`anna-bubble anna-bubble--${message.role}`}>
                  {message.text}
                  {message.blackboard && (
                    <button
                      type="button"
                      className="anna-reopen-doc-btn"
                      onClick={() => setDocPopup(message.blackboard!)}
                    >
                      <span aria-hidden="true">📄</span> {message.blackboard.fileName}
                    </button>
                  )}
                  {message.isEditing && editSession?.messageId === message.id && editSession.status === "working" && (
                    <button className="anna-interrupt-btn" onClick={handleInterruptEdit}>
                      Interrupt
                    </button>
                  )}
                </div>
              </div>
            ))}

            {isTyping && (
              <div className="anna-row anna-row--anna">
                <div className="anna-orb anna-orb--xs">
                  <div className="anna-orb-inner" />
                </div>
                <div className="anna-bubble anna-bubble--anna anna-bubble--typing">
                  <span className="anna-dot" />
                  <span className="anna-dot" />
                  <span className="anna-dot" />
                </div>
              </div>
            )}

            <div ref={threadEndRef} />
          </div>
        )}
      </main>

      <div className={`anna-composer ${workspace ? "anna-composer--hidden" : ""}`}>
        {adjustBarOpen && (
          <div className="anna-adjust-bar">
            <span className="anna-adjust-label">Do you want to adjust something?</span>
            <input
              className="anna-adjust-input"
              autoFocus
              placeholder="yes / no…"
              value={adjustDraft}
              onChange={(e) => setAdjustDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdjustSubmit()}
            />
            <button className="anna-btn anna-btn--primary anna-adjust-send" onClick={handleAdjustSubmit} disabled={!adjustDraft.trim()}>
              Send
            </button>
          </div>
        )}
        {screenShareActive && (
          <div className="anna-share-banner">
            <span className="anna-share-dot" aria-hidden="true" />
            <span>
              {editModeActive
                ? "Screen sharing — edit mode active"
                : "Screen sharing — view only (1.00)"}
            </span>
            <button className="anna-btn anna-btn--ghost anna-share-stop" onClick={stopScreenShare}>
              Stop sharing
            </button>
          </div>
        )}
        <div className="anna-composer-inner">
          <textarea
            className="anna-input"
            placeholder={
              voice.listening
                ? "Listening…"
                : voice.transcribing
                ? "Transcribing…"
                : "Say something…"
            }
            value={voice.listening && voice.interimText ? voice.interimText : draft}
            rows={1}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            readOnly={voice.listening || voice.transcribing}
          />

          {voice.mode !== "unsupported" && (
            <button
              className={`anna-mic-btn ${voice.listening ? "anna-mic-btn--active" : ""}`}
              onClick={() => (voice.listening ? voice.stop() : voice.start())}
              disabled={voice.transcribing}
              aria-label={voice.listening ? "Stop listening" : "Speak to Anna"}
              title={
                voice.mode === "whisper"
                  ? "Speak to Anna (transcribed locally)"
                  : "Speak to Anna"
              }
            >
              {voice.transcribing ? (
                <span className="anna-mic-spinner" aria-hidden="true" />
              ) : (
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
                  <rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor" />
                  <path
                    d="M5 11a7 7 0 0 0 14 0M12 18v3"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
              )}
            </button>
          )}

          <button
            className="anna-send"
            onClick={() => handleSend()}
            disabled={!draft.trim()}
            aria-label="Send message"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
              <path
                d="M4 12L20 4L13 20L11 13L4 12Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        {voice.error && <p className="anna-mic-error">{voice.error}</p>}
      </div>

      <SideDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        modelVersion={selectedModel.version}
        onCvProfileDetected={handleCvProfileDetected}
        onDeviceConnected={handleDeviceConnected}
      />

      <ConnectionAnimation
        active={connectionAnimation.active}
        deviceCount={connectionAnimation.deviceCount}
        onComplete={() => setConnectionAnimation((prev) => ({ ...prev, active: false }))}
      />

      {companionActive && (
        <CompanionOrb
          modelVersion={selectedModel.version}
          onNeedsTeaching={(text) => setTeach({ open: true, pendingText: text })}
        />
      )}

      {profileModalOpen && (
        <ProfileModal
          initial={profile}
          onClose={() => setProfileModalOpen(false)}
          onSave={handleSaveProfile}
        />
      )}

      {teach.open && (
        <TeachAnnaModal
          pendingText={teach.pendingText}
          onClose={() => setTeach({ open: false, pendingText: "" })}
          onSave={handleTeachSave}
        />
      )}

      {internetWarningOpen && (
        <div className="anna-modal-overlay" onClick={() => setInternetWarningOpen(false)}>
          <div className="anna-glass-card anna-warning-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="anna-modal-title">Stable connection required</h3>
            <p className="anna-modal-sub">
              Annastasis 15.3 is still under development and needs a stable internet
              connection to run.
            </p>
            <div className="anna-modal-actions">
              <button className="anna-btn anna-btn--primary" onClick={() => setInternetWarningOpen(false)}>
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {docPopup && (
        <DocumentPopup
          fileName={docPopup.fileName}
          snippet={docPopup.snippet}
          onClose={() => setDocPopup(null)}
        />
      )}

      {uploadOpen && (
        <FileUploadPopup
          onClose={() => setUploadOpen(false)}
          onStart={handleWorkspaceStart}
        />
      )}

      {workspace && (
        <Workspace
          file={workspace.file}
          model={selectedModel}
          onSelectModel={handleSelectModel}
          profileInitial={profile?.name ? profile.name.charAt(0).toUpperCase() : undefined}
          onOpenProfile={() => setProfileModalOpen(true)}
          onRequestUpload={() => setUploadOpen(true)}
          onExit={handleWorkspaceExit}
        />
      )}
    </div>
  );
}

export default App;