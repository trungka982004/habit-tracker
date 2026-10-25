"use client";

import { useEffect, useState } from "react";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

export default function PWAControls() {
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    const onInstall = (event: Event) => { event.preventDefault(); setInstallPrompt(event as InstallPrompt); };
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    if (!navigator.onLine) window.setTimeout(onOffline, 0);
    window.addEventListener("beforeinstallprompt", onInstall);
    const onMessage = (event: MessageEvent) => {
      const frame = document.querySelector<HTMLIFrameElement>(".habitual-frame");
      frame?.contentWindow?.postMessage(event.data, window.location.origin);
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => { window.removeEventListener("beforeinstallprompt", onInstall); window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); navigator.serviceWorker?.removeEventListener("message", onMessage); };
  }, []);
  async function install() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }
  return <div className="pwa-controls" aria-live="polite">
    {offline && <span className="pwa-offline">Offline · changes stay on this device</span>}
    {installPrompt && <button type="button" className="pwa-install" onClick={install}>Install Habitual</button>}
  </div>;
}
