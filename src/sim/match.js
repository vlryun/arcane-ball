// Match simulation for every mode. Pure data + fixed-step update; no rendering or DOM here.
import { CONFIG, passive } from '../config.js';
import { v, add, sub, scale, dot, len, norm, clamp, rotate, fromAngle, mulberry32 } from './vec.js';
import { SPECIALS, SLOT_KEYS, castSpell, updateOrbEffects, clearOrbEffects, collideShields } from './spells.js';
import { buildArena, zoneOf, zoneCenter, MODES, clampToPlanes, THEMES, buildHazards, crystalState } from './arena.js';
export { zoneOf, zoneCenter, MODES, THEMES, crystalState };

/**
 * @param {object} [opts]
 * @param {'DUEL'|'TRINITY'|'CHAOS'} [opts.mode]
 * @param {'GRAND_HALL'|'RIFT'|'FROST'|'VOID'|'CRYSTAL'} [opts.arena] theme (gimmick)
 * @param {object} [opts.config]
 * @param {number} [opts.seed]
 * @param {{id:string, wizard:string, seat?:number, side?:-1|1, spells?:string[]}[]} [opts.players]
 *   seat = goal/zone index (DUEL also accepts side -1 left / 1 right); defaults to list order
 * @param {boolean} [opts.kickoff] launch the orb at start (default true)
 */
export function createMatch(opts = {}) {
  const cfg = opts.config ?? CONFIG;
  const mode = opts.mode ?? 'DUEL';
  const A = buildArena(mode, cfg);
  const theme = opts.arena ?? 'GRAND_HALL';
  if (!THEMES.includes(theme)) throw new Error('Unknown arena ' + theme);
  const rules = cfg.match[mode];
  const defs = opts.players ?? [
    { id: 'you', wizard: 'FIRE', side: -1 },
    { id: 'ai', wizard: 'ICE', side: 1 },
  ];
  if (defs.length !== A.seats) throw new Error(`${mode} needs ${A.seats} participants`);
  if (new Set(defs.map((p) => p.wizard)).size !== defs.length) {
    throw new Error('Each participant must use a different wizard');
  }
  for (const d of defs) {
    const sp = d.spells ?? [];
    if (sp.length > 3 || new Set(sp).size !== sp.length || sp.some((n) => !SPECIALS.includes(n))) {
      throw new Error('Pick up to 3 different special spells');
    }
  }
  const seatOf = (d, i) => d.seat ?? (d.side !== undefined ? (d.side < 0 ? 0 : 1) : i);
  if (new Set(defs.map(seatOf)).size !== defs.length) throw new Error('Seats must differ');
  const m = {
    cfg, mode, arena: A, rules, lives: !!rules.lives,
    theme, hazards: buildHazards(theme, A, cfg),
    players: defs.map((p, i) => {
      const seat = seatOf(p, i), g = A.goals[seat];
      return {
        ...p, seat,
        side: mode === 'DUEL' ? (seat === 0 ? -1 : 1) : undefined,
        pos: zoneCenter(A, seat),
        vel: v(), aim: v(g.n.x, g.n.y),
        score: 0, lives: rules.lives ?? null, out: false, place: null,
        spells: p.spells ?? [],
        cd: { blast: 0, dash: 0, spells: Object.fromEntries((p.spells ?? []).map((n) => [n, 0])) },
        dashT: 0, dashDir: v(),
      };
    }),
    time: rules.duration, elapsed: 0,
    phase: 'play', overtime: false, winner: null, ranking: null,
    goalTimer: 0, lastConceder: null,
    speedMult: cfg.orb.speedPhases[0],
    rng: mulberry32(opts.seed ?? 1),
    orb: { pos: v(), vel: v(), stall: 0, visible: true, frozen: false, saved: null, freezeT: 0, curve: null, touch: null, inPortal: -1 },
    shields: [],
  };
  if (opts.kickoff !== false) m.orb.vel = scale(towardRandomGoal(m, 50), cfg.orb.kickoffSpeed);
  return m;
}

export const alivePlayers = (m) => m.players.filter((p) => !p.out);
/** Goal edges still open (an eliminated participant's goal is sealed by a permanent barrier). */
const goalOpen = (m, seat) => !m.players.some((p) => p.seat === seat && p.out);

