// Simple AI. Same stats and rules as the player; difficulty only changes how quickly
// and how accurately it decides (config.ai). Works in goal frames, so the same logic plays
// a DUEL wall, a triangle edge or a square edge.
import { v, add, sub, scale, dot, len, norm, clamp, rotate } from './vec.js';
import { orbInBlastRange, zoneOf } from './match.js';
import { canCast, SLOT_KEYS } from './spells.js';
import { goalFrame } from './arena.js';

export function createAI(m, id, difficulty = 'NORMAL') {
  const d = m.cfg.ai[difficulty] ?? m.cfg.ai.NORMAL;
  return { id, d, timer: 0, move: v(), aimPoint: null, wantBlast: false, wantDash: false };
}

// The opponent to shoot at: the one whose goal is least covered by its keeper, with a small
// preference for goals nearer the orb. DUEL has only one choice.
function pickTarget(m, p, d) {
  const A = m.arena;
  let best = null, bestScore = -Infinity;
  for (const q of m.players) {
    if (q === p || q.out) continue;
    const g = A.goals[q.seat];
    const keeper = goalFrame(g, q.pos);
    let score = Math.abs(keeper.lat) + keeper.depth * 0.3 - len(sub(m.orb.pos, g.mid)) * 0.15;
    if (m.lives && d.focusLowLives) score += (m.rules.lives - q.lives) * d.focusLowLives; // finish off the weakest
    if (score > bestScore) { bestScore = score; best = q; }
  }
  return best;
}

/** Returns this step's input for the AI-controlled player. */
export function thinkAI(ai, m) {
  const p = m.players.find((x) => x.id === ai.id);
  const out = { move: ai.move, aimPoint: ai.aimPoint, blast: false, dash: false };
  if (p.out) return { move: v() };
  ai.timer -= m.cfg.sim.dt;
  if (ai.timer > 0) return out;
  ai.timer = ai.d.reaction; // re-plan only every `reaction` seconds

  const A = m.arena, { orb } = m, gh = A.goalHalfWidth;
  const G = A.goals[p.seat];
  const opp = pickTarget(m, p, ai.d);
  const GO = A.goals[opp.seat];
  // shoot at the half of the goal the defender is not covering (decision quality only)
  const oppLat = goalFrame(GO, opp.pos).lat;
  const lat = m.rng() < ai.d.lead * 2 ? (oppLat >= 0 ? -1 : 1) * gh * 0.55 : (m.rng() - 0.5) * gh;
  const oppGoal = add(GO.mid, scale(GO.t, lat));
  const predicted = add(orb.pos, scale(orb.vel, ai.d.lead));
  const z = zoneOf(A, p.seat, m.cfg.player.radius);
  const inMine = zoneOf(A, p.seat, 0).contains(orb.pos);
  const threat = orb.visible && (inMine || dot(orb.vel, G.n) < -0.5);

  let target;
  if (!orb.visible) target = add(G.mid, scale(G.n, 3.5));
  else if (threat) target = add(predicted, scale(norm(sub(predicted, oppGoal)), 0.8)); // get behind the orb
  else target = add(add(G.mid, scale(G.n, 3.5)), scale(G.t, clamp(goalFrame(G, orb.pos).lat * 0.5, -gh, gh)));

  target = z.clamp(target);
  const toT = sub(target, p.pos);
  ai.move = len(toT) > 0.2 ? norm(toT) : v();
  out.move = ai.move;

  // aim at the opponent goal with difficulty-based error
  const err = (m.rng() - 0.5) * 2 * ai.d.aimErrorDeg * Math.PI / 180;
  // push direction that turns the orb's current motion toward the target
  const want = norm(sub(oppGoal, orb.pos));
  const force = m.cfg.blast.force;
  const sideKeep = sub(orb.vel, scale(want, dot(orb.vel, want))); // survives the push
  const aimDir = rotate(norm(sub(scale(want, force), sideKeep)), err);
  ai.aimPoint = add(p.pos, scale(aimDir, 5));
  out.aimPoint = ai.aimPoint;

  if (orb.visible && p.cd.blast <= 0 && orbInBlastRange(m, p)) out.blast = true;
  // dash to close distance, but never straight into the orb (a dash ends ~3 m later)
  const dashLen = m.cfg.player.dash.distance;
  if (p.cd.dash <= 0 && threat && len(toT) > dashLen + 1 && len(sub(orb.pos, p.pos)) > dashLen + 1.5 && m.rng() < ai.d.dashUse) out.dash = true;
  // spellUse = chance to answer a given situation with a spell; one roll per situation
  // (re-rolled after `spellRethink` s), not one roll per think tick.
  const sp = m.elapsed >= (ai.spellGate ?? 0) ? chooseSpell(m, p, G, GO, inMine) : null;
  if (sp) {
    const use = m.rng() < ai.d.spellUse;
    ai.spellGate = m.elapsed + (use ? 0 : m.cfg.ai.spellRethink);
    if (use) {
      out.cast = [SLOT_KEYS[p.spells.indexOf(sp.name)]];
      if (sp.aimPoint) { out.aimPoint = sp.aimPoint; out.blast = false; }
    }
  }
  return out;
}

// time until the orb reaches goal g's line and where along it, if it is heading there
function arrival(orb, g) {
  const toward = -dot(orb.vel, g.n);
  const f = goalFrame(g, orb.pos);
  if (toward <= 0.1) return { toward, t: Infinity, lat: f.lat };
  const t = f.depth / toward;
  return { toward, t, lat: f.lat + dot(orb.vel, g.t) * t };
}

// One spell per decision, chosen by simple situational rules. The simulation still
// validates range, target and cooldown exactly as it does for the player.
function chooseSpell(m, p, G, GO, inMine) {
  const A = m.arena, { orb } = m;
  const gh = A.goalHalfWidth;
  const speed = len(orb.vel);
  const own = arrival(orb, G), opp = arrival(orb, GO);
  // danger = a shot that will actually reach my goal mouth soon, and I can't BLAST it
  const danger = own.toward > 3 && own.t < m.cfg.ai.dangerTime && Math.abs(own.lat) < gh + 0.5 && !orbInBlastRange(m, p);
  const attacking = opp.toward > 4;
  const ready = (n) => p.spells.includes(n) && canCast(m, p, n);
  if (danger) {
    if (ready('FREEZE')) return { name: 'FREEZE' };
    if (ready('REVERSE')) return { name: 'REVERSE' };
    if (ready('SHIELD')) return { name: 'SHIELD', aimPoint: add(add(G.mid, scale(G.n, 2.5)), scale(G.t, clamp(goalFrame(G, orb.pos).lat, -gh - 1, gh + 1))) };
  }
  if (attacking) {
    if (ready('CURVE') && Math.abs(opp.lat) > gh) return { name: 'CURVE', aimPoint: GO.mid };
    if (ready('BOOST') && Math.abs(opp.lat) < gh * 1.1) return { name: 'BOOST' };
  }
  if (!inMine && own.toward <= 0) {
    if (ready('GRAB') && speed < 6) return { name: 'GRAB' };
    if (ready('WARP') && speed < 3) {
      const spot = zoneOf(A, p.seat, m.cfg.orb.radius).clamp(add(p.pos, scale(G.n, 1.6)));
      return { name: 'WARP', aimPoint: spot };
    }
  }
  return null;
}
