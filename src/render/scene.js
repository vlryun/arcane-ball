// PlayCanvas scene for the DUEL prototype. Reads simulation state, never writes it.
// Characters are placeholder primitives until the stylized 3D models exist.
import * as pc from 'playcanvas';
import { blastRange, orbInBlastRange, crystalState } from '../sim/match.js';
import { specialRange } from '../sim/spells.js';
import { createVFX, ELEMENTS, ORB_TINT, rate } from './vfx.js';
import { buildArena3D, LOOK } from './arena3d.js';
import { setupLighting } from './lighting.js';
import { buildWizard, poseWizard } from './wizard3d.js';
import { ring as ringG, xf as xfG, meshEntity, lathe as latheG, faceted as fcG, merge as mergeG, box as boxG, torus as torusG, quad as quadG } from './geo.js';
import { pbr } from './mats.js';
import { swirl, stoneSet } from './textures.js';

const col = (hex) => new pc.Color().fromString(hex);

function material(hex, { emissive = null, emissiveIntensity = 1, opacity = 1, unlit = false } = {}) {
  const m = new pc.StandardMaterial();
  m.diffuse = col(hex);
  if (emissive) { m.emissive = col(emissive); m.emissiveIntensity = emissiveIntensity; }
  if (unlit) m.useLighting = false;
  if (opacity < 1) { m.opacity = opacity; m.blendType = pc.BLEND_NORMAL; m.depthWrite = false; }
  m.update();
  return m;
}

function prim(parent, type, mat, pos, scl, name) {
  const e = new pc.Entity(name ?? type);
  e.addComponent('render', { type, material: mat, castShadows: true, receiveShadows: true });
  e.setLocalPosition(pos[0], pos[1], pos[2]);
  e.setLocalScale(scl[0], scl[1], scl[2]);
  parent.addChild(e);
  return e;
}

// Arena themes: same stone arena, different palette, plus the gimmick's own pieces.
const THEME = {
  GRAND_HALL: { floor: '#8C8379', stone: '#7A7168', stoneDark: '#5A534D', sky: '#0E1430' },
  RIFT:       { floor: '#7D7890', stone: '#6A6580', stoneDark: '#4A4560', sky: '#120E2A', gimmick: '#A78BFA', gimmick2: '#6FD3E8' },
  FROST:      { floor: '#C4D6E0', stone: '#9DB0BE', stoneDark: '#71879A', sky: '#0E1A30' },
  VOID:       { floor: '#5E566E', stone: '#4C4560', stoneDark: '#352F46', sky: '#0A0818', gimmick: '#A78BFA' },
  CRYSTAL:    { floor: '#8E9497', stone: '#767E83', stoneDark: '#545C62', sky: '#0C1628', gimmick: '#7FE0F0' },
};

// wizards are drawn larger than their collision radius so they read well from the high camera
const WIZ_SCALE = 1.3;