// direction from the centre toward a random open goal, spread ±spreadDeg/2
function towardRandomGoal(m, spreadDeg) {
  const open = alivePlayers(m).map((p) => p.seat).sort((a, b) => a - b);
  const seat = open[Math.min(open.length - 1, Math.floor(m.rng() * open.length))];
  const ang = (m.rng() - 0.5) * (spreadDeg * Math.PI / 180);
  return rotate(scale(m.arena.goals[seat].n, -1), ang);
}

export const maxOrbSpeed = (m) => m.cfg.orb.baseMaxSpeed * m.speedMult;
export const blastRange = (m, p) => m.cfg.blast.range * passive(m.cfg, p.wizard, 'blastRange');
export const orbInBlastRange = (m, p) =>
  len(sub(m.orb.pos, p.pos)) - m.cfg.orb.radius <= blastRange(m, p);

/**
 * Advance one fixed step.
 * inputs[id] = { move:{x,y}, aimPoint:{x,y}, blast:boolean, dash:boolean, cast:('Q'|'E'|'R')[] }
 * blast/dash/cast are one-shot requests for this step.
 * @returns {object[]} events
 */
export function step(m, inputs = {}) {
  const ev = [];
  if (m.phase === 'ended') return ev;
  const { cfg } = m;
  const dt = cfg.sim.dt;

  for (const p of m.players) {
    if (p.out) continue;
    p.cd.blast = Math.max(0, p.cd.blast - dt);
    p.cd.dash = Math.max(0, p.cd.dash - dt);
    for (const n in p.cd.spells) p.cd.spells[n] = Math.max(0, p.cd.spells[n] - dt);
    movePlayer(m, p, inputs[p.id] ?? {}, dt, ev);
  }

  if (m.phase === 'goal') {
    if (!cfg.match.pauseClockOnGoal) tickClock(m, dt, ev);
    m.goalTimer -= dt;
    if (m.goalTimer <= 0) restart(m, ev);
    return ev;
  }

  applyActions(m, inputs, ev);
  tickClock(m, dt, ev);
  if (m.phase === 'ended') return ev;
  stepOrb(m, dt, ev);
  if (m.phase === 'play') checkStall(m, dt, ev);
  return ev;
}

function movePlayer(m, p, inp, dt, ev) {
  const P = m.cfg.player;
  if (inp.aimPoint) {
    const d = sub(inp.aimPoint, p.pos);
    if (len(d) > 1e-3) p.aim = norm(d);
  }
  const move = norm(inp.move ?? v());
  if (inp.dash && p.cd.dash <= 0 && p.dashT <= 0) {
    p.dashDir = len(move) > 0 ? move : p.aim;
    p.dashT = P.dash.duration;
    p.cd.dash = P.dash.cooldown * passive(m.cfg, p.wizard, 'dashCooldown');
    ev.push({ type: 'dash', id: p.id });
  }
  if (p.dashT > 0) {
    p.dashT -= dt;
    p.vel = scale(p.dashDir, P.dash.distance / P.dash.duration);
  } else {
    const target = scale(move, P.moveSpeed * passive(m.cfg, p.wizard, 'moveSpeed'));
    const dv = sub(target, p.vel);
    const maxDv = P.accel * dt;
    const l = len(dv);
    p.vel = l <= maxDv ? target : add(p.vel, scale(dv, maxDv / l));
  }
  p.pos = add(p.pos, scale(p.vel, dt));
  // players can never leave their own zone (rule)
  const z = zoneOf(m.arena, p.seat, P.radius);
  for (const pl of z.planes) { // stop the velocity component pushing out of the zone
    if (dot(pl.n, p.pos) < pl.d) { const vn = dot(p.vel, pl.n); if (vn < 0) p.vel = sub(p.vel, scale(pl.n, vn)); }
  }
  p.pos = z.clamp(p.pos);
}

