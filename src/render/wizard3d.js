// Six stylized chibi wizards (about 2.6 heads tall) built from smooth lathe / sphere meshes and
// matching the concept art: distinct hair or hood or hat, robe, cape, boots and staff per wizard.
// Each model is a small rig (body, head, arms, legs, cape) so the animation stays render-only:
// the simulation's position, aim and radius are untouched. Parts that move together are merged
// into one mesh per material.
import * as pc from 'playcanvas';
import { sphere, lathe, capsule, torus, box, faceted, xf, merge, batcher, meshEntity } from './geo.js';
import { pbr } from './mats.js';

const PI = Math.PI;
const SKIN = '#F4CDAE';
// colours from the wizard concept art
export const WIZ = {
  FIRE: { robe: '#B8382A', robe2: '#8E2A20', cape: '#D9682A', hair: '#C8381F', trim: '#6B3A20', pants: '#5A2E22', boots: '#6B4128', staff: '#6B4128', tip: '#FFA040', eye: '#5A2A14' },
  ICE: { robe: '#8DB8E2', robe2: '#6E9CCB', cape: '#B9D6F0', hair: '#DCE3EE', trim: '#F4F8FC', pants: '#8DB8E2', boots: '#8DB8E2', staff: '#CFE4F5', tip: '#9FE3FF', eye: '#3E5E8A' },
  STORM: { robe: '#222A58', robe2: '#1A2048', cape: '#E3B53A', hair: '#1E2A62', trim: '#E3B53A', pants: '#1A2048', boots: '#1A2048', staff: '#D9A93A', tip: '#FFE066', eye: '#2A4A9A' },
  SHADOW: { robe: '#2E2450', robe2: '#221A3C', cape: '#261D42', hair: '#2E2450', trim: '#3A2E60', pants: '#1A1430', boots: '#1A1430', staff: '#24202E', tip: '#B07CFF', eye: '#C49CFF' },
  LIGHT: { robe: '#F2EADA', robe2: '#E2D8C2', cape: '#F2EADA', hair: '#EAC664', trim: '#D4AE52', pants: '#E2D8C2', boots: '#B08A52', staff: '#D9B04A', tip: '#FFE9A8', eye: '#6A4A2A' },
  NATURE: { robe: '#A08A62', robe2: '#86704C', cape: '#5E8A3A', hair: '#6B4528', trim: '#6B4A2E', pants: '#5E5A3A', boots: '#6B4A2E', staff: '#6B4A2E', tip: '#B6E07A', eye: '#3E6A2A' },
};
const LONG = { ICE: true, SHADOW: true, LIGHT: true };   // ankle-length robes

const matCache = new Map();
function M(key, o) { if (!matCache.has(key)) matCache.set(key, pbr(o)); return matCache.get(key); }
const cloth = (c, gloss = 0.22) => M('cloth' + c + gloss, { color: c, gloss });

/** spikes spread over the top and back of the head (spiky hair) */
function spikes(n, r, len, seed, { yMin = -0.05, back = 0.5 } = {}) {
  const out = []; let s = seed;
  const R = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let k = 0; k < n; k++) {
    const az = (k / n) * PI * 2 + R() * 0.3, el = yMin + R() * (1.05 - yMin);
    let dx = Math.cos(az) * Math.cos(el * PI / 2), dy = Math.sin(el * PI / 2), dz = Math.sin(az) * Math.cos(el * PI / 2);
    if (dz < -0.35 && dy < 0.7) dz *= 0.3;            // keep the face clear
    dz += back * 0.4; const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    const pitch = Math.acos(dy) * 180 / PI, yaw = Math.atan2(dx, dz) * 180 / PI;
    const L = len * (0.75 + R() * 0.5);
    const cone = lathe([[0.1, 0], [0.07, L * 0.5], [0, L]], { seg: 8 });
    out.push(xf(xf(cone, [0, 0, 0], [pitch, 0, 0]), [dx * r * 0.82, dy * r * 0.82, dz * r * 0.82], [0, yaw, 0]));
  }
  return merge(out);
}

/**
 * Build a wizard under `parent`. Returns the rig:
 * { g, body, head, armR, armL, legL, legR, cape, tip, tipIdle, tipHot, ghosts }
 */
