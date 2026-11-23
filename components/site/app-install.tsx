"use client";

import { useEffect, useState } from "react";

// The app (PWA): "Ilovani o‘rnatish" puts the site on the home screen as an app (Android / desktop Chrome: the browser's own
// prompt; iPhone: how to do it in Safari), "Oflayn uchun yuklab olish" keeps everything on the device for playing without internet.

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    listeners.forEach((f) => f());
  });
}

const btn = "glass inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-bold transition-transform hover:-translate-y-0.5 active:scale-95 disabled:opacity-60";

export function AppInstall() {
  const [canPrompt, setCanPrompt] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [iosHelp, setIosHelp] = useState(false);
  const [progress, setProgress] = useState<{ k: number; label: string } | null>(null);
  const [savedAt, setSavedAt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const update = (): void => setCanPrompt(!!deferred);
    listeners.add(update);
    let saved = 0;
    try {
      saved = Number(localStorage.getItem("harakat.offline")) || 0;
    } catch {
      /* storage blocked */
    }
    // the browser-only facts, read once after the first render (the server render knows none of them)
    const env = {
      prompt: !!deferred,
      installed: matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
      ios: /iPhone|iPad|iPod/i.test(navigator.userAgent),
      saved,
    };
    queueMicrotask(() => {
      setCanPrompt(env.prompt);
      setInstalled(env.installed);
      setIos(env.ios);
      setSavedAt(env.saved);
    });
    return () => {
      listeners.delete(update);
    };
  }, []);

  const install = async (): Promise<void> => {
    if (!deferred) return;
    await deferred.prompt();
    const r = await deferred.userChoice;
    if (r.outcome === "accepted") setInstalled(true);
    deferred = null;
    setCanPrompt(false);
  };

  const download = async (): Promise<void> => {
    setFailed(false);
    setProgress({ k: 0, label: "Boshlanmoqda" });
    const { downloadForOffline, offlineSavedAt } = await import("@/engine/net/offline");
    const ok = await downloadForOffline((p) => setProgress(p));
    setProgress(null);
    if (ok) setSavedAt(offlineSavedAt());
    else setFailed(true);
  };

  return (
    <div className="flex w-full flex-wrap items-center justify-center gap-2" data-testid="app-install">
      {!installed && canPrompt && (
        <button type="button" className={btn} onClick={() => void install()} data-testid="app-install-btn">
          📲 Ilovani o‘rnatish
        </button>
      )}
      {!installed && !canPrompt && ios && (
        <button type="button" className={btn} onClick={() => setIosHelp((v) => !v)}>
          📲 iPhone’ga o‘rnatish
        </button>
      )}
      {progress ? (
        <span className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold" data-testid="offline-progress">
          <span className="relative h-2 w-28 overflow-hidden rounded-full bg-white/15">
            <span className="absolute inset-y-0 left-0 rounded-full bg-brand" style={{ width: `${Math.round(progress.k * 100)}%` }} />
          </span>
          {progress.label} · {Math.round(progress.k * 100)}%
        </span>
      ) : (
        <button type="button" className={btn} onClick={() => void download()} data-testid="offline-btn" title="Taxminan 45 MB — Wi‑Fi’da yuklang">
          {savedAt ? "✅ Oflayn tayyor · yangilash" : "⬇️ Oflayn uchun yuklab olish (~45 MB)"}
        </button>
      )}
      {failed && <span className="text-xs">Bu brauzerda oflayn rejim ishlamaydi — Chrome yoki Safari’da oching.</span>}
      {iosHelp && <span className="w-full text-center text-xs">Safari’da pastdagi «Ulashish» ⬆️ tugmasini bosing → «Bosh ekranga qo‘shish».</span>}
    </div>
  );
}
