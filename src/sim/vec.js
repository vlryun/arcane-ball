// Tiny 2D vector helpers. Simulation plane: x = arena length, y = arena width.
export const v = (x = 0, y = 0) => ({ x, y });
export const add = (a, b) => v(a.x + b.x, a.y + b.y);
export const sub = (a, b) => v(a.x - b.x, a.y - b.y);
export const scale = (a, s) => v(a.x * s, a.y * s);
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const len = (a) => Math.hypot(a.x, a.y);
export const norm = (a) => { const l = len(a); return l > 1e-9 ? v(a.x / l, a.y / l) : v(0, 0); };
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const rotate = (a, rad) => v(a.x * Math.cos(rad) - a.y * Math.sin(rad), a.x * Math.sin(rad) + a.y * Math.cos(rad));
export const fromAngle = (rad) => v(Math.cos(rad), Math.sin(rad));

// Deterministic RNG so AI and relaunches replay identically from a seed.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