export function buildWizard(device, parent, name, seatColor) {
  const C = WIZ[name] ?? WIZ.FIRE, long = !!LONG[name];
  const g = new pc.Entity('Wizard ' + name); parent.addChild(g);
  const node = (n, par, pos) => { const e = new pc.Entity(n); e.setLocalPosition(...pos); par.addChild(e); return e; };
  const body = node('Body', g, [0, 0, 0]);
  const hips = node('Hips', body, [0, 0.42, 0]);
  const legL = node('Leg L', hips, [-0.12, 0, 0]), legR = node('Leg R', hips, [0.12, 0, 0]);
  const torso = node('Torso', body, [0, 0, 0]);
  const head = node('Head', torso, [0, 1.06, 0]);
  const armR = node('Arm R', torso, [0.27, 0.96, 0]), armL = node('Arm L', torso, [-0.27, 0.96, 0]);
  const cape = node('Cape', torso, [0, 1.0, 0.1]);

  const skin = M('skin', { color: SKIN, gloss: 0.35, emissive: '#F4B89A', glow: 0.12 });
  const robe = cloth(C.robe), robe2 = cloth(C.robe2), trim = cloth(C.trim, 0.3), hairM = M('hair' + name, { color: C.hair, gloss: 0.45 });
  const boots = M('boots' + C.boots, { color: C.boots, gloss: 0.4 }), pants = cloth(C.pants);
  const gold = M('gold', { color: '#D9B04A', metal: 0.85, gloss: 0.65 });
  const wood = M('wood' + C.staff, { color: C.staff, gloss: 0.3, metal: name === 'STORM' || name === 'LIGHT' ? 0.8 : 0 });
  const eyeM = name === 'SHADOW' ? M('eyeGlow', { color: C.eye, emissive: C.eye, glow: 3, unlit: true }) : M('eye' + C.eye, { color: '#2A1E24', gloss: 0.8 });
  const capeM = M('cape' + C.cape, { color: C.cape, gloss: 0.2, twoSided: true });
  const B = {}; const add = (bone, geo, mat, shadows = true) => { (B[bone.name] ??= { bone, b: batcher(device, bone, 'Mesh') }).b.add(geo, mat, shadows); };

  // legs + boots (hidden under long robes except the toes)
  for (const leg of [legL, legR]) {
    add(leg, xf(capsule(0.085, 0.36, 10), [0, -0.16, 0]), pants);
    add(leg, xf(sphere(0.12, 14), [0, -0.37, -0.04], [0, 0, 0], [0.95, 0.75, 1.35]), boots);
    if (!long) add(leg, xf(torus(0.1, 0.03, { seg: 14, sides: 6 }), [0, -0.27, 0]), name === 'STORM' ? gold : boots);
  }
  // robe / tunic
  const tunic = long
    ? [[0.44, 0.05], [0.43, 0.1], [0.37, 0.35], [0.29, 0.65], [0.24, 0.85], [0.25, 0.96], [0.16, 1.05], [0.07, 1.09]]
    : [[0.36, 0.28], [0.35, 0.33], [0.3, 0.5], [0.26, 0.68], [0.23, 0.86], [0.25, 0.96], [0.16, 1.05], [0.07, 1.09]];
  add(torso, lathe(tunic, { seg: 28 }), robe);
  const hemY = tunic[0][1];
  add(torso, xf(torus(tunic[0][0] - 0.01, name === 'ICE' ? 0.06 : 0.03, { seg: 28, sides: 8 }), [0, hemY + 0.03, 0]), name === 'ICE' ? trim : (name === 'LIGHT' ? gold : robe2));
  // belt / sash
  const beltY = long ? 0.66 : 0.62, beltR = long ? 0.285 : 0.27;
  add(torso, xf(torus(beltR, name === 'LIGHT' ? 0.05 : 0.035, { seg: 28, sides: 8 }), [0, beltY, 0]), name === 'LIGHT' || name === 'STORM' ? gold : trim);
  if (name !== 'SHADOW') add(torso, xf(box(0.1, 0.09, 0.04), [0, beltY, -beltR - 0.02]), gold);
  // front placket / trim line
  if (name === 'STORM' || name === 'LIGHT') add(torso, xf(box(0.05, 0.5, 0.02), [0, 0.8, -0.235], [-12, 0, 0]), gold);
  if (name === 'NATURE') for (const s of [-1, 1]) add(torso, xf(lathe([[0.06, 0], [0.04, 0.12], [0, 0.16]], { seg: 6 }), [s * 0.08, 0.98, -0.2], [100, s * 20, 0]), cloth(C.cape));
  // collar: fur (ICE), hood folded down (FIRE), scarf (STORM)
  if (name === 'ICE') add(torso, xf(torus(0.16, 0.06, { seg: 20, sides: 8 }), [0, 1.04, 0]), trim);
  if (name === 'FIRE' || name === 'NATURE') add(torso, xf(torus(0.17, 0.07, { seg: 20, sides: 8 }), [0, 1.04, 0.03], [8, 0, 0]), name === 'FIRE' ? cloth(C.cape) : cloth(C.cape));
  if (name === 'STORM') add(torso, xf(torus(0.15, 0.065, { seg: 20, sides: 8 }), [0, 1.04, 0]), cloth(C.cape));

  // head
  add(head, xf(sphere(0.35, 28), [0, 0.33, 0], [0, 0, 0], [1, 0.94, 0.97]), name === 'SHADOW' ? M('voidFace', { color: '#120E1C', gloss: 0.2 }) : skin);
  const eyeY = 0.29, eyeZ = -0.305;
  for (const s of [-1, 1]) {
    add(head, xf(sphere(0.062, 12), [s * 0.125, eyeY, eyeZ], [0, 0, 0], name === 'SHADOW' ? [1.1, 0.55, 0.4] : [0.85, 1.2, 0.5]), eyeM, false);
    if (name !== 'SHADOW') {
      add(head, xf(sphere(0.022, 8), [s * 0.125 + 0.018, eyeY + 0.035, eyeZ - 0.03]), M('white', { color: '#FFFFFF', emissive: '#FFFFFF', glow: 0.6 }), false);
      add(head, xf(sphere(0.05, 10), [s * 0.2, 0.2, -0.27], [0, 0, 0], [1, 0.6, 0.3]), M('blush', { color: '#F59A8E', gloss: 0.2 }), false);
    }
  }
  if (name !== 'SHADOW') add(head, xf(torus(0.035, 0.009, { arc: 180, seg: 10, sides: 4 }), [0, 0.185, -0.335], [90, 0, 0]), M('mouth', { color: '#7A3A34' }), false);
  // ears (hidden by long hair / hoods)
  if (name === 'FIRE' || name === 'STORM') for (const s of [-1, 1]) add(head, xf(sphere(0.06, 10), [s * 0.34, 0.3, 0], [0, 0, 0], [0.5, 1, 0.8]), skin);

  // hair / hood / hat per wizard
  const dome = (r, y, z, tilt = -18) => xf(sphere(r, 24), [0, y, z], [tilt, 0, 0], [1, 0.9, 1]);
  if (name === 'FIRE') {
    add(head, dome(0.37, 0.4, 0.05), hairM);
    add(head, xf(spikes(15, 0.38, 0.3, 11, { yMin: 0.1, back: 0.6 }), [0, 0.38, 0.02]), hairM);
    add(head, xf(lathe([[0.09, 0], [0.05, 0.12], [0, 0.18]], { seg: 6 }), [0.08, 0.58, -0.28], [-60, 0, -20]), hairM);  // fringe
    add(head, xf(lathe([[0.09, 0], [0.05, 0.12], [0, 0.18]], { seg: 6 }), [-0.1, 0.58, -0.28], [-60, 0, 25]), hairM);
  } else if (name === 'STORM') {
    add(head, dome(0.37, 0.4, 0.05), hairM);
    add(head, xf(spikes(13, 0.38, 0.4, 5, { yMin: 0.25, back: 1.0 }), [0, 0.38, 0.04]), hairM);
    add(head, xf(lathe([[0.08, 0], [0.04, 0.18], [0, 0.3]], { seg: 6 }), [0.1, 0.62, -0.2], [-35, 0, -40]), M('streak', { color: '#E3B53A', gloss: 0.5 }));
  } else if (name === 'ICE') {
    add(head, dome(0.375, 0.38, 0.04, -10), hairM);
    add(head, lathe([[0.36, 0.42], [0.39, 0.2], [0.37, -0.1], [0.33, -0.45], [0.27, -0.6]], { seg: 20, arc: PI * 1.25, start: PI * 0.875 }), M('hairS', { color: C.hair, gloss: 0.45, twoSided: true }), false);
    for (const s of [-1, 1]) add(head, xf(capsule(0.07, 0.62, 8), [s * 0.3, 0.05, -0.12], [-6, 0, s * 4]), hairM);  // front locks
  } else if (name === 'LIGHT') {
    add(head, dome(0.37, 0.4, 0.05), hairM);
    const curls = [];
    for (let k = 0; k < 16; k++) { const a = (k / 16) * PI * 2, up = k % 2 ? 0.52 : 0.38; const z = Math.sin(a) * 0.3; if (z < -0.2 && up < 0.5) continue; curls.push(xf(sphere(0.12, 12), [Math.cos(a) * 0.3, up + (k % 3) * 0.03, Math.max(-0.22, z)])); }
    curls.push(xf(sphere(0.13, 12), [0, 0.68, -0.05]), xf(sphere(0.11, 12), [0.14, 0.6, -0.22]), xf(sphere(0.11, 12), [-0.15, 0.6, -0.2]));
    add(head, merge(curls), hairM);
  } else if (name === 'NATURE') {
    add(head, dome(0.375, 0.37, 0.05, -8), hairM);
    const locks = []; for (const s of [-1, 1]) for (let k = 0; k < 3; k++) locks.push(xf(sphere(0.12, 10), [s * (0.3 + k * 0.02), 0.2 - k * 0.15, 0.08 + k * 0.03]));
    add(head, merge(locks), hairM);
    const hatM = M('leafHat', { color: '#5E8A3A', gloss: 0.3, twoSided: true });
    add(head, xf(lathe([[0.66, -0.04], [0.6, 0], [0.45, 0.04], [0.32, 0.06]], { seg: 28 }), [0, 0.56, 0.02], [-6, 0, 0]), hatM);
    add(head, xf(lathe([[0.33, 0], [0.26, 0.2], [0.16, 0.38], [0.08, 0.5], [0, 0.56]], { seg: 20 }), [0, 0.6, 0.05], [-22, 0, 8]), hatM);
    add(head, xf(lathe([[0.05, 0], [0.02, 0.14], [0, 0.18]], { seg: 6 }), [0.1, 1.08, 0.3], [-70, 0, 20]), hatM);
    add(head, xf(torus(0.33, 0.025, { seg: 24, sides: 5 }), [0, 0.62, 0.05], [-6, 0, 0]), M('band', { color: '#6B4A2E' }));
  } else if (name === 'SHADOW') {
    const hoodM = M('hood', { color: C.robe, gloss: 0.18, twoSided: true });
    add(head, xf(lathe([[0.44, -0.12], [0.47, 0.15], [0.43, 0.42], [0.3, 0.62], [0.14, 0.76], [0, 0.82]], { seg: 24, arc: PI * 1.55, start: PI / 2 + PI * 0.225 }), [0, 0.1, 0.02]), hoodM);
    add(head, xf(lathe([[0.16, 0], [0.07, 0.16], [0, 0.26]], { seg: 10 }), [0, 0.86, 0.2], [-50, 0, 0]), hoodM);   // hood tip falls back
    add(head, xf(torus(0.42, 0.04, { arc: 160, seg: 20, sides: 6 }), [0, 0.38, -0.22], [90, 0, 10]), M('hoodRim', { color: C.trim, gloss: 0.2 }));
  }

  // arms: sleeve + hand. Right arm carries the staff (and the glowing tip the effects start from)
  const sleeve = lathe([[0.075, 0.02], [0.085, -0.12], [0.11, -0.3], [0.115, -0.33], [0.07, -0.34]], { seg: 12 });
  add(armR, xf(sleeve, [0, 0, 0], [24, 0, 4]), robe);
  add(armR, xf(sphere(0.07, 10), [0.03, -0.35, -0.15]), skin);
  add(armL, xf(sleeve, [0, 0, 0], [6, 0, -8]), robe);
  add(armL, xf(sphere(0.07, 10), [-0.05, -0.37, -0.04]), skin);
  if (name === 'ICE' || name === 'LIGHT') for (const a of [armR, armL]) add(a, xf(torus(0.11, 0.03, { seg: 14, sides: 6 }), a === armR ? [0.025, -0.3, -0.12] : [-0.04, -0.32, -0.03], a === armR ? [24, 0, 4] : [6, 0, -8]), name === 'ICE' ? trim : gold);
  const S = [0.03, 0, -0.15];                          // staff axis through the right hand
  const staffAt = (geo, y, rot = [0, 0, 0]) => xf(geo, [S[0], y, S[2]], rot);
  const shaft = name === 'FIRE' || name === 'NATURE' || name === 'SHADOW'
    ? lathe([[0.05, -0.82], [0.042, -0.4], [0.052, -0.1], [0.042, 0.3], [0.055, 0.6], [0.06, 0.7]], { seg: 8 })
    : lathe([[0.04, -0.82], [0.04, 0.62], [0.055, 0.66], [0.055, 0.7]], { seg: 10 });
  add(armR, staffAt(shaft, 0), wood);
  let tipY = 0.86;
  const tipGlow = C.tip;
  const glowM = M('glow' + name, { color: tipGlow, emissive: tipGlow, glow: 2.2, gloss: 0.9 });
  if (name === 'FIRE') {           // twisted crook holding a flame
    add(armR, staffAt(torus(0.09, 0.03, { arc: 230, seg: 14, sides: 6 }), 0.8, [90, 0, 0]), wood);
    add(armR, staffAt(lathe([[0.1, 0], [0.11, 0.08], [0.06, 0.2], [0, 0.3]], { seg: 10 }), 0.76), glowM, false);
    tipY = 0.86;
  } else if (name === 'ICE') {     // crystal on a silver cradle
    add(armR, staffAt(torus(0.07, 0.02, { seg: 12, sides: 5 }), 0.7), gold);
    add(armR, staffAt(faceted(lathe([[0, 0], [0.11, 0.12], [0.09, 0.34], [0, 0.48]], { seg: 6 })), 0.68), M('iceCrystal', { color: '#BFE8FF', emissive: '#7FD0FF', glow: 0.9, gloss: 0.95, opacity: 0.85 }));
    tipY = 0.92;
  } else if (name === 'STORM') {   // lightning bolt
    const seg = (a, b, w) => { const dx = b[0] - a[0], dy = b[1] - a[1]; return xf(box(w, Math.hypot(dx, dy) + w * 0.6, 0.05), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0], [0, 0, -Math.atan2(dx, dy) * 180 / PI]); };
    const bolt = merge([seg([0, 0], [0.1, 0.16], 0.07), seg([0.1, 0.16], [-0.03, 0.2], 0.07), seg([-0.03, 0.2], [0.09, 0.4], 0.06)]);
    add(armR, staffAt(bolt, 0.8), M('bolt', { color: '#FFD84A', emissive: '#FFC830', glow: 1.4, metal: 0.4, gloss: 0.7 }));
    tipY = 0.98;
  } else if (name === 'SHADOW') {  // gnarled crook with a void orb
    add(armR, staffAt(torus(0.12, 0.035, { arc: 260, seg: 16, sides: 6 }), 0.84, [90, 0, 0]), wood);
    tipY = 0.84;
  } else if (name === 'LIGHT') {   // golden ring
    add(armR, staffAt(torus(0.16, 0.03, { seg: 24, sides: 8 }), 0.88, [90, 90, 0]), gold);
    add(armR, staffAt(sphere(0.05, 10), 0.7), gold);
    tipY = 0.88;
  } else if (name === 'NATURE') {  // branch with leaves
    const leafM = M('leaf', { color: '#6FA84A', gloss: 0.35, twoSided: true });
    for (let k = 0; k < 4; k++) add(armR, staffAt(xf(sphere(0.07, 8), [0, 0, 0], [0, 0, 0], [0.5, 0.15, 1]), 0.62 + k * 0.07, [20 * (k % 2 ? 1 : -1), k * 90, 30]), leafM);
    add(armR, staffAt(torus(0.08, 0.025, { arc: 200, seg: 12, sides: 5 }), 0.75, [90, 0, 0]), wood);
    tipY = 0.82;
  }
  // cape (open shell behind the shoulders, pivots at the collar)
  const capeLen = name === 'STORM' ? 0.55 : long ? 0.9 : 0.75;
  const capeProfile = [[0.17, 0.02], [0.26, -0.12], [0.33, -capeLen * 0.55], [0.38, -capeLen]];
  if (name === 'FIRE' || name === 'NATURE' || name === 'STORM' || name === 'SHADOW' || name === 'LIGHT' || name === 'ICE') {
    add(cape, xf(lathe(capeProfile, { seg: 16, arc: PI * 1.1, start: PI * 0.95 }), [0, 0, -0.08]), capeM);
  }
  for (const k in B) B[k].b.build();

  // glowing staff tip: a small bright core the cast effects start from
  const tipIdle = M('tipI' + name, { color: tipGlow, emissive: tipGlow, glow: 2.4, unlit: true });
  const tipHot = M('tipH' + name, { color: tipGlow, emissive: tipGlow, glow: 6, unlit: true });
  const tip = meshEntity(device, armR, sphere(0.07, 12), tipIdle, 'Staff Tip', { shadows: false });
  tip.setLocalPosition(S[0], tipY, S[2]);
  if (name === 'SHADOW') { tip.setLocalScale(1.6, 1.6, 1.6); }

  // soft contact shadow + the owner's colour ring on the floor
  const ringM = M('ring' + seatColor, { color: seatColor, emissive: seatColor, glow: 0.8, opacity: 0.55, unlit: true });
  meshEntity(device, g, xf(torus(0.62, 0.025, { seg: 40, sides: 4 }), [0, 0.02, 0], [0, 0, 0], [1, 0.3, 1]), ringM, 'Ground Ring', { shadows: false, receive: false });

  // dash afterimages: 3 simple silhouettes in the element colour
  const ghostM = new pc.StandardMaterial(); ghostM.diffuse = new pc.Color(0, 0, 0); ghostM.emissive = new pc.Color().fromString(tipGlow);
  ghostM.useLighting = false; ghostM.blendType = pc.BLEND_ADDITIVE; ghostM.depthWrite = false; ghostM.opacity = 0.35; ghostM.update();
  const sil = merge([lathe(long ? [[0.42, 0.05], [0.3, 0.6], [0.2, 1.05], [0, 1.1]] : [[0.36, 0.28], [0.26, 0.7], [0.2, 1.05], [0, 1.1]], { seg: 14 }), xf(sphere(0.36, 14), [0, 1.4, 0])]);
  const ghosts = [];
  for (let k = 0; k < 3; k++) { const e = meshEntity(device, parent, sil, ghostM.clone(), 'Dash Ghost', { shadows: false, receive: false }); e.enabled = false; ghosts.push({ e, t: 0 }); }

  return { g, body, torso, hips, head, armR, armL, legL, legR, cape, tip, tipIdle, tipHot, ghosts };
}

