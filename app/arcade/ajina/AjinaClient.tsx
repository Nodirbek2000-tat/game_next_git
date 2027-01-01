"use client";

import dynamic from "next/dynamic";

// Client only: the camera, the sensors and WebGL do not exist on the server.
const Stage = dynamic(() => import("@/games/ajina/Stage"), {
  ssr: false,
  loading: () => <div style={{ position: "fixed", inset: 0, background: "#07080c" }} />,
});

export default function AjinaClient() {
  return <Stage />;
}
