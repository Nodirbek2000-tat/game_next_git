import { clamp, drawRingProgress, drawText, TAU, type EngineApi } from "@/engine";
import { HandTracks, type Hand } from "../nurli-tor/logic";
import { frameFor, GLAZES, likeness, N, newPot, SAMPLES, sampleRadius, Shaper, starsFor, type Frame, type Pot } from "./pot";

// Kulolchilik (pottery): a lump of clay turns on the wheel; the hands shape it in the air — fingertips on the wall push it in, a
// pinch on the wall pulls it out, a pinch on the rim lifts the pot. Then "Pishirish": the pot glows in the kiln and comes out glazed
// (Rishton blue, G‘ijduvon, plain clay). A faint sample outline (ko‘za, piyola, guldon, xum) — the closer, the more stars.
// Only the hand model runs (meta.handsOnly), everything is drawn on the 2D canvas: no pictures, no three.js.
//   ?duration=N  seconds (default: no limit)

const FINGERS = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];
const DWELL = 0.6;
const BAKE_SEC = 2.6;
const EMOJI_FONT = `system-ui, "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;

type Phase = "shape" | "bake" | "done";
type ChipId = "bake" | "glaze" | "sample" | "new" | "save";

interface Chip {
  id: ChipId;
  icon: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  iconOnly: boolean;
}

export class KulolchilikGame {
  private readonly tracks = new HandTracks();
  private readonly shaper = new Shaper();
  private f: Frame = frameFor(1, 1);
  private pot: Pot = newPot(this.f);
  private phase: Phase = "shape";
  private bakeT = 0;
  private sample = 0;
  private glaze = 0;
  private like = 0;
  private stars = 0;
  private score = 0;
  private made = 0;
  private spin = 0;
  private time = 0;
  private phaseT = 0;
  private last = 0;
  private hudT = 0;
  private W = 0;
  private H = 0;
  private chips: Chip[] = [];
  private dwell = { chip: -1, t: 0 };
  private chipCool = 0;
  private over = false;
  private readonly duration: number;
  private readonly offPointer: () => void;

  constructor(private readonly e: EngineApi) {
    const d = Number(e.query.get("duration"));
    this.duration = d > 0 ? d : 0;
    const onDown = (ev: PointerEvent): void => {
      if (this.e.state !== "play") return;
      const i = this.chipAt(ev.clientX, ev.clientY, 4);
      if (i >= 0) this.press(this.chips[i].id);
    };
    window.addEventListener("pointerdown", onDown);
    this.offPointer = () => window.removeEventListener("pointerdown", onDown);
  }

  dispose(): void {
    this.offPointer();
  }

  draw(c: CanvasRenderingContext2D, now: number): void {
    const e = this.e;
    const dt = this.last ? clamp((now - this.last) / 1000, 0, 0.05) : 0;
    this.last = now;
    const W = e.stage.w;
    const H = e.stage.h;
    if (W > 0 && (Math.abs(W - this.W) > 2 || Math.abs(H - this.H) > 2)) this.resize(W, H);
    this.tracks.update(e.hands, e.handsAt, now);
    const playing = e.state === "play" && !this.over;
    // the wheel slows down in the kiln and after
    this.spin += dt * (this.phase === "shape" ? 5.2 : 1.4);
    if (playing) {
      this.time += dt;
      this.phaseT += dt;
      this.layoutChips();
      this.dwellChips(dt);
      if (this.phase === "shape") this.shaper.update(this.pot, this.f, this.tracks.hands, dt);
      else if (this.phase === "bake") {
        this.bakeT += dt;
        if (this.bakeT >= BAKE_SEC) this.finishBake();
      } else if (this.phaseT > 14) this.press("new");
      this.hudT -= dt;
      if (this.hudT <= 0) {
        this.hudT = 0.25;
        const left = this.duration ? Math.max(0, Math.ceil(this.duration - this.time)) : null;
        e.hud.set({ title: "🏺 Kulolchilik", score: this.score, combo: null, lives: null, time: left, timeLabel: "Vaqt", bar: this.duration ? clamp(1 - this.time / this.duration, 0, 1) : undefined });
      }
      if (this.duration && this.time >= this.duration) {
        this.over = true;
        e.finish({
          score: this.score,
          lines: [
            ["Yasalgan idishlar", this.made],
            ["Ochko", this.score],
          ],
        });
      }
    }
    this.render(c, W, H, playing);
  }

  private resize(W: number, H: number): void {
    const old = this.f;
    this.W = W;
    this.H = H;
    this.f = frameFor(W, H);
    if (old.r0 <= 1) this.pot = newPot(this.f);
    else {
      // the same pot, scaled to the new screen
      const k = this.f.r0 / old.r0;
      for (let i = 0; i < N; i++) this.pot.r[i] *= k;
      this.pot.h *= this.f.h0 / old.h0;
    }
  }

  private finishBake(): void {
    this.phase = "done";
    this.phaseT = 0;
    this.like = likeness(this.pot, SAMPLES[this.sample], this.f, this.H);
    this.stars = starsFor(this.like);
    this.score += Math.round(this.like * 100);
    this.made++;
    if (this.stars >= 2) this.e.audio.win();
    else this.e.audio.good();
    const top = this.f.baseY - this.pot.h;
    this.e.fx.burst(this.f.cx, top, 24, "#ffe066", [80, 320], [2, 5], [0.4, 0.9]);
    this.e.fx.popup(`${Math.round(this.like * 100)}%`, this.f.cx, top - 40, "#ffe066", 40);
  }

  private press(id: ChipId): void {
    this.e.audio.click();
    if (id === "bake" && this.phase === "shape") {
      this.phase = "bake";
      this.bakeT = 0;
      this.phaseT = 0;
      this.shaper.reset();
      this.e.audio.whoosh(0.8);
    } else if (id === "glaze") this.glaze = (this.glaze + 1) % GLAZES.length;
    else if (id === "sample" && this.phase === "shape") this.sample = (this.sample + 1) % SAMPLES.length;
    else if (id === "new") {
      this.pot = newPot(this.f);
      this.shaper.reset();
      if (this.phase !== "shape") this.sample = (this.sample + 1) % SAMPLES.length;
      this.phase = "shape";
      this.phaseT = 0;
      this.e.audio.plop();
    } else if (id === "save" && this.phase === "done") this.save();
  }

  /** the finished pot as a picture (downloaded on the device; nothing is sent anywhere) */
  private save(): void {
    const S = 900;
    const cv = document.createElement("canvas");
    cv.width = S;
    cv.height = S;
    const g = cv.getContext("2d");
    if (!g) return;
    const bg = g.createLinearGradient(0, 0, 0, S);
    bg.addColorStop(0, "#1e1b4b");
    bg.addColorStop(1, "#3b2a1a");
    g.fillStyle = bg;
    g.fillRect(0, 0, S, S);
    // the pot, scaled to fill the picture
    const k = (S * 0.62) / Math.max(this.pot.h, 1);
    const kk = Math.min(k, (S * 0.42) / Math.max(...this.pot.r));
    g.save();
    g.translate(S / 2, S * 0.86);
    g.scale(kk, kk);
    g.translate(-this.f.cx, -this.f.baseY);
    this.drawPot(g, 1);
    g.restore();
    drawText(g, `${SAMPLES[this.sample].name} · ${GLAZES[this.glaze].name}`, S / 2, 60, 40, "#fff");
    drawText(g, "moveandplay.uz", S / 2, S - 30, 24, "rgba(255,255,255,.7)");
    cv.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `koza-${this.made}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }, "image/png");
    this.e.audio.coin();
  }

  // ------------------------------------------------------------------------------------------- the buttons

  private layoutChips(): void {
    const list: { id: ChipId; icon: string; label: string }[] =
      this.phase === "done"
        ? [
            { id: "new", icon: "🏺", label: "Yangi loy" },
            { id: "save", icon: "💾", label: "Saqlash" },
          ]
        : [
            { id: "bake", icon: "🔥", label: "Pishirish" },
            { id: "glaze", icon: "🎨", label: GLAZES[this.glaze].name },
            { id: "sample", icon: "📐", label: SAMPLES[this.sample].name },
            { id: "new", icon: "🔄", label: "Qaytadan" },
          ];
    const W = this.W;
    const u = clamp(Math.min(W, this.H) / 100, 3.2, 9);
    const h = clamp(u * 6.4, 34, 50);
    const gap = h * 0.25;
    const font = h * 0.36;
    const wide = list.map((c) => h * 0.95 + c.label.length * font * 0.56 + h * 0.35);
    const total = wide.reduce((a, b) => a + b, 0) + gap * (list.length - 1);
    const iconOnly = total > W * 0.94;
    const widths = iconOnly ? list.map(() => h) : wide;
    const sum = widths.reduce((a, b) => a + b, 0) + gap * (list.length - 1);
    let x = (W - sum) / 2;
    const y = Math.max(92, u * 13);
    this.chips = list.map((c, i) => {
      const chip = { ...c, x, y, w: widths[i], h, iconOnly };
      x += widths[i] + gap;
      return chip;
    });
  }

  private chipAt(x: number, y: number, grow: number): number {
    for (let i = 0; i < this.chips.length; i++) {
      const b = this.chips[i];
      if (x >= b.x - grow && x <= b.x + b.w + grow && y >= b.y - grow && y <= b.y + b.h + grow) return i;
    }
    return -1;
  }

  private dwellChips(dt: number): void {
    this.chipCool = Math.max(0, this.chipCool - dt);
    let over = -1;
    for (const h of this.tracks.hands) {
      if (h.pinch.on) continue;
      const i = this.chipAt(h.pts[8].x, h.pts[8].y, 10);
      if (i >= 0) over = i;
    }
    if (over < 0 || this.chipCool > 0) {
      this.dwell = { chip: -1, t: 0 };
      return;
    }
    if (over !== this.dwell.chip) this.dwell = { chip: over, t: 0 };
    this.dwell.t += dt;
    if (this.dwell.t >= DWELL) {
      this.press(this.chips[over].id);
      this.dwell = { chip: -1, t: 0 };
      this.chipCool = 1;
    }
  }

  // ------------------------------------------------------------------------------------------- drawing

  private render(c: CanvasRenderingContext2D, W: number, H: number, playing: boolean): void {
    const u = clamp(Math.min(W, H) / 100, 3.2, 9);
    this.drawWheel(c);
    if (this.phase === "shape") this.drawSample(c);
    if (this.phase === "bake") this.drawKiln(c);
    this.drawPot(c, 1);
    for (const h of this.tracks.hands) this.drawFingers(c, h, u);
    if (!playing) return;
    this.drawChips(c);
    if (this.phase === "done") {
      const y = this.chips[0] ? this.chips[0].y + this.chips[0].h + u * 7 : H * 0.25;
      drawText(c, `O‘xshashlik: ${Math.round(this.like * 100)}%`, W / 2, y, u * 4, "#ffe9a8");
      drawText(c, "★★★".slice(0, this.stars) + "☆☆☆".slice(this.stars), W / 2, y + u * 6, u * 5, "#ffd43b");
    }
    let hint = "";
    if (this.phase === "shape") {
      const k = Math.floor(this.phaseT / 6) % 3;
      hint =
        this.phaseT > 30 && k === 2
          ? "Tayyor bo‘lsa — tepadagi 🔥 Pishirish"
          : k === 0
            ? "Barmoqlarni loy chetiga tekkizing — ichkariga botadi"
            : "Chetidan qisib torting — kengayadi · tepasidan qisib ko‘taring — cho‘ziladi";
    } else if (this.phase === "bake") hint = "Pechda pishyapti…";
    if (hint) pillText(c, hint, W / 2, H - Math.max(u * 12, 84) - u * 6, u * 2.6, "rgba(20,10,4,.68)", "#ffeedd");
  }

  /** the potter's wheel under the clay, its marks turning */
  private drawWheel(c: CanvasRenderingContext2D): void {
    const f = this.f;
    const rx = f.rMax * 1.2;
    const ry = rx * 0.17;
    c.save();
    const g = c.createLinearGradient(f.cx - rx, 0, f.cx + rx, 0);
    g.addColorStop(0, "rgba(40,30,24,.9)");
    g.addColorStop(0.4, "rgba(110,90,74,.92)");
    g.addColorStop(1, "rgba(30,22,18,.9)");
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(f.cx, f.baseY + ry * 0.3, rx, ry, 0, 0, TAU);
    c.fill();
    c.fillStyle = "rgba(20,14,10,.85)";
    c.fillRect(f.cx - rx, f.baseY + ry * 0.3, rx * 2, ry * 0.7);
    c.beginPath();
    c.ellipse(f.cx, f.baseY + ry, rx, ry, 0, 0, Math.PI);
    c.fill();
    for (let k = 0; k < 10; k++) {
      const a = this.spin + (k * TAU) / 10;
      const front = Math.sin(a);
      if (front < 0) continue;
      c.fillStyle = `rgba(255,230,200,${0.15 + front * 0.35})`;
      c.beginPath();
      c.arc(f.cx + Math.cos(a) * rx * 0.86, f.baseY + ry * 0.3 + front * ry * 0.86, Math.max(1.5, rx * 0.012), 0, TAU);
      c.fill();
    }
    c.restore();
  }

  /** the sample: a faint dashed outline to aim at */
  private drawSample(c: CanvasRenderingContext2D): void {
    const s = SAMPLES[this.sample];
    const f = this.f;
    const h = s.height * this.H;
    c.save();
    c.setLineDash([8, 8]);
    c.strokeStyle = "rgba(255,235,180,.55)";
    c.lineWidth = 2;
    for (const side of [-1, 1]) {
      c.beginPath();
      for (let i = 0; i <= 30; i++) {
        const t = i / 30;
        const x = f.cx + side * sampleRadius(s, t, f.r0);
        const y = f.baseY - t * h;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
    }
    c.restore();
  }

  /** the kiln: a hot glow around the pot */
  private drawKiln(c: CanvasRenderingContext2D): void {
    const f = this.f;
    const k = Math.sin(Math.min(1, this.bakeT / BAKE_SEC) * Math.PI);
    const cy = f.baseY - this.pot.h / 2;
    const R = Math.max(this.pot.h, f.rMax * 2) * 0.9;
    c.save();
    c.globalCompositeOperation = "lighter";
    const g = c.createRadialGradient(f.cx, cy, R * 0.1, f.cx, cy, R);
    g.addColorStop(0, `rgba(255,140,40,${0.5 * k})`);
    g.addColorStop(1, "rgba(255,60,0,0)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(f.cx, cy, R, 0, TAU);
    c.fill();
    c.restore();
  }

  /**
   * The pot: strips from the foot to the rim, each shaded like a turning cylinder (dark edges, a highlight left of the middle), then
   * the glaze bands and dots turning with the wheel, the rim and its dark opening.
   */
  private drawPot(c: CanvasRenderingContext2D, alpha: number): void {
    const f = this.f;
    const p = this.pot;
    const glazed = this.phase === "done" || (this.phase === "bake" && this.bakeT > BAKE_SEC * 0.6);
    const hot = this.phase === "bake" ? Math.sin(Math.min(1, this.bakeT / BAKE_SEC) * Math.PI) : 0;
    const gz = GLAZES[this.glaze];
    const yOf = (i: number): number => f.baseY - (i / (N - 1)) * p.h;
    // the colour of a strip (hue, saturation, lightness)
    const colorAt = (): [number, number, number] => {
      if (!glazed) {
        const wet: [number, number, number] = [22, 46, 46];
        return [wet[0] + hot * 8, wet[1] + hot * 40, wet[2] + hot * 18];
      }
      return gz.base;
    };
    c.save();
    c.globalAlpha = alpha;
    // the shadow on the wheel
    c.fillStyle = "rgba(0,0,0,.35)";
    c.beginPath();
    c.ellipse(f.cx, f.baseY + 2, p.r[0] * 1.15, p.r[0] * 0.2, 0, 0, TAU);
    c.fill();
    for (let i = 0; i < N - 1; i++) {
      const y0 = yOf(i);
      const y1 = yOf(i + 1);
      const r0 = p.r[i];
      const r1 = p.r[i + 1];
      const r = Math.max(r0, r1);
      const [hh, ss, ll] = colorAt();
      const g = c.createLinearGradient(f.cx - r, 0, f.cx + r, 0);
      g.addColorStop(0, `hsl(${hh},${ss}%,${ll * 0.42}%)`);
      g.addColorStop(0.32, `hsl(${hh},${ss}%,${Math.min(96, ll * 1.28)}%)`);
      g.addColorStop(0.55, `hsl(${hh},${ss}%,${ll}%)`);
      g.addColorStop(1, `hsl(${hh},${ss}%,${ll * 0.36}%)`);
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(f.cx - r0, y0 + 0.5);
      c.lineTo(f.cx + r0, y0 + 0.5);
      c.lineTo(f.cx + r1, y1 - 0.5);
      c.lineTo(f.cx - r1, y1 - 0.5);
      c.closePath();
      c.fill();
    }
    // turning marks: throwing rings on wet clay, glaze bands with a zigzag and dots on a glazed pot
    if (glazed) this.drawGlaze(c, yOf);
    else this.drawThrowMarks(c, yOf);
    // the rim and the opening
    const top = yOf(N - 1);
    const rt = p.r[N - 1];
    const [hh, ss, ll] = colorAt();
    c.fillStyle = `hsl(${hh},${ss}%,${Math.min(95, ll * 1.15)}%)`;
    c.beginPath();
    c.ellipse(f.cx, top, rt, rt * 0.18, 0, 0, TAU);
    c.fill();
    c.fillStyle = `hsl(${hh},${ss}%,${ll * 0.25}%)`;
    c.beginPath();
    c.ellipse(f.cx, top + rt * 0.02, rt * 0.8, rt * 0.13, 0, 0, TAU);
    c.fill();
    if (hot > 0.05) {
      c.globalCompositeOperation = "lighter";
      c.fillStyle = `rgba(255,120,30,${hot * 0.25})`;
      c.beginPath();
      c.ellipse(f.cx, f.baseY - p.h / 2, Math.max(...p.r) * 1.05, p.h / 2, 0, 0, TAU);
      c.fill();
    }
    c.restore();
  }

  private drawThrowMarks(c: CanvasRenderingContext2D, yOf: (i: number) => number): void {
    const f = this.f;
    const p = this.pot;
    c.strokeStyle = "rgba(255,225,200,.12)";
    c.lineWidth = 1;
    for (let i = 2; i < N - 1; i += 3) {
      const y = yOf(i) + Math.sin(this.spin * 2 + i) * 0.8;
      c.beginPath();
      c.ellipse(f.cx, y, p.r[i] * 0.98, p.r[i] * 0.05, 0, 0, Math.PI);
      c.stroke();
    }
    // flecks in the clay turning with the wheel
    for (let k = 0; k < 16; k++) {
      const i = 2 + ((k * 7) % (N - 4));
      const a = this.spin + k * 2.4;
      const front = Math.cos(a);
      if (front < 0.1) continue;
      c.fillStyle = `rgba(60,30,15,${front * 0.35})`;
      c.beginPath();
      c.arc(f.cx + Math.sin(a) * p.r[i] * 0.97, yOf(i), 1.6, 0, TAU);
      c.fill();
    }
  }

  private drawGlaze(c: CanvasRenderingContext2D, yOf: (i: number) => number): void {
    const f = this.f;
    const p = this.pot;
    const gz = GLAZES[this.glaze];
    const bands = gz.id === "oddiy" ? [0.62] : [0.22, 0.5, 0.78];
    bands.forEach((t, b) => {
      const i = Math.round(t * (N - 1));
      const r = p.r[i];
      const y = yOf(i);
      const col = gz.bands[b % gz.bands.length];
      c.strokeStyle = col;
      c.lineWidth = Math.max(2, r * 0.05);
      // a zigzag around the pot (only the front half is seen)
      c.beginPath();
      for (let k = 0; k <= 40; k++) {
        const a = -Math.PI / 2 + (k / 40) * Math.PI;
        const x = f.cx + Math.sin(a) * r;
        const yy = y + Math.sin((a + this.spin) * 8) * r * 0.06 * Math.cos(a);
        if (k === 0) c.moveTo(x, yy);
        else c.lineTo(x, yy);
      }
      c.stroke();
      // dots between the bands
      if (gz.id !== "oddiy") {
        const j = Math.round(Math.min(0.95, t + 0.14) * (N - 1));
        for (let k = 0; k < 10; k++) {
          const a = this.spin + (k * TAU) / 10;
          const front = Math.cos(a);
          if (front < 0.05) continue;
          c.fillStyle = gz.bands[(b + 1) % gz.bands.length];
          c.globalAlpha = 0.4 + front * 0.6;
          c.beginPath();
          c.arc(f.cx + Math.sin(a) * p.r[j], yOf(j), Math.max(2, p.r[j] * 0.045) * (0.5 + front * 0.5), 0, TAU);
          c.fill();
          c.globalAlpha = 1;
        }
      }
    });
    // the shine of the glaze
    c.fillStyle = "rgba(255,255,255,.14)";
    c.beginPath();
    c.ellipse(f.cx - Math.max(...p.r) * 0.38, f.baseY - p.h * 0.55, Math.max(...p.r) * 0.08, p.h * 0.32, 0, 0, TAU);
    c.fill();
  }

  private drawChips(c: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.chips.length; i++) {
      const b = this.chips[i];
      const hot = b.id === "bake" || b.id === "new";
      const r = b.h / 2;
      c.save();
      c.fillStyle = hot ? "rgba(234,88,12,.42)" : "rgba(20,12,8,.62)";
      c.strokeStyle = hot ? "rgba(255,190,140,.95)" : "rgba(255,255,255,.25)";
      c.lineWidth = hot ? 2.2 : 1.2;
      c.beginPath();
      c.roundRect(b.x, b.y, b.w, b.h, r);
      c.fill();
      c.stroke();
      c.textBaseline = "middle";
      c.textAlign = "center";
      c.font = `${b.h * 0.5}px ${EMOJI_FONT}`;
      c.fillText(b.icon, b.x + (b.iconOnly ? b.w / 2 : r), b.y + r + 1);
      if (!b.iconOnly) {
        c.textAlign = "left";
        c.font = `800 ${b.h * 0.36}px Inter, system-ui, sans-serif`;
        c.fillStyle = "#fff4e8";
        c.fillText(b.label, b.x + b.h * 0.9, b.y + r + 1);
      }
      c.restore();
      if (this.dwell.chip === i && this.dwell.t > 0) drawRingProgress(c, b.x + b.w / 2, b.y + r, r + 4, Math.min(1, this.dwell.t / DWELL), "#ffd8a8");
    }
  }

  private drawFingers(c: CanvasRenderingContext2D, h: Hand, u: number): void {
    const p = h.pts;
    const hold = this.shaper.holding(h.id);
    c.save();
    c.lineCap = "round";
    c.lineJoin = "round";
    c.strokeStyle = hold ? "rgba(255,210,160,.85)" : "rgba(255,235,215,.6)";
    c.lineWidth = Math.max(1.5, u * 0.42);
    c.beginPath();
    for (const fg of FINGERS) {
      c.moveTo(p[fg[0]].x, p[fg[0]].y);
      for (let i = 1; i < fg.length; i++) c.lineTo(p[fg[i]].x, p[fg[i]].y);
    }
    c.stroke();
    c.fillStyle = "rgba(255,245,235,.95)";
    c.beginPath();
    for (const i of [4, 8, 12, 16, 20]) {
      c.moveTo(p[i].x + u * 0.8, p[i].y);
      c.arc(p[i].x, p[i].y, u * 0.8, 0, TAU);
    }
    c.fill();
    if (hold) {
      c.strokeStyle = "rgba(255,200,120,.9)";
      c.lineWidth = 2;
      c.beginPath();
      c.arc(h.at.x, h.at.y, u * 2.2, 0, TAU);
      c.stroke();
    }
    c.restore();
  }
}

function pillText(c: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, bg: string, fg: string): void {
  c.save();
  c.font = `800 ${size}px Inter, system-ui, sans-serif`;
  const w = Math.min(c.canvas.width, c.measureText(t).width + size * 1.6);
  const h = size * 2;
  c.fillStyle = bg;
  c.beginPath();
  c.roundRect(x - w / 2, y, w, h, h / 2);
  c.fill();
  c.fillStyle = fg;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(t, x, y + h / 2 + 1);
  c.restore();
}
