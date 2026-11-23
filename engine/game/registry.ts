import type { GameModule } from "../types";
import { LAB_LOADERS } from "./lab";

/**
 * Game modules, one lazy chunk each. The home page never imports this file, so no game code is loaded
 * until /play/<slug> opens. To add a game: create games/<slug>/index.ts (default export = GameModule)
 * and add ONE line here. The key must be the slug from lib/games.ts.
 */
export const GAME_LOADERS: Record<string, () => Promise<{ default: GameModule }>> = {
  "meva-ninja": () => import("@/games/ninja"),
  "baliq-ovi": () => import("@/games/baliq-ovi"),
  "mashina": () => import("@/games/mashina"),
  "poyga": () => import("@/games/poyga"),
  "boks": () => import("@/games/boks"),
  "fitnes": () => import("@/games/fitnes"),
  "nurli-tor": () => import("@/games/nurli-tor"),
  "kulolchilik": () => import("@/games/kulolchilik"),
  // Bog‘cha (kids) games are added here by the game authors; the demo is the kit's reference game
  "bogcha-demo": () => import("@/games/bogcha/demo"),
  "baliqcha": () => import("@/games/baliqcha"),
  "hayvonlar": () => import("@/games/hayvonlar"),
  "pufakchalar": () => import("@/games/pufakchalar"),
  "sanaymiz": () => import("@/games/sanaymiz"),
  "devor-bolalar": () => import("@/games/devor-bolalar"),
  // sinov (lab) o'yinlari: engine/game/lab/*
  ...LAB_LOADERS,
};

export const isImplemented = (slug: string): boolean => slug in GAME_LOADERS;
