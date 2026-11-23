import { useEffect } from "react";
import type { GameModule, SceneProps } from "@/engine";
import { KulolchilikGame } from "./game";

/** Kulolchilik: shape a pot on the potter's wheel with the hands in the air, bake it, glaze it. */
function KulolchilikScene({ engine }: SceneProps): null {
  useEffect(() => {
    const g = new KulolchilikGame(engine);
    const off = engine.onDraw((c, _e, now) => g.draw(c, now));
    return () => {
      off();
      g.dispose();
    };
  }, [engine]);
  return null;
}

const game: GameModule = {
  meta: { slug: "kulolchilik", maxPlayers: 1, needsHands: true, handsOnly: true, needsLegs: false, world: false, dim: 0.45 },
  Scene: KulolchilikScene,
};
export default game;
