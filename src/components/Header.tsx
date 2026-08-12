// components/Header.tsx
import { useState } from "react";
import { MODELS, type ModelOption } from "../models";
import { AnimeOrb } from "./AnimeOrb";

const iconStroke = { stroke: "currentColor", strokeWidth: 1.6, fill: "none" as const };

interface HeaderProps {
  onOpenDrawer: () => void;
  selectedModel: ModelOption;
  onSelectModel: (model: ModelOption) => void;
  onOpenProfile: () => void;
  onClearChat: () => void;
  profileInitial?: string;
  showCompanionToggle: boolean;
  companionActive: boolean;
  onToggleCompanion: () => void;
}

export function Header({
  onOpenDrawer,
  selectedModel,
  onSelectModel,
  onOpenProfile,
  onClearChat,
  profileInitial,
  showCompanionToggle,
  companionActive,
  onToggleCompanion,
}: HeaderProps) {
  const [modelOpen, setModelOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <header className="anna-topbar">
      <button className="anna-pill anna-pill--icon" onClick={onOpenDrawer} aria-label="Open menu">
        <svg viewBox="0 0 24 24" width="18" height="18" {...iconStroke}>
          <line x1="4" y1="7" x2="20" y2="7" strokeLinecap="round" />
          <line x1="4" y1="12" x2="20" y2="12" strokeLinecap="round" />
          <line x1="4" y1="17" x2="20" y2="17" strokeLinecap="round" />
        </svg>
      </button>

      <div className="anna-model-wrap">
        <button
          className="anna-pill anna-pill--model"
          onClick={() => setModelOpen((v) => !v)}
        >
          <span className="anna-pill-name">Anna</span>
          <span className="anna-pill-version">{selectedModel.version}</span>
          {selectedModel.tag && <span className="anna-capsule">{selectedModel.tag}</span>}
          <svg
            className={`anna-chevron ${modelOpen ? "anna-chevron--up" : ""}`}
            viewBox="0 0 24 24"
            width="14"
            height="14"
            {...iconStroke}
          >
            <polyline points="6 9 12 15 18 9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        {modelOpen && (
          <div className="anna-dropdown anna-dropdown--model">
            <span className="anna-dropdown-label">Select model</span>
            {MODELS.map((model) => (
              <button
                key={model.id}
                className={`anna-model-row ${model.status === "unavailable" ? "anna-model-row--disabled" : ""} ${model.id === selectedModel.id ? "anna-model-row--active" : ""}`}
                disabled={model.status === "unavailable"}
                onClick={() => {
                  onSelectModel(model);
                  setModelOpen(false);
                }}
              >
                <span>
                  Annastasis {model.version} {model.tag ?? ""}
                </span>
                {model.statusLabel && (
                  <span className="anna-model-status">({model.statusLabel})</span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="anna-pill anna-pill--right">
        {showCompanionToggle && (
          <>
            <button
              className={`anna-pill-icon-btn anna-companion-toggle ${
                companionActive ? "anna-companion-toggle--active" : ""
              }`}
              onClick={onToggleCompanion}
              aria-label="Toggle companion orb"
            >
              <AnimeOrb variant="pill" />
            </button>
            <span className="anna-pill-divider" />
          </>
        )}

        <button className="anna-pill-icon-btn" onClick={onOpenProfile} aria-label="Profile">
          {profileInitial ? (
            <span className="anna-avatar-initial">{profileInitial}</span>
          ) : (
            <svg viewBox="0 0 24 24" width="17" height="17" {...iconStroke}>
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20c1.5-4 5-6 8-6s6.5 2 8 6" strokeLinecap="round" />
            </svg>
          )}
        </button>

        <span className="anna-pill-divider" />

        <div className="anna-more-wrap">
          <button
            className="anna-pill-icon-btn"
            onClick={() => setMoreOpen((v) => !v)}
            aria-label="More options"
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor">
              <circle cx="5" cy="12" r="1.6" />
              <circle cx="12" cy="12" r="1.6" />
              <circle cx="19" cy="12" r="1.6" />
            </svg>
          </button>

          {moreOpen && (
            <div className="anna-dropdown anna-dropdown--more">
              <button
                className="anna-model-row"
                onClick={() => {
                  onClearChat();
                  setMoreOpen(false);
                }}
              >
                Clear conversation
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}