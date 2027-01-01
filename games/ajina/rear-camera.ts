// The rear camera of the phone as the background of the game. Nothing is read from the picture: it is only shown, never stored or sent.

import { stopStream } from "@/engine/camera/camera";

/**
 * Horizontal angle the long side of a phone's main camera sees in VIDEO mode (26 mm equivalent, a little cut by the stabiliser).
 * The browser does not tell the real one; with it the creatures turn together with the room instead of swimming over it.
 */
const LONG_SIDE_FOV = (63 * Math.PI) / 180;
/** without a camera picture (desktop test, permission refused) */
const DEFAULT_FOV = 42;

export interface RearCamera {
  stream: MediaStream;
  track: MediaStreamTrack;
  /** the phone's lamp can be switched from the page (Android Chrome) */
  torch: boolean;
}

/** Rear camera first; a computer has only a webcam, which is good enough for a test. `small` = weak phone. Throws like getUserMedia. */
export async function openRearCamera(small: boolean): Promise<RearCamera> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error("noapi"), { name: "NoAPI" });
  }
  // landscape numbers: a phone held upright swaps them itself. 30 fps: twice the light in the evening and half the work of 60
  const size = { width: { ideal: small ? 960 : 1280 }, height: { ideal: small ? 540 : 720 }, frameRate: { ideal: 30, max: 30 } };
  const tries: (MediaTrackConstraints | boolean)[] = [
    { ...size, facingMode: { exact: "environment" } },
    { ...size, facingMode: { ideal: "environment" } },
    true,
  ];
  let last: unknown;
  for (const video of tries) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stopStream(stream);
        throw Object.assign(new Error("no track"), { name: "NotFoundError" });
      }
      const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean };
      return { stream, track, torch: caps.torch === true };
    } catch (e) {
      last = e;
      const n = (e as { name?: string }).name;
      if (n === "NotAllowedError" || n === "SecurityError") throw e;
    }
  }
  throw last;
}

/** Resolves to whether the lamp is on afterwards. */
export async function setTorch(track: MediaStreamTrack, on: boolean): Promise<boolean> {
  try {
    await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
    return on;
  } catch {
    return false;
  }
}

/** Vertical field of view (degrees) of the part of the picture that `object-fit: cover` shows on a w x h screen. */
export function coverFov(videoW: number, videoH: number, w: number, h: number): number {
  if (!(videoW > 0 && videoH > 0 && w > 0 && h > 0)) return DEFAULT_FOV;
  const long = Math.tan(LONG_SIDE_FOV / 2);
  const halfV = videoW >= videoH ? (long * videoH) / videoW : long;
  const scale = Math.max(w / videoW, h / videoH);
  return (2 * Math.atan(halfV * (h / (scale * videoH))) * 180) / Math.PI;
}
