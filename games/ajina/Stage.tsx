"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { detectEnv } from "@/engine/camera/env";
import { permissionGuide, problemStatus } from "@/engine/camera/guides";
import { MAX_MONSTERS, type Mode } from "./config";
import { Runner, type Result, type Snapshot } from "./runner";
import { STAGE_CSS } from "./stage-css";

const MODES: { id: Mode; name: string; text: string }[] = [
  { id: "kunduz", name: "Kunduzgi", text: "Yorug‘ xona, yaxshi ko‘rinadi" },
  { id: "tun", name: "Tungi", text: "Fonar yorug‘ida, qo‘rqinchliroq" },
];

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** keeps a finger on a button from becoming a long-press menu or a second click on the field below */
const hold = (e: React.PointerEvent): void => {
  e.preventDefault();
  e.stopPropagation();
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    /* the pointer is already gone */
  }
};

/** A button that also works for a second finger: browsers make no click while another finger (the one on the trigger) is down. */
const second = (act: () => void): Pick<React.ComponentProps<"button">, "onClick" | "onPointerDown"> => ({
  onClick: act,
  onPointerDown: (e) => {
    if (!e.isPrimary) act();
  },
});

const Leave = () => (
  <Link className="aj-btn ghost" href="/">
    Chiqish
  </Link>
);

/** Everything that changes many times a second is written by hud.ts into the data-h elements; React draws them once. */
function Hud({ runner, snap }: { runner: Runner; snap: Snapshot }) {
  /** last place of every finger: one thumb aims while the other one fires */
  const at = useRef(new Map<number, { x: number; y: number }>());
  const touch = snap.source === "touch";
  const look = (e: React.PointerEvent): void => {
    const was = at.current.get(e.pointerId);
    if (!touch || !was) return;
    runner.drag(e.clientX - was.x, e.clientY - was.y);
    at.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const press = (e: React.PointerEvent, fire: boolean): void => {
    hold(e);
    at.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fire) runner.trigger(e.pointerId, true);
  };
  const release = (e: React.PointerEvent): void => {
    at.current.delete(e.pointerId);
    runner.trigger(e.pointerId, false);
  };
  const active = snap.phase === "play" || snap.phase === "count";
  return (
    <div style={{ visibility: active ? "visible" : "hidden" }}>
      {/* the whole screen is the trigger when the phone itself aims; without a gyroscope it turns the view */}
      <div
        className="aj-field"
        data-testid="field"
        onPointerDown={(e) => press(e, !touch)}
        onPointerMove={look}
        onPointerUp={release}
        onPointerCancel={release}
      />
      <div className="aj-hud">
        <div className="aj-top">
          <div className="aj-hp" data-h="hpbox">
            <small>Jon</small>
            <div className="aj-bar">
              <i data-h="hp" />
            </div>
          </div>
          <div className="aj-nums">
            <div>
              <small>To‘lqin</small>
              <b data-h="wave">1</b>
            </div>
            <div>
              <small>Ochko</small>
              <b data-h="score" data-testid="score">
                0
              </b>
            </div>
            <div className="aj-tools">
              {snap.torch !== null && (
                <button type="button" className="aj-tool" aria-label="Fonar" aria-pressed={snap.torch} {...second(() => void runner.toggleTorch())}>
                  <Icon d="M7 3h10l-1 6-2 2v10h-4V11L8 9 7 3zM8 6h8" />
                </button>
              )}
              <button type="button" className="aj-tool" aria-label="Pauza" data-testid="pause" {...second(() => runner.pause())}>
                <Icon d="M8 5v14M16 5v14" />
              </button>
            </div>
          </div>
        </div>
        <div className="aj-mid">
          {Array.from({ length: MAX_MONSTERS }, (_, i) => (
            <div key={i} className="aj-arrow" data-h={`arrow${i}`} data-testid="arrow" />
          ))}
          <div className="aj-cross" data-h="cross">
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
        <div className="aj-say" data-h="say" />
        <div className="aj-pop" data-h="pop" />
        {/* with a gyroscope a quick step aside does the same, but nobody has to walk about in the dark for it */}
        <button type="button" className="aj-dodge" data-h="dodge" data-testid="dodge" onPointerDown={(e) => (hold(e), runner.dodge())}>
          <span>Chap berish</span>
          <span className="aj-bar">
            <i data-h="dodgebar" />
          </span>
        </button>
        <div className="aj-hand">
          <button type="button" className="aj-ammo" data-h="ammobox" aria-label="O‘qlash" data-testid="reload" onPointerDown={(e) => (hold(e), runner.reload())}>
            <b data-h="ammo">24</b>
            <div className="aj-bar">
              <i data-h="ammobar" />
            </div>
            <small>O‘qlash</small>
          </button>
          <button
            type="button"
            className="aj-fire"
            aria-label="Otish"
            data-testid="fire"
            onPointerDown={(e) => press(e, true)}
            onPointerMove={look}
            onPointerUp={release}
            onPointerCancel={release}
          >
            <Icon d="M12 3v5M12 16v5M3 12h5M16 12h5" />
          </button>
        </div>
      </div>
      {snap.phase === "count" && (
        <div className="aj-count" role="status">
          <b>{snap.count}</b>
          <span>{touch ? "Ekranni surib, atrofga qarang" : "Telefonni yonboshlatib, oldinga qarating"}</span>
        </div>
      )}
    </div>
  );
}

