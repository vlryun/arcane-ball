// TRINITY (3) and CHAOS (4): polygon arenas, lives, elimination, sealed goals, win rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { createMatch, step, zoneOf, alivePlayers } from '../src/sim/match.js';
import { createAI, thinkAI } from '../src/sim/ai.js';
import { pickSpells } from '../src/sim/spells.js';
import { goalFrame, insideArena } from '../src/sim/arena.js';
import { mulberry32 } from '../src/sim/vec.js';

const WIZ = ['FIRE', 'ICE', 'STORM', 'SHADOW'];
const make = (mode, extra = {}) => {
  const n = mode === 'TRINITY' ? 3 : 4;
  return createMatch({ mode, kickoff: false, players: WIZ.slice(0, n).map((w, i) => ({ id: 'p' + i, wizard: w, spells: extra.spells?.[i] ?? [] })), ...extra.opts });
};
const run = (m, sec, inputs = () => ({})) => {
  const ev = [];
  for (let i = 0; i < Math.round(sec / CONFIG.sim.dt); i++) ev.push(...step(m, inputs(m, i)));
  return ev;
};
// shoot the orb straight into a seat's goal
const shootAt = (m, seat) => {
  const g = m.arena.goals[seat];
  m.orb.pos = { x: g.mid.x + g.n.x * 2, y: g.mid.y + g.n.y * 2 };
  m.orb.vel = { x: -g.n.x * 12, y: -g.n.y * 12 };
  m.orb.visible = true; m.phase = 'play';
  for (const p of m.players) p.pos = zoneOf(m.arena, p.seat, 0).clamp({ x: 0, y: 0 }); // keepers away from the mouth
  return run(m, 0.6);
};
const area = (poly) => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;

