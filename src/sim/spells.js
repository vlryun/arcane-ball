// Special spells. Spells act only on the orb and the arena, never on characters (rule).
import { passive } from '../config.js';
import { v, add, sub, scale, dot, len, norm, rotate } from './vec.js';
import { zoneOf, zoneCenter, insideArena, clampToArena, goalFrame } from './arena.js';

export const SPECIALS = ['GRAB', 'REVERSE', 'FREEZE', 'SHIELD', 'BOOST', 'WARP', 'CURVE'];
export const SLOT_KEYS = ['Q', 'E', 'R'];

export { zoneOf, zoneCenter };

/** Random distinct picks, e.g. the AI's three specials for a match. */
export function pickSpells(rng, n = 3) {
  const pool = [...SPECIALS];
  const out = [];
  while (out.length < n) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return out;
}

export function specialRange(m, p) {
  let r = m.cfg.spells.range;
  const P = m.cfg.wizards[p.wizard];
  if (P?.nearGoalSpellRange) {
    const ownGoal = m.arena.goals[p.seat].mid;
    if (len(sub(p.pos, ownGoal)) <= P.nearGoalDistance) r *= P.nearGoalSpellRange; // ICE passive
  }
  return r;
}
export const orbInSpellRange = (m, p) =>
  m.orb.visible && len(sub(m.orb.pos, p.pos)) - m.cfg.orb.radius <= specialRange(m, p);
export const spellCooldown = (m, p, name) =>
  m.cfg.spells[name].cooldown * passive(m.cfg, p.wizard, 'specialCooldown'); // SHADOW passive

/** Whether a spell could be cast right now (for HUD hints and the AI). */
export function canCast(m, p, name) {
  if (!m.orb.visible || (p.cd.spells[name] ?? 0) > 0) return false;
  return name === 'SHIELD' || orbInSpellRange(m, p);
}

/** Where a SHIELD may stand: inside the walls and not over any goal mouth. */
export function shieldSpotOk(m, p, pt) {
  if (len(sub(pt, p.pos)) > m.cfg.spells.SHIELD.maxDistance) return 'range';
  if (!insideArena(m.arena, pt, 0.6)) return 'target';
  for (const g of m.arena.goals) {
    const f = goalFrame(g, pt);
    if (f.depth < 1.2 && Math.abs(f.lat) < m.arena.goalHalfWidth + 0.5) return 'target';
  }
  return null;
}
/** Where a WARP may send the orb: the caster's own zone, not on top of a participant. */
export function warpSpotOk(m, p, pt) {
  if (!zoneOf(m.arena, p.seat, m.cfg.orb.radius).contains(pt)) return false;
  return !m.players.some((q) => !q.out && len(sub(q.pos, pt)) < m.cfg.player.radius + m.cfg.orb.radius);
}

/**
 * Cast one special. State changes apply immediately; pushing forces go into `forces`
 * and are summed with BLASTs by the caller. Fails (no cooldown spent) with a reason.
 */