const wrap = (a) => ((a + 540) % 360) - 180;

/**
 * Per-frame pose. st holds the smoothed state between frames.
 * input: { dt, t, x, y, vx, vy, yaw (deg, target), cast (0..1 or 0), dashing, ended: 'win'|'lose'|null, seat }
 */
export function poseWizard(w, st, i) {
  const { dt, t } = i;
  st.yaw ??= i.yaw; st.phase ??= 0; st.lx ??= 0; st.lz ??= 0; st.endT ??= 0; st.ghostT ??= 0; st.gi ??= 0;
  // smooth turning (shortest way round)
  st.yaw += wrap(i.yaw - st.yaw) * Math.min(1, dt * 16);
  const speed = Math.hypot(i.vx, i.vy), run = Math.min(1, speed / 5);
  // velocity in the body's frame (front is -z): forward / right components
  const yr = st.yaw * PI / 180, fx = -Math.sin(yr), fz = -Math.cos(yr);
  const fwd = (i.vx * fx + i.vy * fz) / Math.max(speed, 1e-3) * run, right = (i.vx * -fz + i.vy * fx) / Math.max(speed, 1e-3) * run;
  st.lx += (-fwd * 9 - st.lx) * Math.min(1, dt * 10);
  st.lz += (-right * 8 - st.lz) * Math.min(1, dt * 10);
  st.phase += dt * (4 + speed * 2.2) * (run > 0.05 ? 1 : 0);
  const sw = Math.sin(st.phase), stride = run * 34;
  const breathe = Math.sin(t * 2.3 + i.seat) * 0.5 + 0.5;

  let lean = st.lx, roll = st.lz, bob = run * Math.abs(Math.sin(st.phase)) * 0.06, armSwing = 0, headNod = breathe * 2 - 1, legA = sw * stride;
  let armLz = -6 - breathe * 2, armRx = 0, jump = 0, sq = 1 + breathe * 0.012;
  if (i.dashing) { lean -= 16; bob = 0.06; legA = 0; }
  // cast: wind-up, strike forward, settle
  if (i.cast > 0) {
    const c = i.cast;
    if (c < 0.2) armRx = 30 * (c / 0.2);
    else if (c < 0.45) { armRx = 30 - 115 * ((c - 0.2) / 0.25); lean -= 10 * ((c - 0.2) / 0.25); }
    else { armRx = -85 * (1 - (c - 0.45) / 0.55); lean -= 10 * (1 - (c - 0.45) / 0.55); }
  }
  // end of match: winner hops with the staff raised, the others slump
  if (i.ended) {
    st.endT += dt;
    if (i.ended === 'win') { jump = Math.abs(Math.sin(st.endT * 6)) * 0.22; armRx = -150 + Math.sin(st.endT * 12) * 10; armLz = -120; legA = 0; headNod = -6; }
    else { headNod = 16; lean = 8; armLz = -2; armRx = 12; bob = 0; legA = 0; sq = 0.97; }
  } else st.endT = 0;

  w.body.setLocalEulerAngles(lean, st.yaw, roll);
  w.body.setLocalPosition(0, bob + jump, 0);
  w.torso.setLocalScale(1, sq, 1);
  w.head.setLocalEulerAngles(headNod + Math.sin(t * 1.3 + i.seat) * 1.5, Math.sin(t * 0.7 + i.seat) * 4, 0);
  w.legL.setLocalEulerAngles(legA, 0, 0); w.legR.setLocalEulerAngles(-legA, 0, 0);
  armSwing = -sw * stride * 0.7;
  w.armL.setLocalEulerAngles(armSwing, 0, armLz);
  w.armR.setLocalEulerAngles(armRx + sw * stride * 0.25 + (i.ended ? 0 : Math.sin(t * 2.3 + i.seat) * 2), 0, 4);
  w.tip.render.material = i.cast > 0 || i.ended === 'win' ? w.tipHot : w.tipIdle;
  const ts = i.cast > 0 ? 1.5 : 1 + Math.sin(t * 4 + i.seat) * 0.08; w.tip.setLocalScale(ts, ts, ts);
  // cape trails behind with speed, flutters, flicks up on a cast or dash
  const flap = Math.sin(t * 9 + i.seat * 2) * (3 + run * 6);
  const capeA = -(6 + run * 38 + (i.dashing ? 22 : 0) + (i.cast > 0 ? 14 : 0)) + flap + st.lx * 0.5;
  w.cape.setLocalEulerAngles(capeA, 0, -st.lz * 0.6);
  // dash afterimages
  st.ghostT -= dt;
  if (i.dashing && st.ghostT <= 0) {
    st.ghostT = 0.05; const gh = w.ghosts[st.gi++ % w.ghosts.length];
    gh.t = 0.3; gh.e.enabled = true; gh.e.setLocalScale(w.g.getLocalScale()); gh.e.setLocalPosition(i.x, bob, i.y); gh.e.setLocalEulerAngles(lean, st.yaw, 0);
  }
  for (const gh of w.ghosts) {
    if (!gh.e.enabled) continue;
    gh.t -= dt; if (gh.t <= 0) { gh.e.enabled = false; continue; }
    const m = gh.e.render.meshInstances[0].material; m.opacity = 0.32 * (gh.t / 0.3); m.update();
  }
}
