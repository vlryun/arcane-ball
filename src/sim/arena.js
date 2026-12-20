// Arena geometry for every mode, as a convex polygon whose goal edges belong to seats.
// DUEL: rectangle, goals on the two short walls. TRINITY: equilateral triangle, CHAOS: square,
// one goal in the middle of every edge. Movement zones are identical by construction
// (rule: symmetric and fair): DUEL halves, otherwise the triangle centre → edge ends.
// Sim plane: x right, y toward the camera (rendered as world z).
import { v, add, sub, scale, dot, len, norm } from './vec.js';

export const MODES = { DUEL: 2, TRINITY: 3, CHAOS: 4 };

function edge(a, b, centre) {
  const t = norm(sub(b, a));
  let n = v(-t.y, t.x);
  const mid = scale(add(a, b), 0.5);
  if (dot(n, sub(centre, mid)) < 0) n = scale(n, -1); // inward
  return { a, b, mid, t, n, len: len(sub(b, a)), seat: null };
}
const plane = (n, pt, off = 0) => ({ n, d: dot(n, pt) + off }); // inside: dot(n, p) >= d

export function buildArena(mode, cfg) {
  const C = cfg.arena[mode];
  if (!C) throw new Error('Unknown mode ' + mode);
  const centre = v();
  let verts, seatEdges, zones;
  if (mode === 'DUEL') {
    const hl = C.halfLength, hw = C.halfWidth;
    verts = [v(-hl, -hw), v(hl, -hw), v(hl, hw), v(-hl, hw)];
    seatEdges = [3, 1]; // seat 0 = left goal, seat 1 = right goal
  } else {
    const n = MODES[mode];
    const R = C.apothem / Math.cos(Math.PI / n);
    // one edge horizontal at the bottom (nearest the camera); vertices counter-clockwise on screen
    const start = Math.PI / 2 + Math.PI / n;
    verts = Array.from({ length: n }, (_, k) => {
      const a = start + (k * 2 * Math.PI) / n;
      return v(R * Math.cos(a), R * Math.sin(a));
    });
    // edge k joins verts[k] → verts[k+1]; edge n-1 is the bottom one (seat 0 = YOU),
    // then seats go clockwise on screen: left, (top,) right
    seatEdges = Array.from({ length: n }, (_, s) => (n - 1 + s) % n);
  }
  const edges = verts.map((a, k) => edge(a, verts[(k + 1) % verts.length], centre));
  seatEdges.forEach((e, s) => { edges[e].seat = s; });

  const gap = C.centerGap / 2;
  if (mode === 'DUEL') {
    const hl = C.halfLength, hw = C.halfWidth;
    zones = [-1, 1].map((s) => ({ planes: [plane(v(0, 1), v(0, -hw)), plane(v(0, -1), v(0, hw)),
      s < 0 ? plane(v(1, 0), v(-hl, 0)) : plane(v(-1, 0), v(hl, 0)),
      s < 0 ? plane(v(-1, 0), v(-gap * 2, 0)) : plane(v(1, 0), v(gap * 2, 0))] }));
  } else {
    zones = seatEdges.map((ei) => {
      const e = edges[ei];
      const planes = [plane(e.n, e.a)];
      for (const vtx of [e.a, e.b]) { // the two lines centre → edge ends, each pulled in by half the gap
        let n = norm(v(-(vtx.y - centre.y), vtx.x - centre.x));
        if (dot(n, sub(e.mid, centre)) < 0) n = scale(n, -1);
        planes.push(plane(n, centre, gap));
      }
      return { planes };
    });
  }
  for (const z of zones) z.poly = clipPoly(verts, z.planes); // for drawing

  const goals = seatEdges.map((ei) => edges[ei]);
  const apothem = mode === 'DUEL' ? C.halfLength : C.apothem;
  for (const [s, z] of zones.entries()) {
    const g = goals[s];
    z.center = add(g.mid, scale(g.n, (apothem - C.centerGap) / 2));
  }
  const xs = verts.map((p) => p.x), ys = verts.map((p) => p.y);
  return {
    mode, seats: seatEdges.length, verts, edges, goals, zones, centre,
    goalHalfWidth: C.goalHalfWidth, postRadius: C.postRadius, centerGap: C.centerGap,
    bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) },
    // DUEL measurements kept for code and tests that still speak in them
    halfLength: C.halfLength, halfWidth: C.halfWidth,
    // lines that separate the zones (drawn as gold lines)
    dividers: mode === 'DUEL'
      ? [[v(0, -C.halfWidth), v(0, C.halfWidth)]]
      : verts.map((p) => [centre, p]),
  };
}

