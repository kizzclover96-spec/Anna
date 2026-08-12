// components/DocumentPopup.tsx
//
// Replaces the old inline "blackboard" bubble. Whenever Anna surfaces
// a snippet from a connected file, it now opens as a proper floating
// popup — a small entrance animation, a glass card, a soft glow behind
// it — instead of a chalkboard graphic wedged into the chat thread.

import { useEffect, useState } from "react";

interface DocumentPopupProps {
  fileName: string;
  snippet: string;
  onClose: () => void;
}

export function DocumentPopup({ fileName, snippet, onClose }: DocumentPopupProps) {
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") handleClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleClose() {
    setClosing(true);
    window.setTimeout(onClose, 180);
  }

  const ext = fileName.split(".").pop()?.toUpperCase() ?? "FILE";

  return (
    <div
      className={`anna-modal-overlay anna-docpopup-overlay ${closing ? "anna-docpopup-overlay--closing" : ""}`}
      onClick={handleClose}
    >
      <div
        className={`anna-docpopup ${closing ? "anna-docpopup--closing" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="anna-docpopup-glow" aria-hidden="true" />

        <div className="anna-docpopup-header">
          <span className="anna-docpopup-badge">{ext}</span>
          <span className="anna-docpopup-filename" title={fileName}>{fileName}</span>
          <button className="anna-icon-btn anna-docpopup-close" onClick={handleClose} aria-label="Close">
            <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" strokeWidth="1.7" fill="none">
              <line x1="5" y1="5" x2="19" y2="19" />
              <line x1="19" y1="5" x2="5" y2="19" />
            </svg>
          </button>
        </div>

        <div className="anna-docpopup-body">
          <p className="anna-docpopup-text">{snippet}</p>
        </div>

        <div className="anna-docpopup-footer">
          <span className="anna-docpopup-hint">Brought up from your connected plug-in</span>
        </div>
      </div>
    </div>
  );
}
