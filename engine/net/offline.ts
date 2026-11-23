// "Oflayn uchun yuklab olish": everything the app needs without a connection goes into the service worker's caches — the pages,
// the code of every game, the camera engine and its models, the sounds. Afterwards the installed app (or the site) opens and plays
// with the phone offline. Loaded only when the button is pressed (it imports the game list), never by a page on its own.

import { GAME_LOADERS } from "../game/registry";
import { GAMES } from "@/lib/games";
import { assetCacheReady, assetPlan, warmAssets } from "./assetCache";

export interface OfflineProgress {
  /** 0..1 */
  k: number;
  label: string;
}

const SOUNDS = ["E2", "A2", "D3", "G3", "B3", "E4", "A4", "D5"].map((n) => `/sounds/nurli-tor/gitara/${n}.mp3`).concat(["C3", "E3", "G3", "B3", "D4", "F4", "A4", "C5"].map((n) => `/sounds/nurli-tor/arfa/${n}.mp3`));

/** asks the service worker to keep the pages (and the scripts they name); resolves when it is done */
function precachePages(sw: ServiceWorker, urls: string[], onDone: (done: number) => void): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const t = setTimeout(resolve, 120000);
    ch.port1.onmessage = (e: MessageEvent) => {
      if (e.data?.type === "progress") onDone(e.data.done as number);
      if (e.data?.type === "done") {
        clearTimeout(t);
        resolve();
      }
    };
    sw.postMessage({ type: "precache", urls }, [ch.port2]);
  });
}

/** everything for offline play; false = not possible here (no service worker: an old browser / private mode) */
export async function downloadForOffline(onProgress: (p: OfflineProgress) => void): Promise<boolean> {
  if (!(await assetCacheReady(5000))) return false;
  const sw = navigator.serviceWorker.controller;
  if (!sw) return false;
  const games = GAMES.filter((g) => !g.hidden && g.slug in GAME_LOADERS);
  const pages = ["/", "/oyinlar", "/fitnes", "/bogcha", "/profil", "/sozlamalar", ...games.map((g) => `/play/${g.slug}`)];
  // 1. the pages (and their scripts): 25%
  await precachePages(sw, pages, (done) => onProgress({ k: (done / pages.length) * 0.25, label: "Sahifalar" }));
  // 2. the code of every game (loading the module pulls its scripts through the service worker): 15%
  let i = 0;
  for (const g of games) {
    try {
      await GAME_LOADERS[g.slug]();
    } catch {
      /* one game less offline */
    }
    i++;
    onProgress({ k: 0.25 + (i / games.length) * 0.15, label: "O‘yinlar" });
  }
  // 3. the camera engine and the models (the big part): 55%
  const plan = [...new Set([...(await assetPlan("mediapipe")), ...(await assetPlan("hands")), ...(await assetPlan("movenet"))])];
  for (let j = 0; j < plan.length; j++) {
    await warmAssets([plan[j]]);
    onProgress({ k: 0.4 + ((j + 1) / plan.length) * 0.55, label: "Kamera modellari" });
  }
  // the 3D layer of the play screen (only the 3D games load it)
  try {
    await import("../ui/SceneLayer3D");
  } catch {
    /* the 3D games then need a connection */
  }
  // 4. the sounds: 5%
  await warmAssets(SOUNDS);
  onProgress({ k: 1, label: "Tayyor" });
  try {
    localStorage.setItem("harakat.offline", String(Date.now()));
  } catch {
    /* storage blocked */
  }
  return true;
}

/** when the app was downloaded for offline play (0 = never) */
export function offlineSavedAt(): number {
  try {
    return Number(localStorage.getItem("harakat.offline")) || 0;
  } catch {
    return 0;
  }
}
