// components/SideDrawer.tsx
import { useState, type ReactElement } from "react";
import { bringAnnaToDesktop, DESKTOP_DOWNLOAD_URL } from "../desktopBridge";
import { PluginModal } from "./PluginModal";
import { DeviceSettings } from "./DeviceSettings";
import { KnowledgeReview } from "./KnowledgeReview";
import type { CvProfileGuess } from "../plugins";

interface Tab {
  id: string;
  label: string;
  icon: ReactElement;
  description: string;
}

const iconStroke = { stroke: "currentColor", strokeWidth: 1.6, fill: "none" as const };

const tabs: Tab[] = [
  {
    id: "apps",
    label: "Connect apps",
    description: "Link tools like calendar, email, or notes so Anna can pull context in when it's useful.",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" {...iconStroke}>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    ),
  },
  {
    id: "device",
    label: "Connect device",
    description: "Pair a phone, watch, or speaker so you can talk to Anna from anywhere.",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" {...iconStroke}>
        <rect x="7" y="2" width="10" height="20" rx="2" />
        <line x1="11" y1="18" x2="13" y2="18" />
      </svg>
    ),
  },
  {
    id: "plugin",
    label: "Plug-in",
    description: "Connect Anna to Personal, Files, Web, and Computer — four hubs that extend what she can help you do.",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" {...iconStroke}>
        <path d="M9 3v4M15 3v4M6 7h12l-1 5a5 5 0 0 1-10 0L6 7Z" strokeLinejoin="round" />
        <path d="M12 16v5" />
      </svg>
    ),
  },
  {
    id: "settings",
    label: "Settings",
    description: "Adjust how Anna looks, sounds, and behaves.",
    icon: (
      <svg viewBox="0 0 24 24" width="18" height="18" {...iconStroke}>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
      </svg>
    ),
  },
];

interface SideDrawerProps {
  open: boolean;
  onClose: () => void;
  modelVersion: string;
  onCvProfileDetected?: (guess: CvProfileGuess) => void;
  onDeviceConnected?: (deviceCount: number) => void;
}

export function SideDrawer({ open, onClose, modelVersion, onCvProfileDetected, onDeviceConnected }: SideDrawerProps) {
  const [activeTab, setActiveTab] = useState(tabs[0].id);
  const [desktopStatus, setDesktopStatus] = useState<"idle" | "checking" | "not-installed">("idle");
  const [pluginModalOpen, setPluginModalOpen] = useState(false);
  const active = tabs.find((t) => t.id === activeTab)!;

  function handleBringToDesktop() {
    setDesktopStatus("checking");
    bringAnnaToDesktop(() => setDesktopStatus("not-installed"));
  }

  return (
    <>
      <div
        className={`anna-drawer-overlay ${open ? "anna-drawer-overlay--open" : ""}`}
        onClick={onClose}
      />
      <aside className={`anna-drawer ${open ? "anna-drawer--open" : ""}`}>
        <div className="anna-drawer-header">
          <span>Menu</span>
          <button className="anna-icon-btn" onClick={onClose} aria-label="Close menu">
            <svg viewBox="0 0 24 24" width="16" height="16" {...iconStroke}>
              <line x1="5" y1="5" x2="19" y2="19" />
              <line x1="19" y1="5" x2="5" y2="19" />
            </svg>
          </button>
        </div>

        <nav className="anna-drawer-nav">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              className={`anna-drawer-tab ${tab.id === activeTab ? "anna-drawer-tab--active" : ""}`}
              onClick={() => {
                setActiveTab(tab.id);
                setDesktopStatus("idle");
                if (tab.id === "plugin") setPluginModalOpen(true);
              }}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>

        <div className="anna-drawer-panel">
          <p>{active.description}</p>

          {active.id === "plugin" && (
            <div className="anna-desktop-bridge">
              <button className="anna-btn anna-btn--primary" onClick={() => setPluginModalOpen(true)}>
                Open plug-in station
              </button>
            </div>
          )}

          {active.id === "device" && (
            <div className="anna-desktop-bridge">
              <button className="anna-btn anna-btn--primary" onClick={handleBringToDesktop}>
                Bring Anna to desktop
              </button>

              {desktopStatus === "checking" && (
                <p className="anna-desktop-bridge-note">Checking for the desktop app…</p>
              )}

              {desktopStatus === "not-installed" && (
                <p className="anna-desktop-bridge-note">
                  Couldn't find the desktop app on this computer.{" "}
                  <a href={DESKTOP_DOWNLOAD_URL} download>
                    Download it
                  </a>{" "}
                  to let Anna stay with you outside the browser.
                </p>
              )}

              <DeviceSettings onConnected={(count) => onDeviceConnected?.(count)} />
            </div>
          )}

          {active.id === "settings" && (
            <div className="anna-desktop-bridge">
              <KnowledgeReview />
            </div>
          )}
        </div>
      </aside>

      {pluginModalOpen && (
        <PluginModal
          onClose={() => setPluginModalOpen(false)}
          modelVersion={modelVersion}
          onCvProfileDetected={onCvProfileDetected}
        />
      )}
    </>
  );
}