function Intro({ onStart }: { onStart: (m: Mode) => void }) {
  const [mode, setMode] = useState<Mode>("kunduz");
  return (
    <div className="aj-screen">
      <div className="aj-poster">
        {/* plain img: a fixed local picture, next/image would only add a request */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/models/ajina/poster.webp" alt="" width={1200} height={1000} />
      </div>
      <div className="aj-body">
        <h1>Ajina ovi</h1>
        <p className="aj-lead">Maxluqlar xonangiz devoridan chiqadi. Telefonni qurolday ushlang, aylanib qidiring va yaqinlashmasidan oting.</p>
        <div className="aj-modes" role="group" aria-label="O‘yin turi">
          {MODES.map((m) => (
            <button key={m.id} type="button" className="aj-mode" aria-pressed={mode === m.id} data-testid={`mode-${m.id}`} onClick={() => setMode(m.id)}>
              <b>{m.name}</b>
              <span>{m.text}</span>
            </button>
          ))}
        </div>
        <div className="aj-row">
          <button type="button" className="aj-btn" data-testid="start" onClick={() => onStart(mode)}>
            Kamerani yoqib boshlash
          </button>
          <Leave />
        </div>
        <p className="aj-note">
          12 yoshdan. Bir joyda turib o‘ynang, yurmang: faqat aylaning. Atrofingizda narsa va odam bo‘lmasin. Kamera tasviri hech qayerga yuborilmaydi.
        </p>
      </div>
    </div>
  );
}

/** Between the permission questions and the countdown: how to play, and time to take the phone in both hands. */
function Ready({ touch, onGo }: { touch: boolean; onGo: () => void }) {
  const steps = touch
    ? ["Ekranni surib, atrofga qarang.", "O‘ngdagi tugmani bosib turib oting.", "Maxluq qo‘lini ko‘tarsa, “Chap berish”ni bosing."]
    : ["Atrofga aylanib, maxluqni nishonga oling.", "Ekranning istalgan joyini bosib turib oting.", "U qo‘lini ko‘tarsa, chetga qadam tashlang, tez o‘tiring yoki “Chap berish”ni bosing. Undan ko‘z uzmang."];
  return (
    <div className="aj-screen veil" data-testid="ready">
      <div className="aj-center">
        <h2>{touch ? "Tayyormisiz?" : "Telefonni yonboshlatib ushlang"}</h2>
        <ol className="aj-steps">
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        {touch && detectEnv().ios && <p className="aj-note">Telefonni burib o‘ynash uchun brauzerni butunlay yoping, qayta oching va harakatga ruxsat bering.</p>}
        <div className="aj-row">
          <button type="button" className="aj-btn" data-testid="go" onClick={onGo}>
            Tayyorman
          </button>
          <Leave />
        </div>
      </div>
    </div>
  );
}

function Over({ r, onAgain }: { r: Result; onAgain: () => void }) {
  const rows: [string, string | number][] = [
    ["Rekord", r.best],
    ["To‘lqin", r.wave],
    ["O‘ldirildi", r.kills],
    ["Boshga", r.headshots],
    ["Aniqlik", `${r.accuracy}%`],
    ["Vaqt", `${Math.floor(r.seconds / 60)}:${String(r.seconds % 60).padStart(2, "0")}`],
  ];
  return (
    <div className="aj-screen veil" data-testid="over">
      <div className="aj-center">
        <h2>{r.record ? "Yangi rekord!" : "Ajina sizni yengdi"}</h2>
        <div className="aj-score">{r.score}</div>
        <dl className="aj-stats">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="aj-row">
          <button type="button" className="aj-btn" data-testid="again" onClick={onAgain}>
            Yana o‘ynash
          </button>
          <Leave />
        </div>
      </div>
    </div>
  );
}

function Panel({ runner, snap, onStart }: { runner: Runner; snap: Snapshot; onStart: (m: Mode) => void }) {
  if (snap.phase === "intro") return <Intro onStart={onStart} />;
  if (snap.phase === "over" && snap.result) return <Over r={snap.result} onAgain={() => void runner.go()} />;
  if (snap.phase === "ready") return <Ready touch={snap.source === "touch"} onGo={() => void runner.go()} />;
  if (snap.phase === "loading")
    return (
      <div className="aj-screen veil" role="status">
        <div className="aj-center">
          <div className="aj-spin" />
          <h2>Tayyorlanmoqda</h2>
          <p className="aj-lead">Telefon harakat va kamera uchun ruxsat so‘raydi. Ikkalasiga ham ruxsat bering.</p>
          <div className="aj-row">
            <Leave />
          </div>
        </div>
      </div>
    );
  if (snap.phase === "pause")
    return (
      <div className="aj-screen veil">
        <div className="aj-center">
          <h2>Pauza</h2>
          <div className="aj-row">
            <button type="button" className="aj-btn" data-testid="resume" onClick={() => void runner.resume()}>
              Davom etish
            </button>
            <button type="button" className="aj-btn ghost" aria-pressed={snap.sound} onClick={() => runner.toggleSound()}>
              Ovoz: {snap.sound ? "yoniq" : "o‘chiq"}
            </button>
            <Leave />
          </div>
        </div>
      </div>
    );
  if (snap.phase === "nocam" && snap.problem) {
    const guide = permissionGuide(snap.problem, detectEnv());
    return (
      <div className="aj-screen veil" role="alert">
        <div className="aj-center">
          <h2>{problemStatus(snap.problem)}</h2>
          <p className="aj-lead">{guide.title}</p>
          <ol className="aj-steps">
            {guide.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <div className="aj-row">
            <button type="button" className="aj-btn" onClick={() => location.reload()}>
              Qayta urinish
            </button>
            <button type="button" className="aj-btn ghost" data-testid="no-camera" onClick={() => void runner.startWithoutCamera()}>
              Kamerasiz o‘ynash
            </button>
            <Leave />
          </div>
        </div>
      </div>
    );
  }
  if (snap.phase === "nogl")
    return (
      <div className="aj-screen veil" role="alert">
        <div className="aj-center">
          <h2>O‘yin ochilmadi</h2>
          <p className="aj-lead">Brauzer 3D tasvirni ko‘rsata olmadi yoki internet uzildi. Sahifani yangilang yoki Chrome’da ochib ko‘ring.</p>
          <div className="aj-row">
            <button type="button" className="aj-btn" onClick={() => location.reload()}>
              Sahifani yangilash
            </button>
            <Leave />
          </div>
        </div>
      </div>
    );
  return null;
}

function Debug({ runner }: { runner: Runner }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setInterval(() => {
      if (ref.current) ref.current.textContent = runner.debugLine();
    }, 500);
    return () => clearInterval(t);
  }, [runner]);
  return <div ref={ref} className="aj-debug" data-testid="debug" />;
}

