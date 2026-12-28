// Small shared helpers for Granite Ghosts: deterministic randomness, easing and
// geometry. Everything visual that looks "random" (ice pebble, crowd, stars,
// granite speckle) is drawn from a seeded generator so a given seed always
// paints the same club, which is also what makes the screenshot modes stable.

export const TAU = Math.PI * 2;

/** Mulberry32: a tiny, fast, seedable PRNG with a 32-bit state. */
export function makeRng(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + next() * (hi - lo);
  next.int = (lo, hi) => Math.floor(next.range(lo, hi + 1));
  next.pick = (items) => items[Math.floor(next() * items.length)];
  // Box-Muller gaussian, used for AI shot error and particle spread.
  next.gauss = (mean = 0, sigma = 1) => {
    let u = 0;
    let v = 0;
    while (u === 0) u = next();
    while (v === 0) v = next();
    return mean + sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
  };
  return next;
}

export const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
export const dist2 = (ax, ay, bx, by) => (bx - ax) ** 2 + (by - ay) ** 2;

/** Smoothstep easing on [0, 1], for banners and power-meter glow. */
export function smooth(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** Ease-out cubic, for stones settling and UI cards sliding in. */
export function easeOut(t) {
  const x = clamp(t, 0, 1);
  return 1 - (1 - x) ** 3;
}

/** Shortest signed angle from a to b, in (-PI, PI]. */
export function angleDelta(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/** Format a scoreboard number with a leading zero, rink-clock style. */
export const pad2 = (n) => String(Math.max(0, Math.floor(n))).padStart(2, '0');

/**
 * A stable hash of a string, so each stone can own a fixed granite speckle
 * pattern derived from its id instead of storing one.
 */
export function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Linear interpolation between two [r, g, b] triples, returned as css rgb(). */
export function mixColor(a, b, t) {
  const r = Math.round(lerp(a[0], b[0], t));
  const g = Math.round(lerp(a[1], b[1], t));
  const bl = Math.round(lerp(a[2], b[2], t));
  return `rgb(${r}, ${g}, ${bl})`;
}

/** rgba() string from a hex colour and an alpha. */
export function withAlpha(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
