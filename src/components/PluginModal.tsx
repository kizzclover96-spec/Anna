// components/PluginModal.tsx
import { useEffect, useRef, useState } from "react";
import {
  PLUGIN_PORTS,
  getPortDef,
  loadPluginState,
  addConnectedItem,
  removeConnectedItem,
  clearHub,
  readFileContent,
  guessProfileFromCvText,
  type PluginState,
  type CvProfileGuess,
  type HubId,
} from "../plugins";
import { canAccessHub } from "../rules";

interface FileHubUiState {
  file: File | null;
  content: string;
  readable: boolean;
  status: "idle" | "reading" | "ready";
}

const IDLE_FILE_UI: FileHubUiState = { file: null, content: "", readable: true, status: "idle" };

interface PluginModalProps {
  onClose: () => void;
  modelVersion: string;
  onCvProfileDetected?: (guess: CvProfileGuess) => void;
}

function toastForConnect(hub: HubId, label: string): string {
  switch (hub) {
    case "personal":
      return `${label} plugged in successfully. Anna now has knowledge about you she can use in filling out information with your permission.`;
    case "files":
      return `${label} plugged in successfully. Anna can use it as context, with your permission.`;
    case "web":
      return "Web plugged in successfully. Anna can now search, open websites, and help fill things out online, with your permission.";
    case "computer":
      return "Computer plugged in successfully. Anna can now see your screen and act on it, with your permission.";
  }
}