function Game({ runner, debug }: { runner: Runner; debug: boolean }) {
  const snap = useSyncExternalStore(runner.subscribe, runner.snapshot, runner.snapshot);
  const root = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<Mode>("kunduz");
  useEffect(() => {
    if (root.current && video.current && canvas.current) runner.attach(root.current, video.current, canvas.current);
  }, [runner]);
  const start = (m: Mode): void => {
    setMode(m);
    void runner.start(m);
  };
  return (
    <div className="aj" ref={root} data-phase={snap.phase} data-testid="ajina" onContextMenu={(e) => e.preventDefault()}>
      <style>{STAGE_CSS}</style>
      <div className="aj-room" />
      <video ref={video} className="aj-video" muted playsInline style={{ visibility: snap.hasCamera ? "visible" : "hidden" }} />
      {mode === "tun" && <div className="aj-veil" />}
      <canvas ref={canvas} className="aj-canvas" />
      <div className="aj-blood" data-h="blood" />
      <div className="aj-turn">
        <Hud runner={runner} snap={snap} />
        <Panel runner={runner} snap={snap} onStart={start} />
      </div>
      {debug && <Debug runner={runner} />}
    </div>
  );
}

/** The runner holds the camera, WebGL and the sensors: made once the page is on the screen, released when it is left. */
export default function Stage() {
  const [game, setGame] = useState<{ runner: Runner; debug: boolean } | null>(null);
  useEffect(() => {
    const debug = new URLSearchParams(window.location.search).get("debug") === "1";
    const runner = new Runner(debug);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGame({ runner, debug });
    return () => {
      runner.destroy();
      setGame(null);
    };
  }, []);
  if (!game) return <div style={{ position: "fixed", inset: 0, background: "#07080c" }} />;
  return <Game runner={game.runner} debug={game.debug} />;
}
