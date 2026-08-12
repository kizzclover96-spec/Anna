// components/FileUploadPopup.tsx
//
// The "do you have it as a file?" flow lands here: a majestic drag &
// drop popup. Once a file is dropped/chosen, there's one door forward
// — into the workspace — rather than a menu of separate modes.
// What Anna actually does once there (open a real fillable PDF vs. a
// plain document) is figured out automatically after the file's read.

import { useState } from "react";
import { readFileContent } from "../plugins";

export interface ReadyFile {
  name: string;
  content: string;
  readable: boolean;
  /** The original File — kept around so the form pipeline (pdf-lib)
   *  can read the real PDF bytes, not just the extracted text. */
  raw: File;
}

interface FileUploadPopupProps {
  onClose: () => void;
  onStart: (file: ReadyFile) => void;
}

export function FileUploadPopup({ onClose, onStart }: FileUploadPopupProps) {
  const [dragOver, setDragOver] = useState(false);
  const [status, setStatus] = useState<"idle" | "reading" | "ready">("idle");
  const [file, setFile] = useState<ReadyFile | null>(null);

  async function handleFile(raw: File) {
    setStatus("reading");
    const result = await readFileContent(raw);
    setFile({ name: raw.name, content: result.content, readable: result.readable, raw });
    setStatus("ready");
  }

  function handleDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragOver(false);
    const raw = e.dataTransfer.files?.[0];
    if (raw) handleFile(raw);
  }

  return (
    <div className="anna-modal-overlay" onClick={onClose}>
      <div className="anna-glass-card anna-upload-card" onClick={(e) => e.stopPropagation()}>
        <div className="anna-upload-header">
          <div>
            <h3 className="anna-modal-title">Bring in your file</h3>
            <p className="anna-modal-sub">Drop it in, or click to browse — I'll take it from there.</p>
          </div>
          <button className="anna-icon-btn" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" strokeWidth="1.7" fill="none">
              <line x1="5" y1="5" x2="19" y2="19" />
              <line x1="19" y1="5" x2="5" y2="19" />
            </svg>
          </button>
        </div>

        <label
          className={`anna-upload-dropzone ${dragOver ? "anna-upload-dropzone--over" : ""} ${status === "ready" ? "anna-upload-dropzone--ready" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
        >
          <input
            type="file"
            className="anna-plug-file-input"
            onChange={(e) => {
              const raw = e.target.files?.[0];
              if (raw) handleFile(raw);
              e.target.value = "";
            }}
          />
          {status === "idle" && (
            <>
              <span className="anna-upload-icon" aria-hidden="true">⇪</span>
              <span className="anna-upload-status">Drag &amp; drop a file here</span>
              <span className="anna-upload-substatus">or click to choose one</span>
            </>
          )}
          {status === "reading" && (
            <span className="anna-upload-status anna-upload-status--pulse">Reading your file…</span>
          )}
          {status === "ready" && file && (
            <>
              <span className="anna-upload-icon anna-upload-icon--done" aria-hidden="true">✓</span>
              <span className="anna-upload-filename">{file.name}</span>
              <span className="anna-upload-substatus">Looks good</span>
            </>
          )}
        </label>

        {status === "ready" && file && (
          <div className="anna-modal-actions">
            <button className="anna-btn anna-btn--primary" onClick={() => onStart(file)}>
              Open in workspace
            </button>
          </div>
        )}
      </div>
    </div>
  );
}