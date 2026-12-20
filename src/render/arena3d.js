// Stylized 3D arena: textured stone floor with gold inlays, stone plinth + balustrade walls,
// corner pillars with lamps, portal goals, and a different surrounding space per arena theme.
// Visual only: every piece sits on or outside the simulation's walls; nothing here collides.
// Static parts are merged per material (few draw calls); only lamps, portals and props animate.
import * as pc from 'playcanvas';
import { box, lathe, ring, poly, quad, sphere, torus, faceted, xf, xfm, merge, batcher, meshEntity } from './geo.js';
import { pbr, col } from './mats.js';
import { stoneSet, swirl, stars, banner } from './textures.js';

const TAU = Math.PI * 2;
// per-theme look of everything that is not stone texture
export const LOOK = {
  GRAND_HALL: { gold: '#D4B87A', lamp: '#FFB060', lampLight: '#FFB46A', banner: '#7A1E2A', sky: '#0B1024', fog: '#141A30', key: '#FFE2B8', fill: '#5D74C9', amb: 'warm' },
  RIFT: { gold: '#C9A9F0', lamp: '#B98CFF', lampLight: '#A07AFF', banner: '#3E2366', sky: '#0D0820', fog: '#1A1030', key: '#F0D8FF', fill: '#6A4FD0', amb: 'violet', accent: '#A78BFA', accent2: '#6FD3E8' },
  FROST: { gold: '#CFE4F2', lamp: '#8FDBFF', lampLight: '#7FC8FF', banner: '#24466E', sky: '#0A1628', fog: '#1C2C44', key: '#E6F2FF', fill: '#6F9BE0', amb: 'cold' },
  VOID: { gold: '#B6A6E6', lamp: '#9A6BFF', lampLight: '#8A5CFF', banner: '#20163A', sky: '#04030A', fog: '#06040E', key: '#E4DDFF', fill: '#4E3FA8', amb: 'void', accent: '#A78BFA' },
  CRYSTAL: { gold: '#BFD6E6', lamp: '#7FE0F0', lampLight: '#6FD0F0', banner: '#283C5A', sky: '#080E1E', fog: '#10182C', key: '#E8F4FF', fill: '#5A7AE0', amb: 'crystal', accent: '#7FE0F0', accent2: '#B38CFF' },
};