// Same-step resolution (deterministic, identical for AI and player): participants in
// seat order, each one's BLAST then Q/E/R casts. State-changing spells apply at once;
// pushing forces (BLAST, GRAB) are summed as vectors and applied together at the end.
// Velocity opposing the summed push is cancelled first, so the orb goes the pushed way.
// While the orb is frozen no new force is applied (rule).
function applyActions(m, inputs, ev) {
  const { cfg, orb } = m;
  const forces = [];
  for (const p of m.players) {
    if (p.out) continue;
    const inp = inputs[p.id] ?? {};
    if (inp.blast && p.cd.blast <= 0) {
      if (!orb.visible || !orbInBlastRange(m, p)) ev.push({ type: 'blastFail', id: p.id, reason: 'range' });
      else if (orb.frozen) ev.push({ type: 'blastFail', id: p.id, reason: 'frozen' });
      else {
        forces.push(scale(p.aim, cfg.blast.force * passive(cfg, p.wizard, 'blastForce')));
        p.cd.blast = cfg.blast.cooldown;
        orb.touch = p.id;
        ev.push({ type: 'blast', id: p.id, x: orb.pos.x, y: orb.pos.y });
      }
    }
    for (const key of SLOT_KEYS) {
      if (!inp.cast?.includes(key)) continue;
      const name = p.spells[SLOT_KEYS.indexOf(key)];
      if (!name) continue;
      if (p.cd.spells[name] > 0) { ev.push({ type: 'spellFail', id: p.id, spell: name, reason: 'cooldown' }); continue; }
      if (castSpell(m, p, name, inp.aimPoint ?? null, forces, ev) && name !== 'SHIELD') orb.touch = p.id;
    }
  }
  if (!forces.length || orb.frozen) return;
  const sum = forces.reduce(add, v());
  if (len(sum) === 0) return;
  const dir = norm(sum);
  const along = dot(orb.vel, dir);
  if (along < 0) orb.vel = sub(orb.vel, scale(dir, along));
  orb.vel = add(orb.vel, sum);
  orb.stall = 0;
}

function tickClock(m, dt, ev) {
  const O = m.cfg.orb;
  if (!m.overtime) {
    m.time = Math.max(0, m.time - dt);
    m.elapsed += dt;
  }
  const progress = m.elapsed / m.rules.duration;
  const target = m.overtime ? O.overtimeMultiplier : O.speedPhases[Math.min(3, Math.floor(progress * 4))];
  const d = target - m.speedMult;
  m.speedMult += clamp(d, -O.multiplierRate * dt, O.multiplierRate * dt);

  if (!m.overtime && m.time <= 0) {
    const lead = leader(m);
    if (lead) end(m, lead, ev);
    else { m.overtime = true; ev.push({ type: 'overtime' }); }
  }
}

// unique leader by score (DUEL) or remaining lives (TRINITY / CHAOS), else null (a tie)
function leader(m) {
  const val = (p) => (m.lives ? p.lives : p.score);
  const alive = alivePlayers(m);
  const best = Math.max(...alive.map(val));
  const top = alive.filter((p) => val(p) === best);
  return top.length === 1 ? top[0] : null;
}

function stepOrb(m, dt, ev) {
  const { orb, cfg } = m;
  const O = cfg.orb;
  const wasFrozen = orb.frozen;
  if (updateOrbEffects(m, dt)) return; // frozen
  if (wasFrozen) ev.push({ type: 'freezeEnd', x: orb.pos.x, y: orb.pos.y });
  const H = m.hazards;
  if (H.well) { // VOID: steady pull toward the centre, stronger closer in (predictable)
    const d = sub(H.well.pos, orb.pos), l = len(d);
    if (l < H.well.radius && l > 1e-6) orb.vel = add(orb.vel, scale(d, (H.well.strength * (1 - l / H.well.radius) * dt) / l));
  }
  orb.vel = scale(orb.vel, Math.exp(-(H.orbDrag ?? O.drag) * dt));
  const cap = maxOrbSpeed(m);
  const sp = len(orb.vel);
  if (sp > cap) orb.vel = scale(orb.vel, cap / sp);
  // substeps: never move more than half a radius per sub-step (no tunnelling)
  const n = Math.max(1, Math.ceil((len(orb.vel) * dt) / (O.radius * 0.5)));
  const h = dt / n;
  // Contact events are reported for effects only; they never feed back into physics.
  const hits = {};
  const watch = (kind, fn, extra) => {
    const before = { x: orb.vel.x, y: orb.vel.y }; // copy: collisions may edit vel in place
    const r = fn();
    const dv = len(sub(orb.vel, before));
    if (dv > 1.5 && (!hits[kind] || dv > hits[kind].impact)) hits[kind] = { type: 'bounce', kind, x: orb.pos.x, y: orb.pos.y, impact: dv, ...extra?.(r) };
  };
  for (let i = 0; i < n; i++) {
    orb.pos = add(orb.pos, scale(orb.vel, h));
    // players first, walls last: walls always win, so the orb can never be pushed out
    for (const p of m.players) if (!p.out) watch('player', () => collideCircle(orb, p.pos, cfg.player.radius, O.radius, O.playerRestitution, p.vel), () => ({ id: p.id }));
    watch('shield', () => collideShields(m), (idx) => ({ shield: idx }));
    if (H.crystals) watch('crystal', () => { for (const c of crystalState(H, m.arena.centre, m.elapsed)) collideCircle(orb, c.pos, H.crystals.radius, O.radius, H.crystals.e, c.vel); });
    watch('wall', () => collideArena(m));
    if (i === n - 1) for (const k in hits) ev.push(hits[k]);
    if (hits.player?.id) orb.touch = hits.player.id;
    if (H.portals) passPortals(m, ev);
    const seat = goalCrossed(m);
    if (seat !== null) { for (const k in hits) ev.push(hits[k]); scoreGoal(m, seat, ev); return; }
  }
}