export function castSpell(m, p, name, aimPoint, forces, ev) {
  const S = m.cfg.spells, O = m.cfg.orb, orb = m.orb;
  const fail = (reason) => { ev.push({ type: 'spellFail', id: p.id, spell: name, reason }); return false; };
  if (!orb.visible) return fail('noOrb');
  if (name !== 'SHIELD' && !orbInSpellRange(m, p)) return fail('range');

  switch (name) {
    case 'GRAB':
      if (orb.frozen) return fail('frozen');
      forces.push(scale(norm(sub(p.pos, orb.pos)), S.GRAB.force));
      break;
    case 'REVERSE':
      if (orb.frozen) orb.saved = scale(orb.saved, -1); // reverses the stored motion
      else orb.vel = scale(orb.vel, -1);
      break;
    case 'FREEZE':
      if (orb.frozen) return fail('frozen');
      orb.frozen = true; orb.freezeT = S.FREEZE.duration;
      orb.saved = orb.vel; orb.vel = v();
      break;
    case 'SHIELD': {
      if (!aimPoint) return fail('target');
      const bad = shieldSpotOk(m, p, aimPoint);
      if (bad) return fail(bad);
      const d = sub(aimPoint, p.pos);
      const dir = len(d) > 0.3 ? norm(d) : p.aim;
      const perp = v(-dir.y, dir.x);
      const half = S.SHIELD.length / 2;
      const clampPt = (q) => clampToArena(m.arena, q, 0);
      m.shields.push({ a: clampPt(add(aimPoint, scale(perp, half))), b: clampPt(sub(aimPoint, scale(perp, half))), t: S.SHIELD.duration, owner: p.id });
      break;
    }
    case 'BOOST': {
      if (orb.frozen) return fail('frozen');
      const sp = len(orb.vel);
      const dir = sp > 0.5 ? norm(orb.vel) : p.aim;
      orb.vel = scale(dir, sp + S.BOOST.add); // the max-speed cap still applies in stepOrb
      break;
    }
    case 'WARP': {
      if (!aimPoint) return fail('target');
      if (!warpSpotOk(m, p, aimPoint)) return fail('target'); // own zone only, never into a goal, wall or outside
      ev.push({ type: 'warp', id: p.id, from: { ...orb.pos }, to: { x: aimPoint.x, y: aimPoint.y } });
      orb.pos = v(aimPoint.x, aimPoint.y); // velocity kept
      break;
    }
    case 'CURVE': {
      if (orb.frozen) return fail('frozen');
      if (len(orb.vel) < 0.5) return fail('target');
      let sign = 1;
      if (aimPoint) {
        const rel = sub(aimPoint, orb.pos);
        sign = orb.vel.x * rel.y - orb.vel.y * rel.x >= 0 ? 1 : -1; // bend toward the cursor side
      }
      orb.curve = { t: S.CURVE.duration, sign };
      break;
    }
    default:
      return fail('unknown');
  }
  p.cd.spells[name] = spellCooldown(m, p, name);
  orb.stall = 0;
  ev.push({ type: 'spell', id: p.id, spell: name, x: orb.pos.x, y: orb.pos.y });
  return true;
}

/** Freeze timer, curve force, shield lifetimes. Returns true while the orb is frozen. */
export function updateOrbEffects(m, dt) {
  const orb = m.orb, S = m.cfg.spells;
  m.shields = m.shields.filter((s) => (s.t -= dt) > 0);
  if (orb.frozen) {
    orb.freezeT -= dt;
    if (orb.freezeT > 0) return true;
    orb.frozen = false; orb.vel = orb.saved; orb.saved = null; // resume previous direction & speed
  }
  if (orb.curve) {
    orb.curve.t -= dt;
    const sp = len(orb.vel);
    if (sp > 0.3) {
      const perp = rotate(norm(orb.vel), orb.curve.sign * Math.PI / 2);
      orb.vel = scale(norm(add(orb.vel, scale(perp, S.CURVE.accel * dt))), sp); // bend, not speed up
    }
    if (orb.curve.t <= 0) orb.curve = null;
  }
  return false;
}

export function clearOrbEffects(m) {
  const orb = m.orb;
  orb.frozen = false; orb.saved = null; orb.freezeT = 0; orb.curve = null;
  m.shields = [];
}

/** SHIELD walls reflect the orb physically. */
export function collideShields(m) { // returns the index of the shield hit, or -1
  let hit = -1;
  const orb = m.orb, r = m.cfg.orb.radius, e = m.cfg.orb.wallRestitution;
  const half = m.cfg.spells.SHIELD.thickness / 2;
  for (const [idx, s] of m.shields.entries()) {
    const ab = sub(s.b, s.a);
    const t = Math.max(0, Math.min(1, dot(sub(orb.pos, s.a), ab) / dot(ab, ab)));
    const c = add(s.a, scale(ab, t));
    const d = sub(orb.pos, c);
    const dist = len(d), minD = r + half;
    if (dist >= minD || dist < 1e-9) continue;
    const n = scale(d, 1 / dist);
    orb.pos = add(c, scale(n, minD));
    const vn = dot(orb.vel, n);
    if (vn < 0) { orb.vel = sub(orb.vel, scale(n, (1 + e) * vn)); hit = idx; }
  }
  return hit;
}