function clipPoly(poly, planes) {
  let out = poly;
  for (const pl of planes) {
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const p = src[i], q = src[(i + 1) % src.length];
      const sp = dot(pl.n, p) - pl.d, sq = dot(pl.n, q) - pl.d;
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) out.push(add(p, scale(sub(q, p), sp / (sp - sq))));
    }
  }
  return out;
}

/** Zone helpers. `r` shrinks the zone (e.g. a player's radius). */
export function zoneOf(A, seat, r = 0) {
  const z = A.zones[seat];
  const planes = z.planes.map((p) => ({ n: p.n, d: p.d + r }));
  return {
    planes, center: z.center,
    contains: (pt) => planes.every((p) => dot(p.n, pt) >= p.d - 1e-9),
    clamp: (pt) => clampToPlanes(pt, planes),
  };
}
export const zoneCenter = (A, seat) => A.zones[seat].center;

/** Nearest point inside a convex set of half-planes (exact: an edge or a corner of it). */
export function clampToPlanes(pt, planes) {
  const ok = (q) => planes.every((pl) => dot(pl.n, q) >= pl.d - 1e-9);
  if (ok(pt)) return v(pt.x, pt.y);
  let best = null, bestD = Infinity;
  const consider = (q) => { if (!q || !ok(q)) return; const d = len(sub(q, pt)); if (d < bestD) { bestD = d; best = q; } };
  for (const pl of planes) consider(add(pt, scale(pl.n, pl.d - dot(pl.n, pt))));
  for (let i = 0; i < planes.length; i++) for (let j = i + 1; j < planes.length; j++) {
    const a = planes[i], b = planes[j];
    const det = a.n.x * b.n.y - a.n.y * b.n.x;
    if (Math.abs(det) < 1e-12) continue;
    consider(v((a.d * b.n.y - b.d * a.n.y) / det, (a.n.x * b.d - b.n.x * a.d) / det));
  }
  return best ?? v(pt.x, pt.y);
}

/** Inside the arena walls with a margin (goal pockets excluded). */
export const insideArena = (A, pt, margin = 0) => A.edges.every((e) => dot(sub(pt, e.a), e.n) >= margin);
export const clampToArena = (A, pt, margin = 0) => clampToPlanes(pt, A.edges.map((e) => plane(e.n, e.a, margin)));

/** Position of a point in a goal's frame: depth = distance inside the goal line, lat = along it. */
export const goalFrame = (g, pt) => ({ depth: dot(sub(pt, g.mid), g.n), lat: dot(sub(pt, g.mid), g.t) });

export const THEMES = ['GRAND_HALL', 'RIFT', 'FROST', 'VOID', 'CRYSTAL'];

/** Fixed gimmick layout for a theme on an arena (positions in the sim plane). */
export function buildHazards(theme, A, cfg) {
  const T = cfg.arenas[theme] ?? {};
  const h = { theme };
  const dirs = A.mode === 'DUEL' ? [v(0, -1), v(0, 1)] : A.verts.map((q) => norm(sub(q, A.centre)));
  if (theme === 'RIFT') {
    const d = T.distance[A.mode];
    const pos = dirs.map((u) => add(A.centre, scale(u, d)));
    const n = pos.length;
    // DUEL / CHAOS: opposite portals are linked both ways; TRINITY: each leads to the next
    const exit = pos.map((_, i) => (n === 3 ? (i + 1) % 3 : (i + n / 2) % n));
    h.portals = pos.map((p, i) => ({ pos: p, exit: exit[i] }));
    h.portalRadius = T.portalRadius;
  }
  if (theme === 'VOID') h.well = { pos: A.centre, radius: T.radius, strength: T.strength };
  if (theme === 'CRYSTAL') {
    const n = A.seats;
    h.crystals = { n, orbit: T.orbit[A.mode], radius: T.radius, e: T.restitution, w: T.speedDeg * Math.PI / 180,
      phase: Math.atan2(dirs[0].y, dirs[0].x) };
  }
  if (theme === 'FROST') h.orbDrag = T.orbDrag;
  return h;
}

/** Crystal positions and velocities at match time t. */
export function crystalState(h, centre, t) {
  const C = h.crystals, out = [];
  for (let k = 0; k < C.n; k++) {
    const a = C.phase + Math.PI / C.n + C.w * t + (k * 2 * Math.PI) / C.n; // start between the dividers
    out.push({ pos: v(centre.x + Math.cos(a) * C.orbit, centre.y + Math.sin(a) * C.orbit), vel: v(-Math.sin(a) * C.orbit * C.w, Math.cos(a) * C.orbit * C.w) });
  }
  return out;
}