export function PluginModal({ onClose, modelVersion, onCvProfileDetected }: PluginModalProps) {
  const [persisted, setPersisted] = useState<PluginState>(() => loadPluginState());
  const [fileUi, setFileUi] = useState<Record<HubId, FileHubUiState>>({
    personal: { ...IDLE_FILE_UI },
    files: { ...IDLE_FILE_UI },
    web: { ...IDLE_FILE_UI },
    computer: { ...IDLE_FILE_UI },
  });

  const [openTooltip, setOpenTooltip] = useState<HubId | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dragOverHub, setDragOverHub] = useState<HubId | null>(null);
  const [animating, setAnimating] = useState<{ hub: HubId; dx: number; dy: number } | null>(null);
  const [gateHub, setGateHub] = useState<HubId | null>(null);

  const cableRefs = useRef<Record<HubId, HTMLButtonElement | null>>({
    personal: null,
    files: null,
    web: null,
    computer: null,
  });
  const socketRefs = useRef<Record<HubId, HTMLDivElement | null>>({
    personal: null,
    files: null,
    web: null,
    computer: null,
  });
  const toastTimeout = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(toastTimeout.current);
  }, []);

  function showToast(message: string) {
    setToast(message);
    window.clearTimeout(toastTimeout.current);
    toastTimeout.current = window.setTimeout(() => setToast(null), 5000);
  }

  function computeOffset(hub: HubId): { dx: number; dy: number } {
    const cableEl = cableRefs.current[hub];
    const socketEl = socketRefs.current[hub];
    if (!cableEl || !socketEl) return { dx: 0, dy: 0 };
    const cableRect = cableEl.getBoundingClientRect();
    const socketRect = socketEl.getBoundingClientRect();
    return {
      dx: socketRect.left + socketRect.width / 2 - (cableRect.left + cableRect.width / 2),
      dy: socketRect.top + socketRect.height / 2 - (cableRect.top + cableRect.height / 2),
    };
  }

  async function handleFileChosen(hub: HubId, file: File) {
    setFileUi((prev) => ({ ...prev, [hub]: { file, content: "", readable: true, status: "reading" } }));
    const result = await readFileContent(file);
    setFileUi((prev) => ({
      ...prev,
      [hub]: { file, content: result.content, readable: result.readable, status: "ready" },
    }));
  }

  function handlePlugFile(hub: HubId) {
    const state = fileUi[hub];
    if (state.status !== "ready" || !state.file) return;

    const offset = computeOffset(hub);
    setAnimating({ hub, ...offset });

    window.setTimeout(() => {
      const nextState = addConnectedItem(hub, {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        fileName: state.file!.name,
        fileSize: state.file!.size,
        fileType: state.file!.type,
        content: state.content,
        readable: state.readable,
        connectedAt: Date.now(),
      });
      setPersisted(nextState);
      setFileUi((prev) => ({ ...prev, [hub]: { ...IDLE_FILE_UI } }));
      setAnimating(null);
      showToast(toastForConnect(hub, state.file!.name));

      if (hub === "personal" && state.readable && onCvProfileDetected) {
        const guess = guessProfileFromCvText(state.content);
        if (guess.name || guess.email) onCvProfileDetected(guess);
      }
    }, 650);
  }

  function handleConnectCapability(hub: HubId) {
    const def = getPortDef(hub);
    if (!canAccessHub(hub, modelVersion).allowed) {
      setGateHub(hub);
      return;
    }

    const offset = computeOffset(hub);
    setAnimating({ hub, ...offset });

    window.setTimeout(() => {
      const nextState = addConnectedItem(hub, {
        id: "capability",
        fileName: `${def.title} access`,
        fileSize: 0,
        fileType: "capability",
        content: "",
        readable: true,
        connectedAt: Date.now(),
      });
      setPersisted(nextState);
      setAnimating(null);
      showToast(toastForConnect(hub, def.title));
    }, 650);
  }

  function handleRemoveItem(hub: HubId, itemId: string) {
    setPersisted(removeConnectedItem(hub, itemId));
  }

  function handleDisconnectCapability(hub: HubId) {
    setPersisted(clearHub(hub));
  }

  function handleDrop(hub: HubId, event: React.DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragOverHub(null);
    const file = event.dataTransfer.files?.[0];
    if (file) handleFileChosen(hub, file);
  }

  const leftPorts = PLUGIN_PORTS.filter((p) => p.side === "left");
  const rightPorts = PLUGIN_PORTS.filter((p) => p.side === "right");

  function renderPort(def: (typeof PLUGIN_PORTS)[number]) {
    const hub = def.id;
    const items = persisted[hub];
    const isConnected = items.length > 0;
    const isGated = !canAccessHub(hub, modelVersion).allowed;
    const fState = fileUi[hub];
    const isAnimating = animating?.hub === hub;

    return (
      <div
        key={hub}
        className={`anna-plug-port ${isConnected ? "anna-plug-port--connected" : ""} ${isGated ? "anna-plug-port--locked" : ""}`}
      >
        <div className="anna-plug-port-head">
          <span className="anna-plug-port-number">{def.slot}</span>
          <span className="anna-plug-port-icon" aria-hidden="true">{def.icon}</span>
          <div className="anna-plug-port-titles">
            <span className="anna-plug-port-title">{def.title}</span>
            <span className="anna-plug-port-subtitle">{def.question}</span>
          </div>
          {isGated && <span className="anna-plug-lock-badge" title="Requires Annastasia 15.3">🔒</span>}
          <button
            type="button"
            className="anna-plug-help-btn"
            aria-label={`What does ${def.title} do?`}
            onClick={() => setOpenTooltip((cur) => (cur === hub ? null : hub))}
          >
            ?
          </button>
          {openTooltip === hub && (
            <div className="anna-plug-tooltip" role="tooltip">
              {def.helpText}
            </div>
          )}
        </div>

        <p className="anna-plug-capabilities-label">
          {def.capabilities.join(" · ")}
        </p>

        {def.acceptsFiles ? (
          <>
            {items.length > 0 && (
              <div className="anna-plug-item-list">
                {items.map((item) => (
                  <div className="anna-plug-item-chip" key={item.id}>
                    <span className="anna-plug-check" aria-hidden="true">✓</span>
                    <span className="anna-plug-filename">{item.fileName}</span>
                    <button
                      type="button"
                      className="anna-plug-item-remove"
                      aria-label={`Remove ${item.fileName}`}
                      onClick={() => handleRemoveItem(hub, item.id)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            <label
              className={`anna-plug-dropzone ${dragOverHub === hub ? "anna-plug-dropzone--over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverHub(hub);
              }}
              onDragLeave={() => setDragOverHub(null)}
              onDrop={(e) => handleDrop(hub, e)}
            >
              <input
                type="file"
                className="anna-plug-file-input"
                accept={def.accept}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileChosen(hub, file);
                  e.target.value = "";
                }}
              />
              {fState.status === "reading" ? (
                <span className="anna-plug-status">Reading {fState.file?.name}…</span>
              ) : fState.status === "ready" ? (
                <span className="anna-plug-filename">{fState.file?.name}</span>
              ) : (
                <span className="anna-plug-status">
                  {items.length > 0 ? "Drop another file, or click to add" : "Drop a file here, or click to browse"}
                </span>
              )}
            </label>

            {fState.status === "ready" && (
              <div className="anna-plug-footer">
                <button
                  ref={(el) => {
                    cableRefs.current[hub] = el;
                  }}
                  type="button"
                  className={`anna-plug-usb-end anna-plug-usb-end--ready ${isAnimating ? "anna-plug-usb-end--animating" : ""}`}
                  onClick={() => handlePlugFile(hub)}
                  style={
                    isAnimating
                      ? ({ ["--plug-dx" as string]: `${animating.dx}px`, ["--plug-dy" as string]: `${animating.dy}px` } as React.CSSProperties)
                      : undefined
                  }
                  aria-label={`Plug in ${def.title}`}
                >
                  <span className="anna-plug-usb-icon" aria-hidden="true" />
                  Plug in
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <ul className="anna-plug-capability-list">
              {def.capabilities.map((cap) => (
                <li key={cap} className={isConnected ? "anna-plug-capability-item--on" : ""}>
                  {isConnected ? "✓ " : "· "}
                  {cap}
                </li>
              ))}
            </ul>

            <div className="anna-plug-footer">
              {isConnected ? (
                <button type="button" className="anna-plug-eject" onClick={() => handleDisconnectCapability(hub)}>
                  Disconnect
                </button>
              ) : (
                <button
                  ref={(el) => {
                    cableRefs.current[hub] = el;
                  }}
                  type="button"
                  className={`anna-plug-usb-end ${isGated ? "" : "anna-plug-usb-end--ready"} ${isAnimating ? "anna-plug-usb-end--animating" : ""}`}
                  onClick={() => handleConnectCapability(hub)}
                  style={
                    isAnimating
                      ? ({ ["--plug-dx" as string]: `${animating.dx}px`, ["--plug-dy" as string]: `${animating.dy}px` } as React.CSSProperties)
                      : undefined
                  }
                  aria-label={isGated ? `${def.title} requires Annastasia 15.3` : `Connect ${def.title}`}
                >
                  <span className="anna-plug-usb-icon" aria-hidden="true" />
                  {isGated ? "Requires 15.3" : "Connect"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  const gateDef = gateHub ? getPortDef(gateHub) : null;
  const gateReason = gateHub ? canAccessHub(gateHub, modelVersion).reason : undefined;

  return (
    <div className="anna-modal-overlay" onClick={onClose}>
      <div className="anna-glass-card anna-plug-card" onClick={(e) => e.stopPropagation()}>
        <div className="anna-plug-card-header">
          <div>
            <h3 className="anna-modal-title">Plug-in station</h3>
            <p className="anna-modal-sub">
              Connect a hub and Anna can use it, with your permission.
            </p>
          </div>
          <button className="anna-icon-btn" onClick={onClose} aria-label="Close plug-in station">
            <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" strokeWidth="1.6" fill="none">
              <line x1="5" y1="5" x2="19" y2="19" />
              <line x1="19" y1="5" x2="5" y2="19" />
            </svg>
          </button>
        </div>

        {toast && <div className="anna-plug-toast">{toast}</div>}

        <div className="anna-plug-stage">
          <div className="anna-plug-column anna-plug-column--left">
            {leftPorts.map(renderPort)}
          </div>

          <div className="anna-plug-socket" aria-hidden="true">
            {PLUGIN_PORTS.map((def) => (
              <div className="anna-plug-socket-row" key={def.id}>
                <span
                  className={`anna-plug-led ${persisted[def.id].length > 0 ? "anna-plug-led--on" : ""}`}
                />
                <div
                  ref={(el) => {
                    socketRefs.current[def.id] = el;
                  }}
                  className="anna-plug-socket-slot"
                >
                  {def.icon}
                </div>
              </div>
            ))}
          </div>

          <div className="anna-plug-column anna-plug-column--right">
            {rightPorts.map(renderPort)}
          </div>
        </div>
      </div>

      {gateDef && (
        <div
          className="anna-modal-overlay anna-plug-gate-overlay"
          onClick={(e) => {
            e.stopPropagation();
            setGateHub(null);
          }}
        >
          <div className="anna-glass-card anna-warning-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="anna-modal-title">Annastasia 15.3 required</h3>
            <p className="anna-modal-sub">
              {gateReason}
            </p>
            <div className="anna-modal-actions">
              <button className="anna-btn anna-btn--primary" onClick={() => setGateHub(null)}>
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}