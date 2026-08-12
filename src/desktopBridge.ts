// desktopBridge.ts
// Tries to wake the Electron companion app via its registered anna://
// protocol. There's no browser API to confirm a custom protocol handler
// exists, so — like Slack/Zoom/Discord's "open in app" buttons — this
// uses a timing heuristic: if the tab doesn't lose focus shortly after
// we try, we assume the app isn't installed and fall back gracefully.

const DEEP_LINK = "anna://activate";

// Served straight out of the website's /public folder — see
// public/downloads/README.md for how the installer gets there.
export const DESKTOP_DOWNLOAD_URL = "/downloads/anna-companion-setup.exe";

export function bringAnnaToDesktop(onLikelyNotInstalled: () => void) {
  let didBlur = false;
  const handleBlur = () => {
    didBlur = true;
  };

  window.addEventListener("blur", handleBlur);
  window.location.href = DEEP_LINK;

  window.setTimeout(() => {
    window.removeEventListener("blur", handleBlur);
    if (!didBlur) onLikelyNotInstalled();
  }, 1200);
}