// RIFT: entering a portal puts the orb at its linked portal with the same velocity. The orb
// must leave the exit portal before any portal works again (no ping-pong).
function passPortals(m, ev) {
  const { orb } = m, P = m.hazards.portals, r = m.hazards.portalRadius;
  if (orb.inPortal >= 0) {
    if (len(sub(orb.pos, P[orb.inPortal].pos)) > r + m.cfg.orb.radius) orb.inPortal = -1;
    return;
  }
  for (const [i, p] of P.entries()) {
    if (len(sub(orb.pos, p.pos)) > r) continue;
    const to = P[p.exit];
    const from = { ...orb.pos };
    orb.pos = add(to.pos, sub(orb.pos, p.pos)); // same offset, same velocity
    orb.inPortal = p.exit;
    ev.push({ type: 'portal', from, to: { ...orb.pos }, a: i, b: p.exit });
    return;
  }
}

// Walls are the polygon edges; an open goal leaves a mouth in its edge with a short pocket
// behind it. A sealed goal (eliminated participant) is a plain wall. Posts always stay.
function collideArena(m) {
  const { orb, arena: A, cfg } = m;
  const r = cfg.orb.radius, e = cfg.orb.wallRestitution, gh = A.goalHalfWidth;
  const reflect = (n) => { const vn = dot(orb.vel, n); if (vn < 0) orb.vel = sub(orb.vel, scale(n, (1 + e) * vn)); };
  for (const ed of A.edges) {
    const depth = dot(sub(orb.pos, ed.mid), ed.n), lat = dot(sub(orb.pos, ed.mid), ed.t);
    const open = ed.seat !== null && goalOpen(m, ed.seat);
    const inMouth = open && Math.abs(lat) < gh;
    if (!inMouth && depth < r) { orb.pos = add(orb.pos, scale(ed.n, r - depth)); reflect(ed.n); }
    if (open && depth < 0 && Math.abs(lat) > gh - r) { // inside the pocket: its side walls
      const s = Math.sign(lat);
      orb.pos = add(orb.pos, scale(ed.t, s * (gh - r) - lat));
      reflect(scale(ed.t, -s));
    }
  }
  // sharp corners (30° in TRINITY): one wall's push can re-enter the next, so settle exactly
  const walls = [];
  for (const ed of A.edges) {
    const lat = dot(sub(orb.pos, ed.mid), ed.t);
    if (!(ed.seat !== null && goalOpen(m, ed.seat) && Math.abs(lat) < gh)) walls.push({ n: ed.n, d: dot(ed.n, ed.a) + r });
  }
  if (walls.some((w) => dot(w.n, orb.pos) < w.d)) orb.pos = clampToPlanes(orb.pos, walls);
  for (const g of A.goals) for (const s of [-1, 1]) {
    collideCircle(orb, add(g.mid, scale(g.t, s * gh)), A.postRadius, r, e, v());
  }
}

function collideCircle(orb, c, cr, or, e, cVel) {
  const d = sub(orb.pos, c);
  const dist = len(d), minD = cr + or;
  if (dist >= minD || dist < 1e-9) return;
  const n = scale(d, 1 / dist);
  orb.pos = add(c, scale(n, minD));
  const rel = sub(orb.vel, cVel);
  const vn = dot(rel, n);
  if (vn < 0) orb.vel = sub(orb.vel, scale(n, (1 + e) * vn));
}

