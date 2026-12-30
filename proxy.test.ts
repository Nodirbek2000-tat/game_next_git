// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GAMES } from "@/lib/games";
import { NOT_FOUND_PATH, proxy } from "./proxy";

const rewriteOf = (path: string): string | null => {
  const target = proxy(new NextRequest(`https://moveandplay.uz${path}`)).headers.get("x-middleware-rewrite");
  return target && new URL(target).pathname;
};

describe("proxy: a game address that does not exist answers 404", () => {
  it.each(["/oyin/bunday-oyin-yoq", "/play/bunday-oyin-yoq", "/oyin/%E0%A4%A"])("%s goes to the not-found page", (path) => {
    expect(rewriteOf(path)).toBe(NOT_FOUND_PATH);
  });

  it("lets every existing game through, on both routes", () => {
    for (const game of GAMES) {
      expect(rewriteOf(`/oyin/${game.slug}`)).toBeNull();
      expect(rewriteOf(`/play/${game.slug}?ex=squat`)).toBeNull();
    }
  });
});