export function createScene(app, match, seatColors, sfx = null, view = {}) {
  const camK = view.camScale ?? 1, Q = view.quality ?? { bloom: true, samples: 4 };
  const A = match.arena;
  const hl = A.halfLength, hw = A.halfWidth, gh = A.goalHalfWidth;
  const root = new pc.Entity('World');
  app.root.addChild(root);

  // camera: fixed high view, whole arena visible
  const camera = new pc.Entity('Camera');
  camera.addComponent('camera', { clearColor: col('#0B1024'), fov: 36, nearClip: 0.5, farClip: 260 });
  const CAM_POS = new pc.Vec3(0, 23, 16.5);
  camera.setPosition(CAM_POS);
  camera.lookAt(0, 0, 0.9);
  app.root.addChild(camera);
  // TRINITY / CHAOS: same viewing angle, distance and centre fitted so the whole arena sits
  // between the top bar and the spell slots (HUD spec 4-1), for 2, 3 and 4 players alike.
  const VIEW = new pc.Vec3(0, 23, 15.6).normalize();
  let fitKey = '';
  function fitCamera() {
    const cv = app.graphicsDevice.canvas, W = cv.clientWidth, H = cv.clientHeight;
    const key = W + 'x' + H;
    if (!W || !H || key === fitKey) return;
    fitKey = key;
    // play area + walls + goal pockets must sit between the top bar and the spell slots
    const top = 92, bottom = H - 128, left = 16, right = W - 16;
    const pts = [];
    for (const q of A.verts) { const l = Math.hypot(q.x, q.y); for (const y of [0, 0.6]) pts.push(new pc.Vec3(q.x + q.x / l * 0.55, y, q.y + q.y / l * 0.55)); }
    for (const g of A.goals) for (const y of [0, 1.0]) pts.push(new pc.Vec3(g.mid.x - g.n.x * 1.35, y, g.mid.y - g.n.y * 1.35));
    // analytic pinhole projection with the camera's vertical fov (no render needed)
    const f = new pc.Vec3(-VIEW.x, -VIEW.y, -VIEW.z), r = new pc.Vec3(1, 0, 0), u = new pc.Vec3().cross(r, f);
    const ty = Math.tan((camera.camera.fov * Math.PI / 180) / 2), aspect = W / H;
    const proj = (q, d, tz) => {
      const rx = q.x - VIEW.x * d, ry = q.y - VIEW.y * d, rz = q.z - (tz + VIEW.z * d);
      const z = rx * f.x + ry * f.y + rz * f.z;
      return [W / 2 + (rx * r.x + ry * r.y + rz * r.z) / z / (ty * aspect) * W / 2, H / 2 - (rx * u.x + ry * u.y + rz * u.z) / z / ty * H / 2];
    };
    let d = 30, tz = 0;
    for (let it = 0; it < 30; it++) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const q of pts) { const [sx, sy] = proj(q, d, tz); x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
      const k = Math.max((x1 - x0) / (right - left), (y1 - y0) / (bottom - top));
      const ppz = proj(new pc.Vec3(0, 0, tz + 1), d, tz)[1] - proj(new pc.Vec3(0, 0, tz), d, tz)[1];
      tz += ((y0 + y1) / 2 - (top + bottom) / 2) / ppz * 0.8;
      d *= Math.pow(k, 0.8);
    }
    // DUEL: keep the approved framing whenever the arena fits in it; pull back only if not
    // Settings camera distance scales the distance along the same view direction.
    d *= camK;
    camera.setPosition(VIEW.x * d, VIEW.y * d, tz + VIEW.z * d);
    camera.lookAt(0, 0, tz);
    CAM_POS.copy(camera.getPosition());
  }
  fitCamera();
  const theme = LOOK[match.theme] ? match.theme : 'GRAND_HALL';
  const lighting = setupLighting(app, camera, LOOK[theme], Q, !!Q.ssao);
  let frame = lighting.frame;
  let tNow = 0;
  let shake = 0; // camera shake amplitude (m), small and quickly decaying

  // arena: stone floor + inlays, walls, lamps, portal goals and the themed surroundings
  const TH = THEME[theme];
  const arena = buildArena3D({ app, root, match, seatColors, theme });
  const deg = (r) => r * 180 / Math.PI;
  const sealGoal = (seat) => arena.sealGoal(seat);

  // arena gimmicks (visual only; the simulation owns their effect on the orb)
  const H = match.hazards;
  const torus = (r, tube) => pc.Mesh.fromGeometry(app.graphicsDevice, new pc.TorusGeometry({ tubeRadius: tube, ringRadius: r, segments: 48, sides: 8 }));
  function meshEnt(parent, mesh, mat, name) {
    const e = new pc.Entity(name);
    e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, mat)], castShadows: false });
    parent.addChild(e); return e;
  }
  const spinners = [];
  if (H.portals) {
    const r = H.portalRadius;
    const portalWellM = pbr({ color: '#0A0614', gloss: 0.6 });
    const wallS = stoneSet(app.graphicsDevice, theme, 'wall');
    const portalStoneM = pbr({ map: wallS.albedo, normal: wallS.normal, color: '#8A80A0', gloss: 0.4 });
    H.portals.forEach((p, i) => {
      const c = A.mode === 'CHAOS' && Math.min(i, p.exit) === 1 ? TH.gimmick2 : TH.gimmick; // CHAOS: one colour per linked pair
      const g = new pc.Entity('Portal'); root.addChild(g); g.setLocalPosition(p.pos.x, 0, p.pos.y);
      // sunken dark well framed by a low stone ring with glowing rune studs (flat: the orb rolls over it)
      meshEntity(app.graphicsDevice, g, xfG(ringG(0, r, { seg: 40 }), [0, 0.006, 0]), portalWellM, 'Portal Core', { shadows: false });
      meshEntity(app.graphicsDevice, g, fcG(latheG([[r + 0.28, 0], [r + 0.22, 0.07], [r + 0.04, 0.06], [r + 0.01, 0]], { seg: 16 })), portalStoneM, 'Portal Frame', { shadows: false });
      const runeM = material(c, { emissive: c, emissiveIntensity: 2.4, unlit: true });
      const studs = []; for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; studs.push(xfG(boxG(0.07, 0.02, 0.14), [Math.cos(a) * (r + 0.13), 0.065, Math.sin(a) * (r + 0.13)], [0, -a * 180 / Math.PI, 0])); }
      meshEntity(app.graphicsDevice, g, mergeG(studs), runeM, 'Portal Runes', { shadows: false });
      const ring = meshEnt(g, torus(r, 0.025), runeM, 'Portal Ring');
      ring.setLocalPosition(0, 0.03, 0);
      const inner = meshEnt(g, torus(r * 0.6, 0.02), material(c, { emissive: c, emissiveIntensity: 1.4, unlit: true }), 'Portal Swirl');
      inner.setLocalPosition(0, 0.04, 0); inner.setLocalScale(1, 1, 0.7);
      spinners.push({ e: inner, w: 120 });
      const pm = pbr({ color: '#000000', emissive: c, emissiveMap: swirl(app.graphicsDevice), glow: 1.6, opacity: 0.7, opacityMap: swirl(app.graphicsDevice), additive: true, unlit: true });
      spinners.push({ e: meshEntity(app.graphicsDevice, g, xfG(ringG(0, r * 0.95, { seg: 40 }), [0, 0.03, 0]), pm, 'Portal Vortex', { shadows: false, receive: false }), w: 90 });
    });
  }
  if (H.well) {
    const g = new pc.Entity('Void Well'); root.addChild(g); g.setLocalPosition(H.well.pos.x, 0, H.well.pos.y);
    prim(g, 'cylinder', material('#140E24', { opacity: 0.35, unlit: true }), [0, 0.008, 0], [H.well.radius * 2, 0.01, H.well.radius * 2], 'Well Area');
    prim(g, 'cylinder', material('#07040F', { emissive: '#3A2266', emissiveIntensity: 0.6 }), [0, 0.02, 0], [1.6, 0.02, 1.6], 'Well Core');
    // swirling vortex disc + thin rings drifting inward (visual only; the pull is the simulation's)
    const vm = pbr({ color: '#000000', emissive: TH.gimmick, emissiveMap: swirl(app.graphicsDevice), glow: 0.8, opacity: 0.24, opacityMap: swirl(app.graphicsDevice), additive: true, unlit: true });
    const disc = meshEntity(app.graphicsDevice, g, xfG(ringG(0.6, H.well.radius, { seg: 64 }), [0, 0.012, 0]), vm, 'Well Vortex', { shadows: false, receive: false });
    spinners.push({ e: disc, w: -40 });
    for (let k = 0; k < 4; k++) {
      const rm = material(TH.gimmick, { emissive: TH.gimmick, emissiveIntensity: 1.2, unlit: true, opacity: 0.6 });
      const e = meshEnt(g, torus(1, 0.012), rm, 'Well Ring'); e.setLocalPosition(0, 0.03, 0); spinners.push({ e, shrink: k / 4, R: H.well.radius, m: rm });
    }
  }
  const crystals = [];
  if (H.crystals) {
    // faceted crystal cluster: the tall centre prism fills the collision radius at orb height
    const cA = pbr({ color: '#6FD6EE', emissive: TH.gimmick, glow: 0.9, gloss: 0.95, metal: 0.1, opacity: 0.88 });
    const cB = pbr({ color: '#A980F0', emissive: '#A57CFF', glow: 0.9, gloss: 0.95, metal: 0.1, opacity: 0.88 });
    const rr = H.crystals.radius;
    const prism = (h, r) => fcG(latheG([[r * 0.7, 0], [r, h * 0.2], [r, h * 0.72], [0, h]], { seg: 6 }));
    const mainG = prism(1.5, rr * 0.92);
    const sideG = mergeG([xfG(prism(0.8, rr * 0.42), [rr * 0.55, 0, rr * 0.2], [0, 0, -28]), xfG(prism(0.65, rr * 0.36), [-rr * 0.5, 0, rr * 0.3], [18, 0, 24]), xfG(prism(0.55, rr * 0.32), [0.05, 0, -rr * 0.6], [-26, 0, 0])]);
    const orbitLine = meshEnt(root, torus(H.crystals.orbit, 0.02), material(TH.gimmick, { emissive: TH.gimmick, emissiveIntensity: 0.4, opacity: 0.3, unlit: true }), 'Crystal Orbit');
    orbitLine.setLocalPosition(A.centre.x, 0.015, A.centre.y);
    for (let k = 0; k < H.crystals.n; k++) {
      const g = new pc.Entity('Crystal'); root.addChild(g);
      meshEntity(app.graphicsDevice, g, mainG, k % 2 ? cB : cA, 'Crystal Core');
      meshEntity(app.graphicsDevice, g, sideG, k % 2 ? cA : cB, 'Crystal Shards');
      const li = new pc.Entity('Crystal Glow'); li.addComponent('light', { type: 'omni', color: col(k % 2 ? '#B38CFF' : TH.gimmick), intensity: 0.9, range: 3, castShadows: false });
      li.setLocalPosition(0, 0.8, 0); g.addChild(li);
      crystals.push(g);
    }
  }

  // wizards: rigged chibi models (render only; the simulation keeps position, aim and radius)
  const wiz = new Map();
  for (const p of match.players) {
    const rig = buildWizard(app.graphicsDevice, root, p.wizard, seatColors[p.id]);
    rig.g.setLocalScale(WIZ_SCALE, WIZ_SCALE, WIZ_SCALE);
    wiz.set(p.id, { ...rig, el: p.wizard, cast: 0, faceYaw: null, faceT: 0, st: {} });
  }

  // orb: brightest object on the field, with a short fading trail
  const orb = new pc.Entity('Orb'); root.addChild(orb);
  prim(orb, 'sphere', material('#FFFFFF', { emissive: '#FFF4FF', emissiveIntensity: 2.2 }), [0, 0, 0], [0.7, 0.7, 0.7], 'Core');
  const rimMat = material('#E040FB', { emissive: '#E040FB', emissiveIntensity: 1.4, opacity: 0.45 });
  const iceMat = material('#9FE3FF', { emissive: '#BFF0FF', emissiveIntensity: 1.6, opacity: 0.7 });
  const orbRim = prim(orb, 'sphere', rimMat, [0, 0, 0], [0.95, 0.95, 0.95], 'Rim');
  const orbLight = new pc.Entity('Orb Light');
  orbLight.addComponent('light', { type: 'omni', color: col('#E58CFF'), intensity: 2.2, range: 5, castShadows: false });
  orb.addChild(orbLight);
  const coreMat = orb.children[0].render.material;
  // two thin rune rings orbiting the core (tinted with the trail), and a soft glow on the floor below
  const runeRingM = material('#F2B8FF', { emissive: '#F2B8FF', emissiveIntensity: 1.8, unlit: true, opacity: 0.8 });
  const runeRings = [0, 1].map((k) => {
    const piv = new pc.Entity('Orb Rune Pivot'); orb.addChild(piv); piv.setLocalEulerAngles(k ? 62 : -55, k * 90, 0);
    const studs = []; for (let q = 0; q < 6; q++) { const a = (q / 6) * Math.PI * 2; studs.push(xfG(boxG(0.05, 0.02, 0.05), [Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56], [0, 45, 0])); }
    meshEntity(app.graphicsDevice, piv, mergeG([xfG(torusG(0.56, 0.012, { seg: 40, sides: 4 })), ...studs]), runeRingM, 'Orb Rune Ring', { shadows: false, receive: false });
    return piv;
  });
  const glowTex = (() => { const N = 64, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'); const gr = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2); x.fillStyle = '#000'; x.fillRect(0, 0, N, N); gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, '#555'); gr.addColorStop(1, '#000'); x.fillStyle = gr; x.fillRect(0, 0, N, N); const t = new pc.Texture(app.graphicsDevice, { width: N, height: N, format: pc.PIXELFORMAT_RGBA8 }); t.setSource(c); return t; })();
  const floorGlowM = new pc.StandardMaterial(); floorGlowM.diffuse = new pc.Color(0, 0, 0); floorGlowM.emissive = col('#E58CFF'); floorGlowM.emissiveMap = glowTex; floorGlowM.emissiveIntensity = 0.5; floorGlowM.blendType = pc.BLEND_ADDITIVE; floorGlowM.depthWrite = false; floorGlowM.useLighting = false; floorGlowM.update();
  const floorGlow = meshEntity(app.graphicsDevice, root, xfG(quadG(1.8, 1.8), [0, 0, 0], [-90, 0, 0]), floorGlowM, 'Orb Floor Glow', { shadows: false, receive: false });
  const vfx = createVFX(app, root);
  // trail: length grows with speed; tinted by the caster while BOOST / CURVE act on the orb
  const TRAIL = 28;
  const trail = [];
  for (let i = 0; i < TRAIL; i++) { const e = new pc.Entity('Trail'); e.addComponent('render', { type: 'sphere', castShadows: false }); e.enabled = false; root.addChild(e); trail.push(e); }
  const history = [];
  let orbTint = ORB_TINT, tintT = 0, boostT = 0, popT = 0;

  // BLAST reach ring (dashed, white) + aim pointer — for the local player only
  const you = match.players.find((p) => p.id === 'you');
  const ring = new pc.Entity('Blast Reach'); root.addChild(ring);
  const dashOn = material('#FFFFFF', { emissive: '#FFFFFF', emissiveIntensity: 0.6, opacity: 0.55, unlit: true });
  const dashFail = material('#D9826B', { emissive: '#D9826B', emissiveIntensity: 1, opacity: 0.9, unlit: true });
  const dashes = [];
  const DASHES = 36;
  for (let i = 0; i < DASHES; i++) dashes.push(prim(ring, 'box', dashOn, [0, 0.03, 0], [0.32, 0.02, 0.06], 'Dash'));
  const pointer = new pc.Entity('Aim'); root.addChild(pointer);
  const pointerBar = prim(pointer, 'box', dashOn, [0, 0.04, -1], [0.07, 0.02, 2], 'Aim Bar');
  let failFlash = 0;

  function layoutRing(radius) {
    for (let i = 0; i < DASHES; i++) {
      const a = (i / DASHES) * Math.PI * 2;
      const d = dashes[i];
      d.setLocalPosition(Math.cos(a) * radius, 0.03, Math.sin(a) * radius);
      d.setLocalEulerAngles(0, -a * 180 / Math.PI + 90, 0);
    }
  }
  layoutRing(blastRange(match, you) + match.cfg.orb.radius);

  // special-spell range (shown only while aiming a spell) + target previews
  const spellRing = new pc.Entity('Spell Reach'); root.addChild(spellRing);
  const spellDashes = [];
  for (let i = 0; i < 64; i++) spellDashes.push(prim(spellRing, 'box', dashOn, [0, 0.03, 0], [0.3, 0.02, 0.05], 'Dash'));
  let spellRingR = 0;
  function layoutSpellRing(r) {
    if (Math.abs(r - spellRingR) < 1e-3) return;
    spellRingR = r;
    spellDashes.forEach((d, i) => {
      const a = (i / spellDashes.length) * Math.PI * 2;
      d.setLocalPosition(Math.cos(a) * r, 0.03, Math.sin(a) * r);
      d.setLocalEulerAngles(0, -a * 180 / Math.PI + 90, 0);
    });
  }
  spellRing.enabled = false;
  const shieldLen = match.cfg.spells.SHIELD.length, shieldT = match.cfg.spells.SHIELD.thickness;
  const previewShield = prim(root, 'box', dashOn, [0, 0.5, 0], [shieldLen, 1, shieldT], 'Shield Preview');
  const previewWarp = prim(root, 'cylinder', dashOn, [0, 0.03, 0], [0.8, 0.02, 0.8], 'Warp Preview');
  previewShield.enabled = previewWarp.enabled = false;
  let aiming = null;

  // SHIELD barrier: translucent body, glowing top rim and end posts, in the caster's element.
  // Pooled (one per possible simultaneous shield); a hit sends a pulse across it.
  const elOf = Object.fromEntries(match.players.map((p) => [p.id, p.wizard]));
  const shieldPool = Array.from({ length: match.players.length * 2 }, (_, i) => {
    const g = new pc.Entity('Shield ' + i); root.addChild(g); g.enabled = false;
    const mk = (type, name) => { const e = new pc.Entity(name); e.addComponent('render', { type, castShadows: false }); g.addChild(e); return e; };
    return { g, body: mk('box', 'Body'), rim: mk('box', 'Rim'), postA: mk('cylinder', 'PostA'), postB: mk('cylinder', 'PostB'), pulse: 0, key: null };
  });
  const shieldSlot = new Map(); // sim shield object -> pool item
  const timers = []; // short timed emitters (GRAB vortex etc.)
  const P3 = (x, y, h = 0.45) => [x, h, y];
  const orbP = () => P3(match_.orb.pos.x, match_.orb.pos.y);
  let match_ = match;

  const tipPos = (id) => { const t = wiz.get(id).tip.getPosition(); return [t.x, t.y, t.z]; };
  const pan = (x) => Math.max(-1, Math.min(1, x / A.bounds.maxX)) * 0.6;
  const play = (name, x = 0, k) => sfx?.play(name, { pan: pan(x), k });
  function castAnim(id, tx, ty) {
    const w = wiz.get(id), p = match_.players.find((q) => q.id === id);
    w.cast = 0.001;
    if (tx !== undefined) { w.faceYaw = Math.atan2(-(tx - p.pos.x), -(ty - p.pos.y)) * 180 / Math.PI; w.faceT = 0.3; }
    const t = tipPos(id), E = ELEMENTS[w.el];
    vfx.burst(t, E.main, 6, 2, { kind: 'mote', size: 0.08, life: 0.25 });
  }
  function kick(a) { shake = Math.min(0.2, Math.max(shake, a)); }
  function shieldItemFor(sh) {
    let it = shieldSlot.get(sh);
    if (!it) { it = shieldPool.find((x) => !x.g.enabled) ?? shieldPool[0]; it.g.enabled = true; it.pulse = 0; shieldSlot.set(sh, it); }
    return it;
  }

  function onEvents(evs, m) {
    match_ = m;
    for (const e of evs) {
      const E = e.id ? ELEMENTS[elOf[e.id]] : null;
      const o = e.x !== undefined ? P3(e.x, e.y) : null;
      switch (e.type) {
        case 'blast': {
          castAnim(e.id, e.x, e.y);
          const from = tipPos(e.id);
          vfx.beam(() => from, orbP, E.main, { life: 0.12, width: 0.16 });
          vfx.ring(o, E.main, { r1: 2.2, life: 0.3, y: 0.45 });
          vfx.burst(o, E.accent === '#2A1840' ? E.main : E.accent, 12, 6, { life: 0.3 });
          vfx.extra(elOf[e.id], o, 8);
          vfx.flash(o, E.main, 3, 0.14);
          kick(0.05);
          play('BLAST.cast', e.x); play('BLAST.hit', e.x);
          break;
        }
        case 'blastFail': case 'spellFail':
          if (e.id === 'you') { const t = tipPos(e.id); vfx.burst(t, '#9A93A8', 5, 1.2, { kind: 'mote', size: 0.06, life: 0.25 }); play('fail'); }
          break;
        case 'spell': {
          const name = e.spell;
          if (name === 'SHIELD') { const sh = m.shields[m.shields.length - 1]; castAnim(e.id, (sh.a.x + sh.b.x) / 2, (sh.a.y + sh.b.y) / 2); }
          else castAnim(e.id, e.x, e.y);
          play(name + '.cast', e.x);
          const el = elOf[e.id];
          if (name === 'GRAB') {
            const id = e.id;
            vfx.beam(() => tipPos(id), orbP, E.main, { life: 0.45, width: 0.1, wobble: 0.35 });
            let spin = 0;
            timers.push({ t: 0.45, step(dt) { // vortex riding along the orb's new path, kept off the orb itself
              const p = orbP(); spin += dt * 14;
              for (let n = rate(50, dt); n > 0; n--) {
                const ang = spin + Math.random() * Math.PI * 2;
                vfx.emit('mote', { pos: [p[0] + Math.cos(ang) * 0.75, p[1], p[2] + Math.sin(ang) * 0.75], vel: [match_.orb.vel.x * 0.8 - Math.sin(ang) * 2.5, 0.2, match_.orb.vel.y * 0.8 + Math.cos(ang) * 2.5], life: 0.3, size: 0.06, size1: 0.01, color: n % 2 ? E.main : (E.accent === '#2A1840' ? E.main : E.accent), drag: 2 });
              }
            } });
            vfx.extra(el, o, 5, 0.6);
            setTimeout(() => play('GRAB.hit', e.x), 60);
          }
          if (name === 'REVERSE') {
            vfx.magicCircle(orbP, el, 0.55);
            vfx.ring(o, E.main, { r1: 2.6, life: 0.32, y: 0.45 });
            vfx.ring(o, '#FFFFFF', { r0: 2.6, r1: 0.4, life: 0.28, y: 0.5, thick: 0.08 }); // inward ring: "flip"
            const vx = m.orb.vel.x, vy = m.orb.vel.y, sp = Math.hypot(vx, vy) || 1;
            for (let k = 0; k < 10; k++) vfx.emit('spark', { pos: o, vel: [vx / sp * 8 + (Math.random() - 0.5) * 3, Math.random() * 1.5, vy / sp * 8 + (Math.random() - 0.5) * 3], life: 0.25, size: 0.12, color: E.main, drag: 5, intensity: 3 });
            vfx.extra(el, o, 6);
            kick(0.04);
            play('REVERSE.hit', e.x);
          }
          if (name === 'FREEZE') {
            vfx.iceShell(orbP, el);
            vfx.ring(o, '#CFF2FF', { r1: 1.6, life: 0.3, y: 0.45 });
            vfx.extra(el, o, 6, 0.7);
            for (let k = 0; k < 12; k++) vfx.emit('mote', { pos: o, vel: [(Math.random() - 0.5) * 3, Math.random() * 1.5, (Math.random() - 0.5) * 3], life: 0.7, size: 0.06, color: '#FFFFFF', drag: 2.5 });
            play('FREEZE.hit', e.x);
          }
          if (name === 'SHIELD') {
            const sh = m.shields[m.shields.length - 1];
            const it = shieldItemFor(sh); it.pulse = 0.35;
            for (let k = 0; k <= 8; k++) { const t = k / 8; const x = sh.a.x + (sh.b.x - sh.a.x) * t, y = sh.a.y + (sh.b.y - sh.a.y) * t; vfx.emit('mote', { pos: [x, 0.05, y], vel: [0, 3 + Math.random(), 0], life: 0.35, size: 0.1, color: E.main, drag: 3 }); }
            vfx.extra(el, P3((sh.a.x + sh.b.x) / 2, (sh.a.y + sh.b.y) / 2, 0.3), 6);
          }
          if (name === 'BOOST') {
            const vx = m.orb.vel.x, vy = m.orb.vel.y, sp = Math.hypot(vx, vy) || 1;
            vfx.ring(o, E.main, { r1: 1.8, life: 0.22, y: 0.45, thick: 0.18 });
            for (let k = 0; k < 16; k++) { const s = 6 + Math.random() * 8; vfx.emit('spark', { pos: o, vel: [vx / sp * s + (Math.random() - 0.5) * 4, Math.random(), vy / sp * s + (Math.random() - 0.5) * 4], life: 0.3, size: 0.14, color: k % 2 ? E.main : '#FFFFFF', drag: 4, intensity: 3.5 }); }
            vfx.extra(el, o, 6);
            vfx.flash(o, E.main, 3.5, 0.2);
            orbTint = E.main; tintT = 1.2; boostT = 1.2;
            kick(0.05);
            play('BOOST.hit', e.x);
          }
          if (name === 'CURVE') {
            vfx.band(orbP, () => !!match_.orb.curve && match_.orb.visible, el);
            orbTint = E.main; tintT = m.cfg.spells.CURVE.duration;
            play('CURVE.hit', e.x);
          }
          break;
        }
        case 'warp': {
          const el = elOf[e.id];
          const from = P3(e.from.x, e.from.y), to = P3(e.to.x, e.to.y);
          vfx.portal(from, el, { opening: true, life: 0.55 });
          vfx.portal(to, el, { opening: false, life: 0.6 });
          vfx.ring(from, ELEMENTS[el].main, { r0: 1.6, r1: 0.2, life: 0.25, y: 0.45 });   // implode
          vfx.ring(to, ELEMENTS[el].main, { r0: 0.2, r1: 2.2, life: 0.3, y: 0.45 });      // ripple out
          vfx.extra(el, to, 6);
          popT = 0.25;
          play('WARP.hit', e.to.x);
          break;
        }
        case 'portal': {
          const from = P3(e.from.x, e.from.y), to = P3(e.to.x, e.to.y);
          vfx.ring(from, TH.gimmick, { r0: 1.2, r1: 0.2, life: 0.25, y: 0.45 });
          vfx.ring(to, TH.gimmick, { r0: 0.2, r1: 1.8, life: 0.3, y: 0.45 });
          vfx.burst(to, TH.gimmick, 10, 3, { kind: 'mote', life: 0.35, size: 0.08 });
          popT = 0.25;
          play('WARP.hit', e.to.x, 0.6);
          break;
        }
        case 'freezeEnd':
          vfx.shatter(o); kick(0.03); play('FREEZE.break', e.x);
          break;
        case 'bounce': {
          const k = Math.min(1, e.impact / 14);
          if (e.kind === 'wall') {
            vfx.burst(o, '#FFFFFF', 3 + Math.round(k * 7), 2 + k * 4, { life: 0.22, size: 0.09 });
            vfx.burst(o, orbTint, 2 + Math.round(k * 4), 1.5 + k * 3, { kind: 'mote', life: 0.25, size: 0.07 });
            if (k > 0.85) { vfx.flash(o, '#FFFFFF', 1.5, 0.1, 3); kick(0.03); }
            play('wall', e.x, 0.4 + k * 0.8);
          } else if (e.kind === 'crystal') {
            vfx.burst(o, TH.gimmick, 6 + Math.round(k * 8), 2 + k * 4, { life: 0.25, size: 0.1 });
            vfx.ring(o, TH.gimmick, { r1: 1.2, life: 0.2, y: 0.45, thick: 0.06 });
            play('wall', e.x, 0.6 + k);
          } else if (e.kind === 'shield') {
            const sh = m.shields[e.shield];
            if (sh) {
              const it = shieldItemFor(sh); it.pulse = 0.35;
              const S = ELEMENTS[elOf[sh.owner]];
              vfx.ring(o, S.main, { r1: 1.4, life: 0.25, y: 0.45, tilt: 90 });
              const dx = sh.b.x - sh.a.x, dy = sh.b.y - sh.a.y, L = Math.hypot(dx, dy) || 1;
              for (const dir of [-1, 1]) for (let q = 0; q < 4; q++) vfx.emit('mote', { pos: [e.x, 0.3 + q * 0.2, e.y], vel: [dx / L * dir * 5, 0, dy / L * dir * 5], life: 0.22, size: 0.08, color: S.main, drag: 1 }); // wave runs along the barrier
              play('SHIELD.hit', e.x);
            }
          } else {
            vfx.ring(o, '#FFFFFF', { r1: 1.0, life: 0.18, y: 0.45, thick: 0.06 });
            play('player', e.x, 0.5 + k);
          }
          break;
        }
        case 'goal': {
          const scorer = m.players.find((p) => p.id === e.scorer);
          const c = seatColors[e.scorer ?? e.conceder], el = scorer?.wizard ?? elOf[e.conceder];
          const G = A.goals[e.seat], g = P3(G.mid.x, G.mid.y, 0.6);
          vfx.ring(g, c, { r1: 4.5, life: 0.5, y: 0.6, thick: 0.2 });
          vfx.ring(g, ELEMENTS[el].main, { r1: 3, life: 0.4, y: 1.2, tilt: 90, thick: 0.15 });
          for (let k = 0; k < 36; k++) {
            const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 7, L = (Math.random() - 0.5) * gh * 2;
            const inw = Math.abs(Math.cos(a)) * sp, lat = Math.sin(a) * sp;
            vfx.emit('spark', { pos: [G.mid.x + G.t.x * L, 0.6, G.mid.y + G.t.y * L], vel: [G.n.x * inw + G.t.x * lat, 2 + Math.random() * 6, G.n.y * inw + G.t.y * lat], life: 0.6, size: 0.14, color: k % 3 ? c : '#FFFFFF', grav: -6, drag: 1.5, intensity: 3 });
          }
          vfx.extra(el, [G.mid.x + G.n.x * 0.5, 0.6, G.mid.y + G.n.y * 0.5], 16, 1.6);
          vfx.flash(g, c, 6, 0.5, 9);
          arena.flare(e.seat);
          kick(0.16);
          play('goal', g[0]);
          break;
        }
        case 'eliminated': {
          const w = wiz.get(e.id), q = w.g.getPosition(), at = [q.x, 0.8, q.z];
          vfx.ring([q.x, 0.05, q.z], seatColors[e.id], { r1: 2.4, life: 0.5, y: 0.05, thick: 0.15 });
          vfx.burst(at, ELEMENTS[w.el].main, 24, 4, { kind: 'mote', life: 0.7, size: 0.1 });
          vfx.extra(w.el, at, 12, 1.2);
          sealGoal(e.seat);
          const G = A.goals[e.seat];
          for (let k = 0; k <= 10; k++) { const L = (k / 10 - 0.5) * gh * 2; vfx.emit('mote', { pos: [G.mid.x + G.t.x * L, 0.1, G.mid.y + G.t.y * L], vel: [0, 2.5 + Math.random(), 0], life: 0.5, size: 0.1, color: '#C5C0CE', drag: 2 }); }
          play('SHIELD.cast', q.x);
          break;
        }
      }
    }
  }

  return {
    camera,
    vfx,
    onEvents,
    destroy() { lighting.destroy(); frame = null; },
    flashFail() { failFlash = 0.25; },
    /** dev check: move the camera (null restores the fitted view); lineup shows all six wizards */
    debugView(pos, look = [0, 0, 0]) { if (!pos) { fitKey = ''; fitCamera(); return; } CAM_POS.set(...pos); camera.setPosition(CAM_POS); camera.lookAt(...look); },
    debugLineup(z = 3, pose = {}) {
      ['FIRE', 'ICE', 'STORM', 'SHADOW', 'LIGHT', 'NATURE'].forEach((n, k) => {
        const r = buildWizard(app.graphicsDevice, root, n, '#D4B87A'); r.g.setLocalPosition((k - 2.5) * 1.4, 0, z); r.g.setLocalScale(WIZ_SCALE, WIZ_SCALE, WIZ_SCALE);
        poseWizard(r, {}, { dt: 0.016, t: k, x: 0, y: 0, vx: 0, vy: 0, yaw: 0, cast: 0, dashing: false, ended: null, seat: k, ...pose });
      });
    },
    /** null, or { spell, point:{x,y}|null, valid } for the local player's held spell key. */
    setAiming(a) { aiming = a; },
    update(m, dt) {
      match_ = m;
      for (const p of m.players) {
        const w = wiz.get(p.id);
        w.g.enabled = !p.out;
        if (p.out) { sealGoal(p.seat); continue; }
        w.g.setLocalPosition(p.pos.x, 0, p.pos.y);
        // facing: aim direction, or the spell's target for a moment after casting
        w.faceT = Math.max(0, w.faceT - dt);
        const yaw = w.faceT > 0 && w.faceYaw !== null ? w.faceYaw : Math.atan2(-p.aim.x, -p.aim.y) * 180 / Math.PI;
        if (w.cast > 0) { w.cast += dt; if (w.cast >= 0.28) w.cast = 0; }
        const ended = m.phase === 'ended' ? (m.winner === p.id ? 'win' : 'lose') : null;
        poseWizard(w, w.st, { dt, t: tNow, x: p.pos.x, y: p.pos.y, vx: p.vel.x, vy: p.vel.y, yaw, cast: w.cast > 0 ? w.cast / 0.28 : 0, dashing: p.dashT > 0, ended, seat: p.seat });
      }
      orb.enabled = m.orb.visible;
      orbRim.render.material = m.orb.frozen ? iceMat : rimMat;
      popT = Math.max(0, popT - dt); boostT = Math.max(0, boostT - dt);
      const pop = popT > 0 ? 1 + Math.sin((popT / 0.25) * Math.PI) * 0.35 : 1;
      const rs = (m.orb.frozen ? 1.15 : 0.95) * pop;
      orbRim.setLocalScale(rs, rs, rs);
      coreMat.emissiveIntensity = boostT > 0 ? 3.4 : 2.2; coreMat.update();
      orbLight.light.intensity = boostT > 0 ? 3.5 : 2.2;

      // shields
      const live = new Set(m.shields);
      for (const [sh, it] of shieldSlot) if (!live.has(sh)) { it.g.enabled = false; shieldSlot.delete(sh); }
      for (const sh of m.shields) {
        const it = shieldItemFor(sh), S = ELEMENTS[elOf[sh.owner]];
        const dx = sh.b.x - sh.a.x, dy = sh.b.y - sh.a.y, L = Math.hypot(dx, dy);
        const fade = Math.min(1, sh.t / 0.3), grow = Math.min(1, (m.cfg.spells.SHIELD.duration - sh.t) / 0.15);
        const h = 1.1 * fade * grow;
        it.pulse = Math.max(0, it.pulse - dt);
        const hot = it.pulse > 0 ? 0 : 1;
        it.g.setLocalPosition((sh.a.x + sh.b.x) / 2, 0, (sh.a.y + sh.b.y) / 2);
        it.g.setLocalEulerAngles(0, -Math.atan2(dy, dx) * 180 / Math.PI, 0);
        it.body.render.material = it.pulse > 0 ? vfx.glow(S.main, 1, 1.2) : vfx.soft(S.main, 2, 0.8);
        it.body.setLocalPosition(0, h / 2, 0); it.body.setLocalScale(L, h, shieldT);
        it.rim.render.material = vfx.glow(S.main, hot, 2.6);
        it.rim.setLocalPosition(0, h, 0); it.rim.setLocalScale(L, 0.07, shieldT + 0.05);
        for (const [post, sx] of [[it.postA, -L / 2], [it.postB, L / 2]]) {
          post.render.material = vfx.glow(S.main, 0, 2.6);
          post.setLocalPosition(sx, h / 2, 0); post.setLocalScale(0.1, h, 0.1);
        }
      }

      // arena gimmicks
      for (const sp of spinners) {
        if (sp.w) sp.e.rotateLocal(0, sp.w * dt, 0);
        else { sp.shrink = (sp.shrink + dt * 0.3) % 1; const r = sp.R * (1 - sp.shrink) + 0.8 * sp.shrink; sp.e.setLocalScale(r, 1, r); sp.m.opacity = 0.65 * Math.sin(sp.shrink * Math.PI); sp.m.update(); }
      }
      if (crystals.length) crystalState(m.hazards, A.centre, m.elapsed).forEach((c, k) => {
        crystals[k].setLocalPosition(c.pos.x, 0, c.pos.y);
        crystals[k].setLocalEulerAngles(0, (m.elapsed * 60 + k * 40) % 360, 0);
      });

      arena.update(dt, (tNow += dt));

      // timed emitters
      for (let i = timers.length - 1; i >= 0; i--) { timers[i].t -= dt; if (timers[i].t <= 0) timers.splice(i, 1); else timers[i].step(dt); }
      // CURVE: leave an energy path along the real curved route
      if (m.orb.curve && m.orb.visible) for (let n = rate(110, dt); n > 0; n--) vfx.emit('mote', { pos: orbP(), vel: [0, 0.15, 0], life: 0.7, size: 0.11, size1: 0.01, color: orbTint, drag: 0 });
      if (m.orb.frozen === false && vfx.shellActive && !m.orb.visible) vfx.shatter(orbP());

      vfx.update(dt);

      fitCamera(); // no-op unless the window size changed
      // camera shake: tiny, quickly decaying, never continuous
      shake *= Math.exp(-dt * 16); if (shake < 0.002) shake = 0;
      camera.setPosition(CAM_POS.x + (Math.random() - 0.5) * shake, CAM_POS.y + (Math.random() - 0.5) * shake * 0.5, CAM_POS.z + (Math.random() - 0.5) * shake);

      spellRing.enabled = !!aiming;
      previewShield.enabled = previewWarp.enabled = false;
      if (aiming) {
        layoutSpellRing(specialRange(m, you) + m.cfg.orb.radius);
        spellRing.setLocalPosition(you.pos.x, 0, you.pos.y);
        const pm = aiming.valid ? dashOn : dashFail;
        for (const d of spellDashes) d.render.material = pm;
        const pt = aiming.point;
        if (pt && aiming.spell === 'SHIELD') {
          const dx = pt.x - you.pos.x, dy = pt.y - you.pos.y;
          previewShield.enabled = true;
          previewShield.render.material = pm;
          previewShield.setLocalPosition(pt.x, 0.5, pt.y);
          previewShield.setLocalEulerAngles(0, -Math.atan2(-dx, dy) * 180 / Math.PI, 0);
        }
        if (pt && aiming.spell === 'WARP') {
          previewWarp.enabled = true;
          previewWarp.render.material = pm;
          previewWarp.setLocalPosition(pt.x, 0.03, pt.y);
        }
      }
      orb.setLocalPosition(m.orb.pos.x, 0.45, m.orb.pos.y);
      floorGlow.enabled = m.orb.visible; floorGlow.setLocalPosition(m.orb.pos.x, 0.012, m.orb.pos.y);
      { const spd = Math.hypot(m.orb.vel.x, m.orb.vel.y), tc = col(m.orb.frozen ? '#BFF0FF' : orbTint);
        runeRings.forEach((r, k) => r.rotateLocal(0, (k ? -1 : 1) * (90 + spd * 40) * dt, 0));
        runeRingM.emissive = tc; runeRingM.update(); floorGlowM.emissive = tc; floorGlowM.update(); }
      history.unshift([m.orb.pos.x, m.orb.pos.y, m.orb.visible]);
      history.length = Math.min(history.length, TRAIL + 2);
      tintT = Math.max(0, tintT - dt);
      if (tintT <= 0 && !m.orb.curve) orbTint = ORB_TINT;
      const sp = Math.hypot(m.orb.vel.x, m.orb.vel.y);
      const lenN = Math.round(Math.min(TRAIL, 3 + (sp / 16) * 14 * (boostT > 0 ? 1.8 : 1))); // longer when faster
      let broken = false; // a WARP / restart teleport must not leave a trail across the field
      for (let i = 0; i < TRAIL; i++) {
        const h = history[i + 2], prev = history[i + 1];
        if (h && prev && Math.hypot(h[0] - prev[0], h[1] - prev[1]) > 1.2) broken = true;
        const on = !broken && i < lenN && !!h && h[2] && m.orb.visible && !m.orb.frozen;
        trail[i].enabled = on;
        if (!on) continue;
        const t = i / lenN, s = 0.5 * (1 - t) + 0.08;
        trail[i].setLocalPosition(h[0], 0.45, h[1]);
        trail[i].setLocalScale(s, s, s);
        trail[i].render.material = vfx.glow(orbTint, Math.min(3, Math.floor(t * 4)), boostT > 0 ? 2.2 : 1.3);
      }
      // local player's reach + aim
      ring.enabled = pointer.enabled = !you.out;
      ring.setLocalPosition(you.pos.x, 0, you.pos.y);
      pointer.setLocalPosition(you.pos.x, 0, you.pos.y);
      pointer.setLocalEulerAngles(0, Math.atan2(-you.aim.x, -you.aim.y) * 180 / Math.PI, 0);
      const inRange = m.orb.visible && orbInBlastRange(m, you);
      failFlash = Math.max(0, failFlash - dt);
      const mat = failFlash > 0 ? dashFail : dashOn;
      for (const d of dashes) d.render.material = mat;
      pointerBar.render.material = mat;
      pointerBar.setLocalScale(0.07, 0.02, inRange ? 2.4 : 1.4);
      pointerBar.setLocalPosition(0, 0.04, inRange ? -1.2 : -0.7);
    },
    worldToScreen(x, y, z, out) {
      return camera.camera.worldToScreen(new pc.Vec3(x, y, z), out);
    },
    screenToGround(sx, sy) {
      const cam = camera.camera;
      const a = cam.screenToWorld(sx, sy, cam.nearClip);
      const b = cam.screenToWorld(sx, sy, cam.farClip);
      const t = a.y / (a.y - b.y);
      return { x: a.x + (b.x - a.x) * t, y: a.z + (b.z - a.z) * t };
    },
  };
}