for (const mode of ['TRINITY', 'CHAOS']) {
  test(`${mode}: symmetric arena — equal zones, one goal per seat, spawn inside the own zone`, () => {
    const m = make(mode);
    const A = m.arena;
    const areas = A.zones.map((z) => area(z.poly));
    for (const a of areas) assert.ok(Math.abs(a - areas[0]) < 1e-6, 'equal zone areas');
    assert.equal(new Set(A.edges.filter((e) => e.seat !== null).map((e) => e.seat)).size, A.seats);
    for (const p of m.players) assert.ok(zoneOf(A, p.seat, CONFIG.player.radius).contains(p.pos));
    // every goal mouth lies inside its own seat's zone edge
    for (const [s, g] of A.goals.entries()) assert.ok(zoneOf(A, s, 0).contains({ x: g.mid.x + g.n.x * 0.1, y: g.mid.y + g.n.y * 0.1 }));
  });

  test(`${mode}: a goal costs the conceder one life and play resumes in their zone`, () => {
    const m = make(mode);
    m.orb.touch = 'p1';
    const ev = shootAt(m, 0);
    const g = ev.find((e) => e.type === 'goal');
    assert.ok(g && g.conceder === 'p0' && g.scorer === 'p1');
    assert.equal(m.players[0].lives, 2);
    assert.equal(m.players[1].score, 1);
    run(m, 1.6);
    assert.equal(m.phase, 'play');
    assert.ok(zoneOf(m.arena, 0, 0).contains(m.orb.pos));
  });

  test(`${mode}: own goal credits nobody`, () => {
    const m = make(mode);
    m.orb.touch = 'p0';
    const g = shootAt(m, 0).find((e) => e.type === 'goal');
    assert.equal(g.scorer, null);
    assert.ok(m.players.every((p) => p.score === 0));
  });

  test(`${mode}: at 0 lives the participant is out, the goal is sealed and play resumes at the centre`, () => {
    const m = make(mode);
    let ev = [];
    for (let k = 0; k < 3; k++) { ev = shootAt(m, 1); run(m, 1.6); }
    const p1 = m.players[1];
    assert.ok(p1.out && p1.lives === 0 && p1.place === m.players.length);
    assert.ok(Math.hypot(m.orb.pos.x, m.orb.pos.y) < 0.5, 'restart at the centre');
    // the sealed goal now reflects the orb (permanent barrier)
    const ev2 = shootAt(m, 1);
    assert.ok(!ev2.some((e) => e.type === 'goal'), 'no goal into a sealed mouth');
    assert.ok(insideArena(m.arena, m.orb.pos, -1e-6));
    // an eliminated participant takes no part: inputs ignored, no collisions
    const before = { ...p1.pos };
    run(m, 0.3, () => ({ p1: { move: { x: 1, y: 0 }, blast: true } }));
    assert.deepEqual(p1.pos, before);
    void ev;
  });

  test(`${mode}: last one standing wins, ranking follows elimination order`, () => {
    const m = make(mode);
    const order = mode === 'TRINITY' ? [2, 0] : [3, 1, 0];
    const evs = [];
    for (const seat of order) for (let k = 0; k < 3; k++) { evs.push(...shootAt(m, seat)); if (m.phase !== 'ended') run(m, 1.6); }
    assert.equal(m.phase, 'ended');
    const survivor = m.players.find((p) => !order.includes(p.seat));
    assert.equal(m.winner, survivor.id);
    assert.deepEqual(m.ranking, [survivor.seat, ...[...order].reverse()].map((s) => 'p' + s));
    assert.ok(evs.some((e) => e.type === 'end'));
  });

  test(`${mode}: time up — most lives wins; a tie goes to sudden death`, () => {
    const a = make(mode);
    shootAt(a, 0); run(a, 1.6);
    a.time = 0.01;
    run(a, 0.05);
    assert.notEqual(a.phase, 'ended', 'tie among the others → overtime, not ended');
    assert.ok(a.overtime);
    // sudden death: the next goal that leaves a single leader ends it
    const ev = shootAt(a, 1);
    if (mode === 'TRINITY') { assert.equal(a.phase, 'ended'); assert.equal(a.winner, 'p2'); assert.ok(ev.some((e) => e.type === 'end')); }
    else { assert.notEqual(a.phase, 'ended'); run(a, 1.6); shootAt(a, 2); assert.equal(a.phase, 'ended'); assert.equal(a.winner, 'p3'); }

    const b = make(mode);
    for (const s of b.players.slice(1).map((p) => p.seat)) { shootAt(b, s); run(b, 1.6); }
    b.time = 0.01; run(b, 0.05);
    assert.equal(b.phase, 'ended'); assert.equal(b.winner, 'p0');
  });

  test(`${mode}: fast orb never escapes the walls; players never leave their zones`, () => {
    const m = make(mode);
    const rng = mulberry32(7);
    for (let k = 0; k < 300; k++) {
      m.orb.pos = { x: (rng() - 0.5) * 6, y: (rng() - 0.5) * 6 };
      const a = rng() * Math.PI * 2;
      m.orb.vel = { x: Math.cos(a) * 22, y: Math.sin(a) * 22 };
      m.orb.visible = true; m.phase = 'play';
      for (let i = 0; i < 120 && m.phase === 'play'; i++) {
        step(m, Object.fromEntries(m.players.map((p) => [p.id, { move: { x: Math.cos(a + i), y: Math.sin(a * 3 + i) }, dash: i % 40 === 0 }])));
        const o = m.orb;
        if (!o.visible) break;
        const inPocket = m.arena.goals.some((g) => { const f = goalFrame(g, o.pos); return f.depth < CONFIG.orb.radius && Math.abs(f.lat) < m.arena.goalHalfWidth; }); // in an open mouth
        assert.ok(inPocket || insideArena(m.arena, o.pos, CONFIG.orb.radius - 1e-6), 'orb inside the walls');
        for (const p of m.players) assert.ok(zoneOf(m.arena, p.seat, CONFIG.player.radius - 1e-6).contains(p.pos), 'player in zone');
      }
      for (const p of m.players) { p.lives = 3; p.out = false; }
    }
  });

  test(`${mode}: WARP only into the own zone, SHIELD never over a goal`, () => {
    const m = make(mode, { spells: [['WARP', 'SHIELD']] });
    const you = m.players[0], A = m.arena;
    m.orb.pos = { x: you.pos.x, y: you.pos.y - 2 }; m.orb.vel = { x: 1, y: 0 };
    const other = A.zones[1].center;
    let ev = step(m, { p0: { cast: ['Q'], aimPoint: other } });
    assert.ok(ev.some((e) => e.type === 'spellFail' && e.reason === 'target'));
    const mine = zoneOf(A, 0, 1).clamp({ x: you.pos.x + 1.5, y: you.pos.y - 1 });
    ev = step(m, { p0: { cast: ['Q'], aimPoint: mine } });
    assert.ok(ev.some((e) => e.type === 'warp'));
    const g = A.goals[0];
    ev = step(m, { p0: { cast: ['E'], aimPoint: { x: g.mid.x + g.n.x * 0.8, y: g.mid.y + g.n.y * 0.8 } } });
    assert.ok(ev.some((e) => e.type === 'spellFail'));
  });

  test(`${mode}: AI matches with spells always finish soundly`, () => {
    const rng = mulberry32(3);
    const n = mode === 'TRINITY' ? 3 : 4;
    let finished = 0;
    for (let k = 0; k < 6; k++) {
      const m = createMatch({ mode, seed: k + 1, players: WIZ.slice(0, n).map((w, i) => ({ id: 'p' + i, wizard: w, spells: pickSpells(rng) })) });
      const ais = m.players.map((p, i) => createAI(m, p.id, ['NORMAL', 'HARD', 'EASY', 'MASTER'][i]));
      for (let i = 0; i < 400 / CONFIG.sim.dt && m.phase !== 'ended'; i++) {
        step(m, Object.fromEntries(ais.map((a) => [a.id, thinkAI(a, m)])));
        const o = m.orb;
        assert.ok(Number.isFinite(o.pos.x) && Number.isFinite(o.vel.y));
      }
      if (m.phase === 'ended') {
        finished++;
        assert.equal(m.ranking.length, n);
        assert.ok(alivePlayers(m).length >= 1);
      }
    }
    assert.ok(finished >= 5, `matches finished: ${finished}/6`);
  });
}

test('mode needs the right number of participants', () => {
  assert.throws(() => createMatch({ mode: 'CHAOS', players: WIZ.slice(0, 3).map((w, i) => ({ id: 'p' + i, wizard: w })) }));
});
