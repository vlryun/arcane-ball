// Procedural textures (drawn once on a canvas, cached): stone flagstones and wall blocks with
// grout, bevels, mottling and colour variation, plus matching normal and gloss maps; portal
// swirl, star field and banner cloth. No external image files are needed.
import * as pc from 'playcanvas';

const cache = new Map();
function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const smooth = (t) => t * t * (3 - 2 * t);
/** tileable value noise, period p cells */
function vnoise(x, y, p, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = smooth(x - xi), fy = smooth(y - yi);
  const h = (a, b) => hash(((a % p) + p) % p, ((b % p) + p) % p, seed);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fbm(u, v, base, oct, seed) { let s = 0, amp = 0.5, f = base; for (let o = 0; o < oct; o++) { s += amp * vnoise(u * f, v * f, f, seed + o); f *= 2; amp *= 0.5; } return s; }
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function tex(device, canvas, srgb, name) {
  const t = new pc.Texture(device, { name, width: canvas.width, height: canvas.height, format: srgb ? pc.PIXELFORMAT_SRGBA8 : pc.PIXELFORMAT_RGBA8, mipmaps: true, addressU: pc.ADDRESS_REPEAT, addressV: pc.ADDRESS_REPEAT, anisotropy: 8 });
  t.setSource(canvas);
  return t;
}
function canvasOf(N) { const c = document.createElement('canvas'); c.width = c.height = N; return c; }
function put(N, fn) { const c = canvasOf(N), ctx = c.getContext('2d'), img = ctx.createImageData(N, N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y * N + x) * 4; const [r, g, b, a = 255] = fn(x, y); img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = a; } ctx.putImageData(img, 0, 0); return c; }

/**
 * Stone surface. layout 'flag' = square flagstones (some split), 'block' = ashlar rows.
 * opts: base, varC (second colour), grout colour, cracks (glow vein strength), frost, gloss, seed
 */
function stoneMaps(device, key, o) {
  if (cache.has(key)) return cache.get(key);
  const N = 512, R = rng(o.seed ?? 7);
  const H = new Float32Array(N * N), ID = new Float32Array(N * N), V = new Float32Array(N * N);
  // tile rectangles in [0,1)²
  const rects = [];
  if (o.layout === 'block') {
    const rows = 4;
    for (let r = 0; r < rows; r++) { let x = R() * 0.3; const w0 = x; while (x < 1 + w0 - 0.01) { const w = 0.22 + R() * 0.2; rects.push([x, r / rows, Math.min(w, 1 + w0 - x), 1 / rows]); x += w; } }
  } else {
    const n = 4;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const r = R();
      if (r < 0.12) { rects.push([i / n, j / n, 0.5 / n, 1 / n], [(i + 0.5) / n, j / n, 0.5 / n, 1 / n]); }
      else if (r < 0.22) { rects.push([i / n, j / n, 1 / n, 0.5 / n], [i / n, (j + 0.5) / n, 1 / n, 0.5 / n]); }
      else rects.push([i / n, j / n, 1 / n, 1 / n]);
    }
  }
  const tileVal = rects.map(() => R());
  const grout = o.layout === 'block' ? 0.011 : 0.006, bevel = 0.03;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    let best = 0, id = 0;
    for (let k = 0; k < rects.length; k++) {
      const [rx, ry, rw, rh] = rects[k];
      let du = u - rx; if (du < 0) du += 1; if (du >= rw) continue;   // wraps horizontally
      const dv = v - ry; if (dv < 0 || dv >= rh) continue;
      const e = Math.min(du, rw - du, dv, rh - dv);
      best = e; id = k; break;
    }
    const n = fbm(u, v, 8, 4, 11);
    const edge = Math.max(0, Math.min(1, (best - grout) / bevel));
    const h = best < grout ? 0 : 0.55 + 0.45 * smooth(edge) + (n - 0.5) * 0.18 + (tileVal[id] - 0.5) * 0.08;
    H[y * N + x] = h; ID[y * N + x] = tileVal[id]; V[y * N + x] = n;
  }
  const base = hex(o.base), var2 = hex(o.varC ?? o.base), gr = hex(o.grout);
  const albedo = put(N, (x, y) => {
    const k = y * N + x, h = H[k], t = ID[k], n = V[k];
    if (h === 0) return gr;
    const m = fbm(x / N, y / N, 4, 3, 29);
    const mix = Math.min(1, Math.max(0, t * 0.8 + (m - 0.5) * 0.9));
    const shade = 0.86 + (n - 0.5) * 0.35 + (h - 0.8) * 0.25;
    return base.map((b, i) => Math.max(0, Math.min(255, (b + (var2[i] - b) * mix) * shade)));
  });
  // normal from height (Sobel), strength s
  const s = o.layout === 'block' ? 5 : 3.2;
  const at = (x, y) => H[((y + N) % N) * N + ((x + N) % N)];
  const normal = put(N, (x, y) => {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * s / 8, ny = dy * s / 8, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    return [(nx * 0.5 + 0.5) * 255, (ny * 0.5 + 0.5) * 255, (nz * 0.5 + 0.5) * 255];
  });
  const g0 = o.gloss ?? 0.35;
  const gloss = put(N, (x, y) => { const h = H[y * N + x]; const g = h === 0 ? 0.08 : g0 + (V[y * N + x] - 0.5) * 0.25; const q = Math.max(0, Math.min(1, g)) * 255; return [q, q, q]; });
  let emissive = null;
  if (o.cracks) { // glowing veins along noise ridges (RIFT), black elsewhere
    emissive = put(N, (x, y) => { const r = Math.abs(fbm(x / N, y / N, 3, 4, 53) - 0.5); const g = Math.max(0, 1 - r / 0.018); const q = Math.pow(g, 1.6) * 255 * o.cracks; return [q, q, q]; });
  }
  if (o.frost) { // pale crack lines over ice
    const ctx = albedo.getContext('2d'); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.2;
    for (let k = 0; k < 26; k++) { let x = R() * N, y = R() * N; ctx.beginPath(); ctx.moveTo(x, y); for (let q = 0; q < 6; q++) { x += (R() - 0.5) * 70; y += (R() - 0.5) * 70; ctx.lineTo(x, y); } ctx.stroke(); }
  }
  const out = { albedo: tex(device, albedo, true, key + ' albedo'), normal: tex(device, normal, false, key + ' normal'), gloss: tex(device, gloss, false, key + ' gloss'), emissive: emissive && tex(device, emissive, true, key + ' veins') };
  cache.set(key, out);
  return out;
}