// seat whose (open) goal the orb fully crossed, or null
function goalCrossed(m) {
  const { orb, arena: A, cfg } = m;
  for (const [seat, g] of A.goals.entries()) {
    const depth = dot(sub(orb.pos, g.mid), g.n), lat = dot(sub(orb.pos, g.mid), g.t);
    if (depth < -cfg.orb.radius && Math.abs(lat) < A.goalHalfWidth && goalOpen(m, seat)) return seat;
  }
  return null;
}

// DUEL: the other player scores. TRINITY / CHAOS: the conceder loses a life; the last
// participant to touch the orb is credited (none for an own goal).
function scoreGoal(m, seat, ev) {
  const conceder = m.players.find((p) => p.seat === seat);
  let scorer = m.mode === 'DUEL' ? m.players.find((p) => p !== conceder) : m.players.find((p) => p.id === m.orb.touch && p !== conceder);
  if (scorer) scorer.score += 1;
  m.orb.vel = v(); m.orb.visible = false; m.orb.touch = null;
  clearOrbEffects(m);
  const g = m.arena.goals[seat];
  ev.push({ type: 'goal', scorer: scorer?.id ?? null, conceder: conceder.id, seat, side: conceder.side, x: m.orb.pos.x, y: m.orb.pos.y, gx: g.mid.x, gy: g.mid.y });
  if (m.lives) {
    conceder.lives -= 1;
    if (conceder.lives <= 0) {
      conceder.out = true; conceder.place = alivePlayers(m).length + 1; conceder.vel = v();
      ev.push({ type: 'eliminated', id: conceder.id, seat, place: conceder.place });
    }
    const alive = alivePlayers(m);
    if (alive.length === 1) { end(m, alive[0], ev); return; }
    if (m.overtime) { const lead = leader(m); if (lead) { end(m, lead, ev); return; } }
  } else if (scorer.score >= m.rules.goalsToWin || m.overtime) { end(m, scorer, ev); return; }
  m.phase = 'goal';
  m.goalTimer = m.cfg.match.restartDelay;
  m.lastConceder = conceder;
}

// rule: resume in the conceder's zone (centre if they were eliminated); BLAST usable at once,
// other cooldowns kept
function restart(m, ev) {
  const c = m.lastConceder && !m.lastConceder.out ? m.lastConceder : null;
  m.orb.pos = c ? zoneCenter(m.arena, c.seat) : v(m.arena.centre.x, m.arena.centre.y);
  m.orb.vel = v(); m.orb.stall = 0; m.orb.visible = true; m.orb.inPortal = -1;
  if (c) c.cd.blast = 0;
  m.phase = 'play';
  ev.push({ type: 'restart', at: c?.id ?? 'center' });
}

function checkStall(m, dt, ev) {
  const { orb, cfg, arena: A } = m;
  const O = cfg.orb;
  if (orb.frozen || len(orb.vel) >= O.stallSpeed) { orb.stall = 0; return; }
  orb.stall += dt;
  if (orb.stall < O.stallTime) return;
  let dir = null;
  for (const g of A.goals) { // near a goal line: fire inward
    if (dot(sub(orb.pos, g.mid), g.n) < O.relaunchNearGoal) { dir = norm(add(g.n, scale(g.t, (m.rng() - 0.5) * 0.8))); break; }
  }
  if (!dir) dir = towardRandomGoal(m, 80);
  orb.vel = scale(dir, O.relaunchSpeed);
  orb.stall = 0;
  ev.push({ type: 'relaunch' });
}

// final order: winner, the other survivors by score / lives, then the eliminated, last out first
function end(m, winner, ev) {
  m.phase = 'ended';
  m.winner = winner.id;
  const val = (p) => (m.lives ? p.lives : p.score);
  const rest = m.players.filter((p) => p !== winner);
  const alive = rest.filter((p) => !p.out).sort((a, b) => val(b) - val(a));
  const out = rest.filter((p) => p.out).sort((a, b) => a.place - b.place);
  m.ranking = [winner, ...alive, ...out].map((p) => p.id);
  [winner, ...alive].forEach((p, i) => { p.place = i + 1; });
  ev.push({ type: 'end', winner: winner.id, ranking: m.ranking });
}

export { fromAngle };
