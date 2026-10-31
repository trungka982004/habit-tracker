"use client";

import { useEffect, useState } from "react";

export default function PWAControls() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    if (!navigator.onLine) window.setTimeout(onOffline, 0);
    const onMessage = (event: MessageEvent) => {
      const frame = document.querySelector<HTMLIFrameElement>(".habitual-frame");
      frame?.contentWindow?.postMessage(event.data, window.location.origin);
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, []);
  return (
    <div className="pwa-controls" aria-live="polite">
      {offline && <span className="pwa-offline">Offline · changes stay on this device</span>}
    </div>
  );
}
