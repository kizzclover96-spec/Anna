// components/CompanionOrb.tsx
import { useEffect, useRef, useState } from "react";
import { AnimeOrb } from "./AnimeOrb";
import { getResponse, typingDelay } from "../actions";

interface Point {
  x: number;
  y: number;
}

interface CompanionOrbProps {
  modelVersion: string;
  onNeedsTeaching: (text: string) => void;
}

function pickHighlightIcon(text: string): string {
  if (/\?/.test(text)) return "❓";
  if (/\d/.test(text)) return "🔢";
  if (text.length > 140) return "📖";
  if (/!/.test(text)) return "✨";
  return "💭";
}

export function CompanionOrb({ modelVersion, onNeedsTeaching }: CompanionOrbProps) {
  const [position, setPosition] = useState<Point>(() => ({
    x: window.innerWidth - 90,
    y: window.innerHeight - 220,
  }));
  const [hint, setHint] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);

  const hintTimeout = useRef<number | undefined>(undefined);

  useEffect(() => {
    function handleSelection() {
      const sel = window.getSelection();
      const text = sel?.toString().trim();
      if (!sel || sel.isCollapsed || !text) return;

      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      const nextX = Math.min(rect.right + 18, window.innerWidth - 74);
      const nextY = Math.min(Math.max(rect.top - 6, 96), window.innerHeight - 160);
      setPosition({ x: nextX, y: nextY });
      setHint(pickHighlightIcon(text));

      window.clearTimeout(hintTimeout.current);
      hintTimeout.current = window.setTimeout(() => setHint(""), 2600);
    }

    document.addEventListener("selectionchange", handleSelection);
    return () => {
      document.removeEventListener("selectionchange", handleSelection);
      window.clearTimeout(hintTimeout.current);
    };
  }, []);

  function handleAsk() {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setThinking(true);
    setReply(null);

    window.setTimeout(() => {
      const answer = getResponse(text, modelVersion);
      setThinking(false);
      if (answer) {
        setReply(answer);
      } else {
        setReply("Let's teach me that one — check the popup that just opened.");
        onNeedsTeaching(text);
      }
    }, typingDelay());
  }

  const chatTop = Math.max(Math.min(position.y + 64, window.innerHeight - 200), 96);
  const chatLeft = Math.max(Math.min(position.x - 40, window.innerWidth - 300), 16);

  return (
    <>
      <button
        className="anna-companion"
        style={{ left: position.x, top: position.y }}
        onClick={() => setChatOpen((v) => !v)}
        aria-label="Talk to Anna"
      >
        {hint && <span className="anna-companion-hint">{hint}</span>}
        <AnimeOrb variant="floating" />
      </button>

      {chatOpen && (
        <div className="anna-companion-chat" style={{ left: chatLeft, top: chatTop }}>
          <div className="anna-companion-chat-head">
            <span>Ask Anna</span>
            <button className="anna-icon-btn" onClick={() => setChatOpen(false)} aria-label="Close">
              <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" strokeWidth="1.6" fill="none">
                <line x1="5" y1="5" x2="19" y2="19" />
                <line x1="19" y1="5" x2="5" y2="19" />
              </svg>
            </button>
          </div>

          <div className="anna-companion-input-row">
            <input
              className="anna-companion-input"
              placeholder="Ask something…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAsk()}
            />
            <button
              className="anna-companion-send"
              onClick={handleAsk}
              disabled={!draft.trim()}
              aria-label="Send"
            >
              <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
                strokeLinecap="round"
              >
                <path d="M4 12L20 4L13 20L11 13L4 12Z" />
              </svg>
            </button>
          </div>

          {thinking && (
            <div className="anna-companion-response anna-companion-response--thinking">
              <span className="anna-dot" />
              <span className="anna-dot" />
              <span className="anna-dot" />
            </div>
          )}

          {reply && !thinking && (
            <div
              className={`anna-companion-response ${
                reply.length > 90 ? "anna-companion-response--long" : "anna-companion-response--short"
              }`}
            >
              {reply}
            </div>
          )}
        </div>
      )}
    </>
  );
}