export const STONE = {
  GRAND_HALL: { floor: { base: '#7C746A', varC: '#968A7A', grout: '#4A433C', gloss: 0.34 }, wall: { base: '#7C7368', varC: '#90867A', grout: '#3A342E' }, out: { base: '#3F3A37', varC: '#4A4440', grout: '#201D1B' } },
  RIFT: { floor: { base: '#6E6680', varC: '#7E7590', grout: '#2A2238', gloss: 0.3, cracks: 1 }, wall: { base: '#5E5670', varC: '#6C6480', grout: '#231C30' }, out: { base: '#2E283A', varC: '#383046', grout: '#161220' } },
  FROST: { floor: { base: '#B9D3E2', varC: '#D7E8F2', grout: '#6E8FA8', gloss: 0.78, frost: true }, wall: { base: '#8DA4B8', varC: '#A9BDCC', grout: '#4E6476' }, out: { base: '#4A5C70', varC: '#56697E', grout: '#2A3646' } },
  VOID: { floor: { base: '#4C465C', varC: '#5A5368', grout: '#1A1624', gloss: 0.4 }, wall: { base: '#3E3850', varC: '#4A445C', grout: '#151220' }, out: { base: '#1E1A28', varC: '#262232', grout: '#0C0A12' } },
  CRYSTAL: { floor: { base: '#7E868C', varC: '#8E979C', grout: '#3A4048', gloss: 0.45 }, wall: { base: '#6A737A', varC: '#7A838A', grout: '#30363E' }, out: { base: '#343A44', varC: '#3E4450', grout: '#1A1E26' } },
};

export function stoneSet(device, theme, part) {
  const o = (STONE[theme] ?? STONE.GRAND_HALL)[part];
  return stoneMaps(device, `${theme}/${part}`, { ...o, layout: part === 'wall' ? 'block' : 'flag', seed: part === 'floor' ? 7 : part === 'wall' ? 13 : 21 });
}

/** soft swirling energy (greyscale), used as emissive + opacity map for goal portals */
export function swirl(device) {
  if (cache.has('swirl')) return cache.get('swirl');
  const N = 256;
  const c = put(N, (x, y) => {
    const u = x / N, v = y / N;
    const w = fbm(u + fbm(u, v, 3, 3, 5) * 0.6, v * 1.0, 4, 4, 9);
    const band = Math.pow(Math.max(0, Math.sin((v * 2 + w * 1.6) * Math.PI * 2) * 0.5 + 0.5), 2);
    const q = Math.min(255, (0.35 + band * 0.45 + (w - 0.5) * 0.5) * 255);
    return [q, q, q];
  });
  const t = tex(device, c, false, 'swirl'); cache.set('swirl', t); return t;
}

/** star field on black (VOID backdrop) */
export function stars(device) {
  if (cache.has('stars')) return cache.get('stars');
  const N = 512, c = canvasOf(N), ctx = c.getContext('2d'), R = rng(91);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, N, N);
  for (let k = 0; k < 3; k++) { const g = ctx.createRadialGradient(R() * N, R() * N, 0, R() * N, R() * N, 180); g.addColorStop(0, k % 2 ? 'rgba(90,50,150,0.35)' : 'rgba(40,70,150,0.3)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, N, N); }
  for (let k = 0; k < 900; k++) { const b = R(); ctx.fillStyle = `rgba(${200 + b * 55},${200 + b * 40},255,${0.3 + b * 0.7})`; const s = b > 0.97 ? 2 : 1; ctx.fillRect(R() * N, R() * N, s, s); }
  const t = tex(device, c, true, 'stars'); cache.set('stars', t); return t;
}

/** banner cloth: base colour, gold border and a simple diamond emblem */
export function banner(device, color) {
  const key = 'banner' + color; if (cache.has(key)) return cache.get(key);
  const W = 128, Hh = 256, c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color; ctx.fillRect(0, 0, W, Hh);
  const g = ctx.createLinearGradient(0, 0, W, 0); g.addColorStop(0, 'rgba(0,0,0,0.35)'); g.addColorStop(0.5, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(0,0,0,0.35)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, Hh);
  ctx.strokeStyle = '#C9A962'; ctx.lineWidth = 6; ctx.strokeRect(10, 6, W - 20, Hh - 40);
  ctx.fillStyle = '#C9A962'; ctx.beginPath(); ctx.moveTo(W / 2, 70); ctx.lineTo(W / 2 + 30, 115); ctx.lineTo(W / 2, 160); ctx.lineTo(W / 2 - 30, 115); ctx.closePath(); ctx.fill();
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(W / 2, 115, 12, 0, Math.PI * 2); ctx.fill();
  // swallow-tail cut at the bottom (alpha)
  ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.moveTo(0, Hh); ctx.lineTo(W / 2, Hh - 34); ctx.lineTo(W, Hh); ctx.closePath(); ctx.fill();
  const t = tex(device, c, true, key); cache.set(key, t); return t;
}
