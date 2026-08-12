// components/DeviceSettings.tsx
//
// The "Connected Devices" panel — lives inside SideDrawer's existing
// "device" tab. Handles:
//   - signing into the Anna account that pairing is scoped to
//   - showing this device's ID and letting the user set its PIN
//   - connecting to another device by ID + PIN, or by QR
//   - listing what's currently connected
//
// A successful connection calls onConnected(deviceCount) so the app
// shell can run the full-screen ConnectionAnimation — this component
// only owns the settings UI, not the celebration.

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { isAccountConfigured, onAuthChange, sendSignInLink, signOut } from "../annaAccount";
import {
  buildDeviceCredentialsForExtension,
  connectToDevice,
  connectWithPairingToken,
  createPairingToken,
  ensureDeviceRegistered,
  getLocalDeviceId,
  listConnectedDevices,
  setDevicePin,
  type AnnaDevice,
  type PairingPayload,
} from "../devices";
import { syncToExtension } from "../extensionBridge";
import { loadProfile } from "../profile";
import type { User } from "@supabase/supabase-js";

interface DeviceSettingsProps {
  onConnected: (deviceCount: number) => void;
}

function guessDeviceName(): string {
  const ua = navigator.userAgent;
  const platform =
    /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Win/.test(ua) ? "Windows" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${platform}`;
}

export function DeviceSettings({ onConnected }: DeviceSettingsProps) {
  if (!isAccountConfigured()) {
    return (
      <div className="anna-device-settings">
        <p className="anna-device-note">
          Device pairing isn't set up yet — it needs a Supabase project connected (see{" "}
          <code>supabase/schema.sql</code> and <code>.env</code>).
        </p>
      </div>
    );
  }

  return <DeviceSettingsInner onConnected={onConnected} />;
}

function DeviceSettingsInner({ onConnected }: DeviceSettingsProps) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [sendingLink, setSendingLink] = useState(false);
  const [linkSent, setLinkSent] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [pinDraft, setPinDraft] = useState("");
  const [pinStatus, setPinStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const [connectId, setConnectId] = useState("");
  const [connectPin, setConnectPin] = useState("");
  const [connectStatus, setConnectStatus] = useState<"idle" | "connecting" | "error">("idle");
  const [connectError, setConnectError] = useState<string | null>(null);

  const [devices, setDevices] = useState<AnnaDevice[]>([]);

  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanFrameRef = useRef<number>(0);

  const myDeviceId = getLocalDeviceId();

  useEffect(() => onAuthChange((session) => setUser(session?.user ?? null)), []);

  useEffect(() => {
    if (!user) return;

    ensureDeviceRegistered(user.id, guessDeviceName())
      .then(refreshDevices)
      .then(syncCredentialsToExtension);
  }, [user]);

  // Access tokens expire — this keeps the extension's copy fresh
  // every time Supabase silently refreshes the session, not just at
  // sign-in. Without it, the extension's landing-point job would
  // start failing an hour after the last time this tab was open.
  useEffect(() => {
    const unsubscribe = onAuthChange(() => syncCredentialsToExtension());
    return unsubscribe;
  }, []);

  async function syncCredentialsToExtension() {
    const credentials = await buildDeviceCredentialsForExtension();
    if (credentials) {
      void syncToExtension({ profile: loadProfile(), files: [], device: credentials });
    }
  }

  async function handleSignOut() {
    void syncToExtension({ profile: null, files: [], device: null });
    await signOut();
  }

  useEffect(() => stopScanning, []);

  async function refreshDevices() {
    const list = await listConnectedDevices();
    setDevices(list);
  }

  async function handleSendLink() {
    if (!email.trim()) return;
    setSendingLink(true);
    setAuthError(null);

    const result = await sendSignInLink(email.trim());
    setSendingLink(false);

    if (result.ok) {
      setLinkSent(true);
    } else {
      setAuthError(result.error || "Couldn't send the link.");
    }
  }

  async function handleSavePin() {
    if (pinDraft.trim().length < 4) return;
    setPinStatus("saving");

    const ok = await setDevicePin(pinDraft.trim());
    setPinStatus(ok ? "saved" : "error");
    if (ok) setPinDraft("");
  }

  async function handleConnect() {
    if (!connectId.trim() || !connectPin.trim()) return;

    setConnectStatus("connecting");
    setConnectError(null);

    const result = await connectToDevice(connectId, connectPin);
    await finishConnect(result);
  }

  async function finishConnect(result: { ok: boolean; error?: string }) {
    if (!result.ok) {
      setConnectStatus("error");
      setConnectError(result.error || "Couldn't connect.");
      return;
    }

    setConnectStatus("idle");
    setConnectId("");
    setConnectPin("");
    await refreshDevices();

    const list = await listConnectedDevices();
    onConnected(list.length);
  }

  async function handleShowQr() {
    setQrLoading(true);
    const payload = await createPairingToken();
    setQrLoading(false);

    if (!payload) {
      setQrDataUrl(null);
      return;
    }

    const dataUrl = await QRCode.toDataURL(JSON.stringify(payload), { width: 220, margin: 1 });
    setQrDataUrl(dataUrl);
  }

  function stopScanning() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    window.cancelAnimationFrame(scanFrameRef.current);
    setScanning(false);
  }

  async function handleStartScan() {
    setScanError(null);

    const BarcodeDetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;

    if (!BarcodeDetectorCtor) {
      setScanError("Scanning isn't supported in this browser — enter the device ID and PIN manually instead.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setScanning(true);

      const detector = new BarcodeDetectorCtor({ formats: ["qr_code"] });

      const loop = async () => {
        if (!videoRef.current || !streamRef.current) return;

        try {
          const results = await detector.detect(videoRef.current);
          const raw = results[0]?.rawValue;

          if (raw) {
            const payload = JSON.parse(raw) as PairingPayload;
            if (payload?.deviceId && payload?.token) {
              stopScanning();
              setConnectStatus("connecting");
              const result = await connectWithPairingToken(payload);
              await finishConnect(result);
              return;
            }
          }
        } catch {
          // Not a readable QR frame yet — keep scanning.
        }

        scanFrameRef.current = window.requestAnimationFrame(loop);
      };

      scanFrameRef.current = window.requestAnimationFrame(loop);
    } catch {
      setScanError("Couldn't access the camera — check your browser's camera permission for this site.");
    }
  }

  // ── Signed out ────────────────────────────────────────────────

  if (user === undefined) {
    return <p className="anna-device-note">Checking your Anna account…</p>;
  }

  if (user === null) {
    return (
      <div className="anna-device-settings">
        <p className="anna-device-note">
          Sign in to pair devices — this is what lets Anna know two devices belong to the same account.
        </p>

        {linkSent ? (
          <p className="anna-device-note anna-device-note--success">
            Check {email} for a sign-in link.
          </p>
        ) : (
          <>
            <input
              className="anna-device-input"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button className="anna-btn anna-btn--primary" onClick={handleSendLink} disabled={sendingLink}>
              {sendingLink ? "Sending…" : "Send sign-in link"}
            </button>
            {authError && <p className="anna-device-note anna-device-note--error">{authError}</p>}
          </>
        )}
      </div>
    );
  }

  // ── Signed in ─────────────────────────────────────────────────

  return (
    <div className="anna-device-settings">
      <div className="anna-device-card">
        <span className="anna-device-card-label">This device</span>
        <span className="anna-device-id">{myDeviceId}</span>

        <div className="anna-device-pin-row">
          <input
            className="anna-device-input"
            placeholder="Set a 4-character PIN"
            maxLength={4}
            value={pinDraft}
            onChange={(e) => setPinDraft(e.target.value.toUpperCase())}
          />
          <button className="anna-btn" onClick={handleSavePin} disabled={pinDraft.trim().length < 4}>
            Set PIN
          </button>
        </div>
        {pinStatus === "saved" && <p className="anna-device-note anna-device-note--success">PIN saved.</p>}
        {pinStatus === "error" && <p className="anna-device-note anna-device-note--error">Couldn't save that — try again.</p>}
      </div>

      <div className="anna-device-card">
        <span className="anna-device-card-label">Connect a device</span>

        <input
          className="anna-device-input"
          placeholder="Device ID"
          maxLength={6}
          value={connectId}
          onChange={(e) => setConnectId(e.target.value.toUpperCase())}
        />
        <input
          className="anna-device-input"
          placeholder="Device PIN"
          maxLength={4}
          value={connectPin}
          onChange={(e) => setConnectPin(e.target.value.toUpperCase())}
        />
        <button
          className="anna-btn anna-btn--primary"
          onClick={handleConnect}
          disabled={connectStatus === "connecting" || !connectId.trim() || !connectPin.trim()}
        >
          {connectStatus === "connecting" ? "Connecting…" : "Connect device"}
        </button>
        {connectStatus === "error" && <p className="anna-device-note anna-device-note--error">{connectError}</p>}

        <div className="anna-device-divider">or</div>

        {!qrDataUrl && (
          <button className="anna-btn" onClick={handleShowQr} disabled={qrLoading}>
            {qrLoading ? "Generating…" : "Show my QR code"}
          </button>
        )}
        {qrDataUrl && (
          <div className="anna-device-qr">
            <img src={qrDataUrl} alt="Scan this on your other device to pair" width={160} height={160} />
            <p className="anna-device-note">Scan this from your other device. Expires in 5 minutes.</p>
          </div>
        )}

        {!scanning && (
          <button className="anna-btn" onClick={handleStartScan}>
            Scan a QR code
          </button>
        )}
        {scanning && (
          <div className="anna-device-scanner">
            <video ref={videoRef} muted playsInline className="anna-device-scanner-video" />
            <button className="anna-btn" onClick={stopScanning}>
              Stop scanning
            </button>
          </div>
        )}
        {scanError && <p className="anna-device-note anna-device-note--error">{scanError}</p>}
      </div>

      <div className="anna-device-card">
        <span className="anna-device-card-label">Connected devices</span>

        {devices.length === 0 && <p className="anna-device-note">No devices connected yet.</p>}

        {devices.map((device) => (
          <div key={device.id} className="anna-device-row">
            <span className={`anna-device-status-dot ${device.isOnline ? "anna-device-status-dot--online" : ""}`} />
            <span>{device.deviceName}</span>
            <span className="anna-device-id-small">{device.deviceId}</span>
          </div>
        ))}
      </div>

      <button className="anna-btn" onClick={handleSignOut}>
        Sign out
      </button>
    </div>
  );
}