/** matrix for a frame at sim point `o` whose local +x points along sim direction `d` */
function frame(o, d) {
  const th = Math.atan2(-d.y, d.x) * 180 / Math.PI;
  const m = new pc.Mat4().setTRS(new pc.Vec3(o.x, 0, o.y), new pc.Quat().setFromEulerAngles(0, th, 0), pc.Vec3.ONE);
  return { m, put: (g, pos = [0, 0, 0], rot = [0, 0, 0], s = 1) => xfm(xf(g, pos, rot, s), m) };
}
/** half disc in the local YZ plane, rising to +y (arched top of a portal) */
function halfDisc(r, seg) {
  const g = { p: [0, 0, 0], n: [1, 0, 0], uv: [0.5, 0], i: [] };
  for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI; g.p.push(0, Math.sin(a) * r, Math.cos(a) * r); g.n.push(1, 0, 0); g.uv.push(0.5 + Math.cos(a) / 2, Math.sin(a)); }
  for (let k = 1; k <= seg; k++) g.i.push(0, k, k + 1);
  return g;
}
function seeded(s) { let a = s >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function buildArena3D({ app, root, match, seatColors, theme }) {
  const dev = app.graphicsDevice;
  const A = match.arena, gh = A.goalHalfWidth;
  const L = LOOK[theme] ?? LOOK.GRAND_HALL;
  const R = seeded(theme.length * 977 + A.seats);
  const anim = [];          // { update(dt, t) }
  const lights = [];

  // ---------- materials (one per look, shared by all merged parts)
  const fS = stoneSet(dev, theme, 'floor'), wS = stoneSet(dev, theme, 'wall'), oS = stoneSet(dev, theme, 'out');
  const floorM = pbr({ map: fS.albedo, normal: fS.normal, glossMap: fS.glossMap ?? fS.gloss, gloss: theme === 'FROST' ? 0.9 : 0.6, bump: 0.9, emissive: fS.emissive ? L.accent : null, emissiveMap: fS.emissive, glow: 0.75 });
  const wallM = pbr({ map: wS.albedo, normal: wS.normal, glossMap: wS.gloss, gloss: 0.5, bump: 1 });
  const trimM = pbr({ map: wS.albedo, normal: wS.normal, glossMap: wS.gloss, gloss: 0.5, color: '#C8C2BA' });
  const outM = pbr({ map: oS.albedo, normal: oS.normal, glossMap: oS.gloss, gloss: 0.4 });
  const darkM = pbr({ map: oS.albedo, normal: oS.normal, color: '#8A8696', gloss: 0.3 });
  const goldM = pbr({ color: L.gold, metal: 0.9, gloss: 0.62, emissive: L.gold, glow: 0.12 });
  const inlayM = pbr({ color: L.gold, metal: 0.85, gloss: 0.7, emissive: L.gold, glow: 0.22 });
  const flameM = pbr({ color: L.lamp, emissive: L.lamp, glow: 3.2, unlit: true });
  for (const m of [floorM, wallM, trimM, outM]) { /* textures carry world-scale UVs already */ m.update(); }
  [floorM].forEach((m) => { m.diffuseMapTiling = m.normalMapTiling = m.glossMapTiling = new pc.Vec2(1, 1); if (m.emissiveMap) m.emissiveMapTiling = new pc.Vec2(1, 1); m.update(); });

  const B = batcher(dev, root, 'Arena Static');
  const camFacing = (o) => o.y > 0.5;   // outward direction points toward the camera (+sim y)

  // ---------- floor + apron
  B.add(poly(A.verts, 6), floorM, false);
  const offsetPoly = (d) => A.verts.map((v, k) => {
    const n0 = A.edges[(k + A.edges.length - 1) % A.edges.length].n, n1 = A.edges[k].n;
    const ox = -(n0.x + n1.x), oy = -(n0.y + n1.y), s = d / (1 + n0.x * n1.x + n0.y * n1.y);
    return { x: v.x + ox * s, y: v.y + oy * s };
  });
  const apron = offsetPoly(theme === 'VOID' ? 3.2 : 4.4);
  B.add(poly(apron, 6, -0.03), outM, false);

  // ---------- gold inlays (thin, low contrast, never across the orb's path as solid shapes)
  const inlay = (g) => B.add(g, inlayM, false);
  inlay(xf(ring(1.5, 1.6, { seg: 72 }), [A.centre.x, 0.004, A.centre.y]));
  inlay(xf(ring(0, 0.2, { seg: 24 }), [A.centre.x, 0.004, A.centre.y]));
  for (const [p0, p1] of A.dividers) {
    const dx = p1.x - p0.x, dy = p1.y - p0.y, len = Math.hypot(dx, dy);
    const F = frame({ x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }, { x: dx / len, y: dy / len });
    inlay(F.put(box(len, 0.004, 0.06), [0, 0.004, 0]));
  }
  for (const ed of A.edges) { // border line 0.25 inside each edge, broken at goal mouths
    const F = frame(ed.mid, { x: -ed.n.x, y: -ed.n.y });
    const segs = ed.seat === null ? [[-ed.len / 2 + 0.25, ed.len / 2 - 0.25]] : [[-ed.len / 2 + 0.25, -gh - 0.9], [gh + 0.9, ed.len / 2 - 0.25]];
    for (const [s0, s1] of segs) inlay(F.put(box(0.05, 0.004, s1 - s0), [-0.25, 0.004, (s0 + s1) / 2]));
    if (ed.seat !== null) { // goal crease: half ring in front of the goal
      const th = Math.atan2(ed.n.y, ed.n.x);
      inlay(xf(ring(gh + 0.85, gh + 0.92, { seg: 48, arc: Math.PI, start: -th - Math.PI / 2 }), [ed.mid.x, 0.004, ed.mid.y]));
    }
  }
  // owner tint per movement zone
  const zoneTint = {};
  for (const p of match.players) zoneTint[p.seat] = meshEntity(dev, root, xf(poly(A.zones[p.seat].poly, 1), [0, 0.003, 0]), pbr({ color: seatColors[p.id], emissive: seatColors[p.id], glow: 0.25, opacity: 0.06, unlit: true }), 'Zone Tint', { shadows: false });

  // ---------- walls: stone plinth + coping + balustrade (low on the camera side, keeps the field visible)
  const wallT = 0.55;
  const baluster = lathe([[0.07, 0], [0.09, 0.02], [0.06, 0.06], [0.1, 0.18], [0.1, 0.24], [0.045, 0.38], [0.07, 0.43], [0.07, 0.45]], { seg: 10 });
  A.edges.forEach((ed, k) => {
    const o = { x: -ed.n.x, y: -ed.n.y }, F = frame(ed.mid, o);
    const prev = A.edges[(k + A.edges.length - 1) % A.edges.length];
    const ext = wallT / Math.tan(Math.acos(Math.max(-1, Math.min(1, -(prev.t.x * ed.t.x + prev.t.y * ed.t.y)))) / 2);
    const half = ed.len / 2 + ext;
    const segs = ed.seat === null ? [[-half, half]] : [[-half, -gh - 0.62], [gh + 0.62, half]];
    const low = camFacing(o);
    const plH = low ? 0.55 : 0.5;
    for (const [s0, s1] of segs) {
      const len = s1 - s0, c = (s0 + s1) / 2;
      B.add(F.put(box(wallT, plH, len, 3), [wallT / 2, plH / 2, c]), wallM);
      B.add(F.put(box(wallT + 0.12, 0.09, len + 0.02, 3), [wallT / 2, plH + 0.045, c]), trimM);
      B.add(F.put(box(0.04, 0.03, len), [0.01, plH - 0.04, c]), goldM, false); // thin gold band on the inner face top
      if (low) continue;
      const nB = Math.floor((len - 0.4) / 0.3);
      for (let b = 0; b <= nB; b++) B.add(F.put(baluster, [wallT / 2, plH + 0.09, s0 + 0.2 + (b * (len - 0.4)) / nB]), trimM);
      B.add(F.put(box(0.36, 0.09, len), [wallT / 2, plH + 0.09 + 0.45 + 0.045, c]), trimM);
    }
    // pilasters along long walls (break the balustrade rhythm)
    if (!low && ed.len > 9) for (const s of [-ed.len / 4, ed.len / 4]) {
      if (ed.seat !== null && Math.abs(s) < gh + 1.2) continue;
      B.add(F.put(box(0.7, 1.35, 0.7, 3), [wallT / 2, 0.675, s]), wallM);
      B.add(F.put(box(0.82, 0.12, 0.82, 3), [wallT / 2, 1.41, s]), trimM);
      lampOn(F, [wallT / 2, 1.47, s], 'small');
    }
  });

  // ---------- corner pillars with a themed lamp on top
  A.verts.forEach((v, k) => {
    const e1 = A.edges[k], e0 = A.edges[(k + A.edges.length - 1) % A.edges.length];
    const ox = -(e0.n.x + e1.n.x), oy = -(e0.n.y + e1.n.y), l = Math.hypot(ox, oy);
    const o = { x: ox / l, y: oy / l };
    const q = { x: v.x + o.x * 0.62, y: v.y + o.y * 0.62 };
    const F = frame(q, o);
    const low = o.y > 0.55;
    const H = low ? 1.25 : 2.3;
    B.add(F.put(box(1.1, 0.3, 1.1, 3), [0, 0.15, 0]), wallM);
    B.add(F.put(box(0.82, H - 0.5, 0.82, 3), [0, 0.3 + (H - 0.5) / 2, 0]), wallM);
    B.add(F.put(box(1.0, 0.2, 1.0, 3), [0, H - 0.1, 0]), trimM);
    B.add(F.put(box(0.86, 0.05, 0.86), [0, H - 0.22, 0]), goldM, false);
    lampOn(F, [0, H, 0], low ? 'small' : 'big');
  });

  function lampOn(F, pos, size) {
    const big = size === 'big', s = big ? 1 : 0.6;
    const at = xfm(xf({ p: [0, 0, 0], n: [0, 1, 0], uv: [0, 0], i: [] }, pos), F.m).p;
    const P = { x: at[0], y: at[1], z: at[2] };
    if (theme === 'CRYSTAL' || theme === 'RIFT') { // floating crystal
      const c = meshEntity(dev, root, faceted(lathe([[0, 0], [0.16 * s, 0.22 * s], [0.12 * s, 0.6 * s], [0, 0.82 * s]], { seg: 6 })), pbr({ color: L.lamp, emissive: L.lamp, glow: 1.8, gloss: 0.9 }), 'Lamp Crystal', { shadows: false });
      c.setLocalPosition(P.x, P.y + 0.25 * s, P.z);
      anim.push({ update: (dt, t) => { c.setLocalPosition(P.x, P.y + 0.25 * s + Math.sin(t * 1.6 + P.x) * 0.06, P.z); c.rotateLocal(0, 40 * dt, 0); } });
    } else { // brazier / candle
      B.add(xf(lathe([[0, 0], [0.12 * s, 0], [0.08 * s, 0.1 * s], [0.1 * s, 0.22 * s], [0.26 * s, 0.32 * s], [0.28 * s, 0.36 * s], [0.2 * s, 0.34 * s]], { seg: 16 }), [P.x, P.y, P.z]), goldM);
      const fl = meshEntity(dev, root, merge([lathe([[0.16 * s, 0], [0.18 * s, 0.08 * s], [0.08 * s, 0.3 * s], [0, 0.5 * s]], { seg: 12 }), xf(sphere(0.12 * s, 12), [0, 0.06 * s, 0])]), flameM, 'Flame', { shadows: false });
      fl.setLocalPosition(P.x, P.y + 0.3 * s, P.z);
      const ph = R() * 10;
      anim.push({ update: (dt, t) => { const f = 1 + Math.sin(t * 13 + ph) * 0.08 + Math.sin(t * 7.3 + ph) * 0.06; fl.setLocalScale(1, f, 1); } });
    }
    if (big) {
      const li = new pc.Entity('Lamp Light');
      li.addComponent('light', { type: 'omni', color: col(L.lampLight), intensity: 1.3, range: 8, castShadows: false });
      li.setLocalPosition(P.x, P.y + 0.7, P.z); root.addChild(li); lights.push(li);
      const ph = R() * 10;
      anim.push({ update: (dt, t) => { li.light.intensity = 1.3 + Math.sin(t * 9 + ph) * 0.08 + Math.sin(t * 23 + ph) * 0.05; } });
    }
  }

  // ---------- goals: stone gate with a gold-runed arch and a swirling portal in the owner's colour
  const goalFx = {};
  const swirlT = swirl(dev);
  const keyGem = faceted(sphere(0.2, 4));
  for (const p of match.players) {
    const g = A.goals[p.seat], c = seatColors[p.id], o = { x: -g.n.x, y: -g.n.y };
    const F = frame(g.mid, o), low = camFacing(o);
    const depth = 1.1, postH = low ? 0.95 : 1.55, archR = gh + 0.42;
    const local = [];
    // pocket: floor, back and side walls
    B.add(F.put(box(depth + 0.2, 0.06, gh * 2 + 0.6, 3), [depth / 2 + 0.1, -0.03, 0]), darkM, false);
    const wallH = low ? 0.55 : 0.95;
    B.add(F.put(box(0.3, wallH, gh * 2 + 0.9, 3), [depth + 0.15, wallH / 2, 0]), wallM);
    for (const t of [-1, 1]) B.add(F.put(box(depth + 0.3, wallH, 0.3, 3), [depth / 2 + 0.15, wallH / 2, t * (gh + 0.3)]), wallM);
    B.add(F.put(box(0.42, 0.08, gh * 2 + 1.0, 3), [depth + 0.15, wallH + 0.04, 0]), trimM);
    // gate pillars just outside the posts, slim posts on the rule's post positions
    for (const t of [-1, 1]) {
      B.add(F.put(lathe([[0.15, 0], [0.15, 0.08], [0.12, 0.12], [0.12, postH - 0.14], [0.16, postH - 0.08], [0.16, postH]], { seg: 16 }), [0, 0, t * gh]), trimM);
      B.add(F.put(box(0.6, postH + 0.15, 0.55, 3), [0.42, (postH + 0.15) / 2, t * (gh + 0.42)]), wallM);
      B.add(F.put(box(0.7, 0.12, 0.65, 3), [0.42, postH + 0.21, t * (gh + 0.42)]), trimM);
    }
    const glow = pbr({ color: c, emissive: c, glow: 1.6, gloss: 0.8 });
    // rune rings on the slim posts
    if (!low) { // arch: square-section stone ring over the gate with a runed inner band and keystone gem
      const stoneArch = xf(torus(archR, 0.24, { arc: 180, seg: 28, sides: 4 }), [0.42, postH + 0.27, 0], [0, 90, 90]);
      B.add(F.put(stoneArch), wallM);
      local.push([xf(torus(archR - 0.25, 0.04, { arc: 180, seg: 40, sides: 6 }), [0, 0, 0], [0, 90, 90]), [0.3, postH + 0.27, 0]]);
      local.push([keyGem, [0.25, postH + 0.27 + archR, 0]]);
    } else {
      local.push([xf(box(0.08, 0.08, gh * 2 + 0.6), [0, 0, 0]), [0.2, postH + 0.27, 0]]);
      local.push([keyGem, [0.42, postH + 0.5, 0]]);
    }
    const glowEnt = meshEntity(dev, root, merge(local.map(([gg, pos]) => F.put(gg, pos))), glow, 'Goal Glow', { shadows: false });
    // portal surface across the mouth (+ arched top), and a glowing pool on the pocket floor
    const pm = pbr({ color: '#000000', emissive: c, emissiveMap: swirlT, glow: 1.1, opacity: 0.42, opacityMap: swirlT, additive: true, twoSided: true, unlit: true });
    const surfH = low ? 0.9 : postH;
    const surf = [F.put(quad(gh * 2, surfH), [0.1, surfH / 2, 0], [0, 90, 0])];
    if (!low) surf.push(F.put(halfDisc(gh, 24), [0.1, surfH, 0]));
    const surfEnt = meshEntity(dev, root, merge(surf), pm, 'Goal Portal', { shadows: false, receive: false });
    const poolM = pbr({ color: '#000000', emissive: c, emissiveMap: swirlT, glow: 1.1, opacity: 0.6, opacityMap: swirlT, additive: true, unlit: true });
    const pool = meshEntity(dev, root, F.put(box(depth, 0.002, gh * 2), [depth / 2, 0.005, 0]), poolM, 'Goal Pool', { shadows: false, receive: false });
    const li = new pc.Entity('Goal Light');
    li.addComponent('light', { type: 'omni', color: col(c), intensity: 1.8, range: 6.5, castShadows: false });
    const lp = F.put({ p: [0, 0, 0], n: [0, 1, 0], uv: [0, 0], i: [] }, [0.4, 1.1, 0]).p;
    li.setLocalPosition(lp[0], lp[1], lp[2]); root.addChild(li);
    // seal (rule: an eliminated participant's goal becomes a wall)
    const sealM = pbr({ map: wS.albedo, normal: wS.normal, color: '#9A93A8', gloss: 0.4 });
    const seal = meshEntity(dev, root, F.put(box(0.32, 0.95, gh * 2, 3), [0.16, 0.475, 0]), sealM, 'Goal Seal');
    seal.enabled = false;
    const fx = { seat: p.seat, color: c, glow, pm, poolM, surf: surfEnt, pool, glowEnt, light: li, seal, t: 0, g, sealT: 0 };
    goalFx[p.seat] = fx;
  }

  // ---------- surroundings per theme
  const exterior = { GRAND_HALL: hall, RIFT: rift, FROST: frost, VOID: voidSpace, CRYSTAL: cavern }[theme] ?? hall;
  exterior();

  function standsAndCrowd({ snow = false, crowd = true } = {}) {
    const people = [pbr({ color: '#5A3A44', gloss: 0.3 }), pbr({ color: '#3C4A66', gloss: 0.3 }), pbr({ color: '#6A5A3E', gloss: 0.3 }), pbr({ color: '#4A3A5E', gloss: 0.3 })];
    const skin = pbr({ color: '#C9A48A', gloss: 0.3 });
    const snowM = pbr({ color: '#E8F2FA', gloss: 0.5 });
    const fig = { body: xf(lathe([[0.2, 0], [0.22, 0.25], [0.16, 0.5], [0.05, 0.56]], { seg: 8 }), [0, 0, 0]), head: xf(sphere(0.13, 8), [0, 0.66, 0]) };
    A.edges.forEach((ed) => {
      const o = { x: -ed.n.x, y: -ed.n.y };
      if (camFacing(o) || o.y > 0.2) return; // nothing tall between the camera and the field
      const F = frame(ed.mid, o);
      const len = ed.len + 6;
      for (let tier = 0; tier < 5; tier++) {
        const x = 4.6 + tier * 0.9, h = 0.35 + tier * 0.55;
        B.add(F.put(box(0.9, h, len + tier * 1.6, 3), [x, h / 2, 0]), outM);
        if (snow) B.add(F.put(box(0.92, 0.06, len + tier * 1.6), [x, h + 0.03, 0]), snowM, false);
        if (!crowd) continue;
        const n = Math.floor((len + tier * 1.6) / 0.62);
        for (let q = 0; q < n; q++) {
          if (R() < 0.22) continue;
          const s = -(len + tier * 1.6) / 2 + (q + 0.5) * ((len + tier * 1.6) / n) + (R() - 0.5) * 0.15;
          const sc = 0.85 + R() * 0.3;
          B.add(F.put(fig.body, [x - 0.05, h, s], [0, R() * 40 - 20, 0], sc), people[(q * 7 + tier) % 4]);
          B.add(F.put(fig.head, [x - 0.05, h, s], [0, 0, 0], sc), skin);
        }
      }
    });
  }
  function castleWall({ towerRoof = '#2A2A38', windows = '#FFB060', bannerColor = L.banner } = {}) {
    const roofM = pbr({ color: towerRoof, gloss: 0.3 });
    const winM = pbr({ color: windows, emissive: windows, glow: 1.4, unlit: true });
    const banT = banner(dev, bannerColor);
    const banM = pbr({ map: banT, opacityMap: banT, opacity: 1, twoSided: true, gloss: 0.15 });
    banM.opacityMapChannel = 'a'; banM.alphaTest = 0.5; banM.blendType = pc.BLEND_NONE; banM.depthWrite = true; banM.update();
    A.edges.forEach((ed) => {
      const o = { x: -ed.n.x, y: -ed.n.y };
      if (o.y > 0.2) return;
      const F = frame(ed.mid, o), len = ed.len + 18, x = 9.8;
      B.add(F.put(box(1.2, 6.5, len, 3), [x, 3.25, 0]), darkM);
      for (let s = -len / 2 + 0.6; s < len / 2; s += 1.3) B.add(F.put(box(1.2, 0.7, 0.65, 3), [x, 6.85, s]), darkM); // crenellations
      for (let s = -len / 2 + 2.5; s < len / 2 - 2; s += 3.6) {
        B.add(F.put(box(0.2, 2.2, 1.3), [x - 0.55, 2.6, s]), pbr({ color: '#0C0A12' }), false); // arch recesses (dark)
        B.add(F.put(xf(torus(0.65, 0.1, { arc: 180, seg: 12, sides: 4 }), [0, 0, 0], [0, 90, 90]), [x - 0.62, 3.7, s]), trimM);
        B.add(F.put(quad(1.1, 2.4), [x - 0.66, 5.2, s + 1.8], [0, -90, 0]), banM, false);
      }
    });
    // towers at the corners
    for (const v of offsetPoly(10.4)) {
      if (v.y > 3) continue;
      B.add(xf(lathe([[2.0, 0], [1.9, 8], [2.2, 8], [2.2, 8.6], [0, 8.6]], { seg: 16, uvScale: 1 / 3 }), [v.x, 0, v.y]), darkM);
      B.add(xf(lathe([[2.3, 0], [0, 3.4]], { seg: 16 }), [v.x, 8.6, v.y]), roofM);
      for (let w = 0; w < 4; w++) { const a = (w / 4) * TAU + 0.4; B.add(xf(box(0.3, 0.7, 0.3), [v.x + Math.cos(a) * 1.92, 5.5, v.y + Math.sin(a) * 1.92]), winM, false); }
    }
  }
  function ground(mat, r = 70, y = -0.06) { B.add(xf(ring(0, r, { seg: 48 }), [A.centre.x, y, A.centre.y]), mat, false); }

  function hall() {
    ground(darkM);
    standsAndCrowd();
    castleWall();
  }
  function rift() {
    ground(pbr({ map: oS.albedo, normal: oS.normal, emissive: L.accent, emissiveMap: stoneSet(dev, 'RIFT', 'floor').emissive, glow: 0.5, color: '#6A6080' }));
    const shardM = pbr({ map: oS.albedo, normal: oS.normal, color: '#7A70A0', gloss: 0.35 });
    const tearM = pbr({ color: '#000000', emissive: L.accent, emissiveMap: swirlT, glow: 2.2, opacity: 0.9, opacityMap: swirlT, additive: true, twoSided: true, unlit: true });
    // broken colonnade ring
    for (const v of offsetPoly(6.5).concat(A.edges.map((e) => ({ x: e.mid.x - e.n.x * 6.5, y: e.mid.y - e.n.y * 6.5 })))) {
      if (v.y > 4) continue;
      const h = 1.5 + R() * 3.5;
      B.add(xf(lathe([[0.55, 0], [0.55, 0.3], [0.42, 0.4], [0.42, h], [0.3, h + 0.2], [0, h + 0.25]], { seg: 12 }), [v.x, 0, v.y], [R() * 8 - 4, 0, R() * 8 - 4]), wallM);
    }
    // floating rock shards (slow bob), purple rift tears in the distance
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * TAU, d = 13 + R() * 6, x = A.centre.x + Math.cos(a) * d, z = A.centre.y + Math.sin(a) * d * 0.8 - 3;
      if (z > 6) continue;
      const g = faceted(xf(sphere(0.6 + R() * 0.9, 5), [0, 0, 0], [0, 0, 0], [1, 0.6 + R(), 1]));
      const e = meshEntity(dev, root, g, shardM, 'Shard', { shadows: false }); const y0 = 2 + R() * 4, ph = R() * 9;
      e.setLocalPosition(x, y0, z);
      anim.push({ update: (dt, t) => { e.setLocalPosition(x, y0 + Math.sin(t * 0.7 + ph) * 0.35, z); e.rotateLocal(0, 8 * dt, 0); } });
    }
    for (let k = 0; k < 5; k++) {
      const a = Math.PI * (1.1 + k * 0.2), d = 17;
      const e = meshEntity(dev, root, xf(quad(1.4, 7), [0, 0, 0], [0, -a * 180 / Math.PI + 90, 0]), tearM, 'Rift Tear', { shadows: false, receive: false });
      e.setLocalPosition(A.centre.x + Math.cos(a) * d, 4, A.centre.y + Math.sin(a) * d);
      const sc = e.getLocalScale().clone(); const ph = R() * 9;
      anim.push({ update: (dt, t) => { e.setLocalScale(sc.x * (1 + Math.sin(t * 2 + ph) * 0.15), sc.y, sc.z); } });
    }
    anim.push({ update: (dt, t) => { tearM.emissiveMapOffset = new pc.Vec2(0, -t * 0.15); tearM.opacityMapOffset = tearM.emissiveMapOffset; tearM.update(); } });
  }
  /** n points outside the arena, d0..d1 beyond the edges that face away from the camera */
  function outside(n, d0, d1, maxOy = 0.25) {
    const eds = A.edges.filter((e) => -e.n.y <= maxOy), pts = [];
    for (let k = 0; k < n; k++) {
      const ed = eds[k % eds.length], d = d0 + R() * (d1 - d0), s = (R() - 0.5) * (ed.len + d * 1.6);
      pts.push({ x: ed.mid.x - ed.n.x * d + ed.t.x * s, y: ed.mid.y - ed.n.y * d + ed.t.y * s });
    }
    return pts;
  }
  function frost() {
    ground(pbr({ color: '#6E8198', gloss: 0.4 }));
    const iceM = pbr({ color: '#A8D8F0', emissive: '#4FA8E0', glow: 0.35, gloss: 0.95, opacity: 0.8 });
    const cliffM = pbr({ color: '#7F97B0', gloss: 0.35 }), snowM = pbr({ color: '#C9D8E6', gloss: 0.5 });
    for (const q of outside(26, 8.5, 14)) { // snowy crags
      const h = 3 + R() * 5, r = 1.6 + R() * 1.4, rot = [0, R() * 60, 0];
      B.add(faceted(xf(lathe([[r, 0], [r * 0.7, h * 0.45], [r * 0.3, h * 0.85], [0, h]], { seg: 6 }), [q.x, 0, q.y], rot)), cliffM);
      B.add(faceted(xf(lathe([[r * 0.44, h * 0.66], [r * 0.32, h * 0.8], [0, h + 0.05]], { seg: 6 }), [q.x, 0.02, q.y], rot, 1.04)), snowM);
    }
    for (const q of outside(20, 4.8, 7.5, 0.6)) { // ice spike clusters on the walkway
      for (let k = 0; k < 3; k++) B.add(faceted(xf(lathe([[0.28, 0], [0, 1.2 + R() * 1.6]], { seg: 5 }), [q.x + (R() - 0.5), 0, q.y + (R() - 0.5)], [R() * 30 - 15, 0, R() * 30 - 15])), iceM, false);
    }
  }
  function voidSpace() {
    // the arena floats: a rock underside, an abyss of stars below and a few drifting stones
    B.add(faceted(xf(lathe(apron.length ? [[0, -9], [3, -6], [6, -2.5], [Math.hypot(apron[0].x, apron[0].y) * 0.92, -0.05]] : [], { seg: 10 }), [A.centre.x, 0, A.centre.y])), darkM);
    const starM = pbr({ map: stars(dev), color: '#000000', emissive: '#FFFFFF', emissiveMap: stars(dev), glow: 1.2, unlit: true, fog: false });
    starM.emissiveMapTiling = new pc.Vec2(6, 6); starM.update();
    B.add(xf(ring(0, 160, { seg: 32 }), [0, -40, 0]), starM, false);
    const backM = pbr({ color: '#000000', emissive: '#FFFFFF', emissiveMap: stars(dev), glow: 0.9, unlit: true, fog: false });
    backM.emissiveMapTiling = new pc.Vec2(3, 1); backM.update();
    B.add(xf(lathe([[60, -40], [60, 40]], { seg: 32 }), [0, 0, 0], [0, 0, 0], [1, 1, 1]), backM, false);
    const rockM = pbr({ map: oS.albedo, normal: oS.normal, color: '#7A7090' });
    for (let k = 0; k < 10; k++) {
      const a = R() * TAU, d = 12 + R() * 10, x = Math.cos(a) * d * 1.2, z = Math.sin(a) * d - 4;
      if (z > 5) continue;
      const e = meshEntity(dev, root, faceted(xf(sphere(0.5 + R() * 1.3, 5), [0, 0, 0], [0, 0, 0], [1, 0.7, 1])), rockM, 'Void Rock', { shadows: false });
      const y0 = -2 + R() * 6, ph = R() * 9; e.setLocalPosition(x, y0, z);
      anim.push({ update: (dt, t) => { e.setLocalPosition(x, y0 + Math.sin(t * 0.5 + ph) * 0.4, z); e.rotateLocal(3 * dt, 6 * dt, 0); } });
    }
    // low parapet obelisks with violet glow at the apron rim
    for (const v of offsetPoly(2.6)) {
      if (v.y > 2) continue;
      B.add(faceted(xf(lathe([[0.4, 0], [0.32, 2.2], [0, 2.8]], { seg: 4 }), [v.x, 0, v.y], [0, 45, 0])), wallM);
    }
  }
  function cavern() {
    ground(darkM);
    const rockM = pbr({ map: oS.albedo, normal: oS.normal, color: '#8088A0', gloss: 0.35 });
    const cA = pbr({ color: L.accent, emissive: L.accent, glow: 1.3, gloss: 0.95, metal: 0.1 });
    const cB = pbr({ color: L.accent2, emissive: L.accent2, glow: 1.3, gloss: 0.95, metal: 0.1 });
    const prism = (h, r) => faceted(lathe([[r, 0], [r, h * 0.75], [0, h]], { seg: 6 }));
    for (const q of outside(30, 9, 14)) B.add(faceted(xf(sphere(2.2 + R() * 1.8, 6), [q.x, 1 + R() * 2, q.y], [R() * 40, R() * 90, 0], [1, 1.3 + R(), 1])), rockM);
    outside(18, 4.8, 8, 0.6).forEach((q, k) => {
      const m = k % 2 ? cA : cB;
      for (let j = 0; j < 4; j++) B.add(xf(prism(1 + R() * 2.4, 0.18 + R() * 0.2), [q.x + (R() - 0.5) * 0.9, 0, q.y + (R() - 0.5) * 0.9], [R() * 50 - 25, R() * 60, R() * 50 - 25]), m, false);
    });
    for (const [k, v] of offsetPoly(8).entries()) {
      if (v.y > 3) continue;
      const li = new pc.Entity('Crystal Light'); li.addComponent('light', { type: 'omni', color: col(k % 2 ? L.accent : L.accent2), intensity: 1.4, range: 10, castShadows: false });
      li.setLocalPosition(v.x, 2, v.y); root.addChild(li); lights.push(li);
    }
  }

  B.build();

  return {
    goalFx, zoneTint, look: L,
    sealGoal(seat) {
      const fx = goalFx[seat];
      if (!fx || fx.seal.enabled) return;
      fx.seal.enabled = true; fx.surf.enabled = false; fx.pool.enabled = false; fx.light.enabled = false;
      fx.glow.diffuse = col('#6E6878'); fx.glow.emissive = col('#6E6878'); fx.glow.emissiveIntensity = 0.3; fx.glow.update();
      fx.sealT = 0.4; fx.t = 0;
      if (zoneTint[seat]) zoneTint[seat].enabled = false;
    },
    flare(seat) { if (goalFx[seat]) goalFx[seat].t = 1; },
    update(dt, t) {
      for (const a of anim) a.update(dt, t);
      const off = new pc.Vec2(t * 0.05, -t * 0.22);
      for (const fx of Object.values(goalFx)) {
        if (fx.sealT > 0) { fx.sealT = Math.max(0, fx.sealT - dt); fx.seal.setLocalScale(1, 1 - fx.sealT / 0.4, 1); }
        if (fx.seal.enabled) continue;
        fx.t = Math.max(0, fx.t - dt * 1.2);
        fx.pm.emissiveMapOffset = off; fx.pm.opacityMapOffset = off; fx.pm.emissiveIntensity = 1.1 + fx.t * 4; fx.pm.update();
        fx.poolM.emissiveMapOffset = off; fx.poolM.opacityMapOffset = off; fx.poolM.emissiveIntensity = 1.0 + fx.t * 3; fx.poolM.update();
        fx.glow.emissiveIntensity = 1.6 + fx.t * 5 + Math.sin(t * 2.4 + fx.seat) * 0.2; fx.glow.update();
        fx.light.light.intensity = 1.8 + fx.t * 6;
      }
    },
  };
}
