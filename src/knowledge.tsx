// knowledge.tsx
//
// The "Teach Anna" popup shown when nothing else matched. All the
// actual data logic (personal vs. global knowledge, admin review)
// lives in knowledgeApi.ts — this file only re-exports its types for
// convenience, so most callers only need one import.

import { useState } from "react";
export type { KnowledgeEntry } from "./knowledgeApi";
import type { KnowledgeEntry } from "./knowledgeApi";

interface TeachAnnaModalProps {
  pendingText: string;
  onClose: () => void;
  onSave: (entry: KnowledgeEntry, suggestGlobal: boolean) => void;
}

export function TeachAnnaModal({ pendingText, onClose, onSave }: TeachAnnaModalProps) {
  const [keyword, setKeyword] = useState("");
  const [response, setResponse] = useState("");
  const [suggestGlobal, setSuggestGlobal] = useState(false);

  function handleSave() {
    if (!keyword.trim() || !response.trim()) return;
    onSave({ keyword: keyword.trim(), response: response.trim() }, suggestGlobal);
  }

  return (
    <div className="anna-modal-overlay" onClick={onClose}>
      <div className="anna-glass-card anna-teach-card" onClick={(e) => e.stopPropagation()}>
        <h3 className="anna-modal-title">Teach Anna a response</h3>
        <p className="anna-modal-sub">
          She didn't know how to reply to: <span className="anna-quote">&ldquo;{pendingText}&rdquo;</span>
        </p>

        <label className="anna-field-label" htmlFor="teach-keyword">
          Keyword to watch for
        </label>
        <input
          id="teach-keyword"
          className="anna-field-input"
          placeholder="e.g. deadline"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />

        <label className="anna-field-label" htmlFor="teach-response">
          Preferred response
        </label>
        <textarea
          id="teach-response"
          className="anna-field-input anna-field-textarea"
          placeholder="What should Anna say when this comes up?"
          rows={3}
          value={response}
          onChange={(e) => setResponse(e.target.value)}
        />

        <label className="anna-teach-global-row">
          <input
            type="checkbox"
            checked={suggestGlobal}
            onChange={(e) => setSuggestGlobal(e.target.checked)}
          />
          Also suggest this for every Anna user (an admin reviews it first)
        </label>

        <div className="anna-modal-actions">
          <button className="anna-btn anna-btn--ghost" onClick={onClose}>
            Skip
          </button>
          <button
            className="anna-btn anna-btn--primary"
            onClick={handleSave}
            disabled={!keyword.trim() || !response.trim()}
          >
            Save to knowledge
          </button>
        </div>
      </div>
    </div>
  );
}
