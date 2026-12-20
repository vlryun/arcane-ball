// Arena themes: gimmicks act on the orb only, are symmetric for every seat, and never block a match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { createMatch, step, THEMES, crystalState, maxOrbSpeed } from '../src/sim/match.js';
import { createAI, thinkAI } from '../src/sim/ai.js';
import { pickSpells } from '../src/sim/spells.js';
import { mulberry32, rotate, len, sub } from '../src/sim/vec.js';

const WIZ = ['FIRE', 'ICE', 'STORM', 'SHADOW'];
const N = { DUEL: 2, TRINITY: 3, CHAOS: 4 };
const make = (mode, arena, extra = {}) => createMatch({ mode, arena, kickoff: false, players: WIZ.slice(0, N[mode]).map((w, i) => ({ id: 'p' + i, wizard: w, spells: extra.spells ?? [] })) });
const run = (m, sec) => { const ev = []; for (let i = 0; i < Math.round(sec / CONFIG.sim.dt); i++) ev.push(...step(m, {})); return ev; };
const park = (m) => { for (const p of m.players) p.pos = { ...m.arena.zones[p.seat].center }; };
const ang = (mode) => 2 * Math.PI / N[mode];

for (const mode of ['DUEL', 'TRINITY', 'CHAOS']) {
  test(`${mode}: RIFT portal moves the orb to its linked portal, keeps velocity, no ping-pong`, () => {
    const m = make(mode, 'RIFT');
    const P = m.hazards.portals;
    assert.equal(P.length, N[mode]);
    for (const [i, p] of P.entries()) { // rotational symmetry: every portal at the same distance
      assert.ok(Math.abs(len(p.pos) - len(P[0].pos)) < 1e-9);
      if (mode !== 'TRINITY') assert.equal(P[p.exit].exit, i, 'linked both ways');
    }
    park(m);
    m.orb.pos = { x: P[0].pos.x - 1.5, y: P[0].pos.y }; m.orb.vel = { x: 6, y: 0 };
    let ev = run(m, 0.4);
    const t = ev.find((e) => e.type === 'portal');
    assert.ok(t && t.a === 0 && t.b === P[0].exit);
    assert.equal(ev.filter((e) => e.type === 'portal').length, 1, 'no immediate return');
    assert.ok(m.orb.vel.x > 5.5 && Math.abs(m.orb.vel.y) < 0.2, 'velocity kept');
  });

  test(`${mode}: FROST keeps the orb faster for longer`, () => {
    const speedAfter = (arena) => { const m = make(mode, arena); park(m); m.orb.pos = { x: 0, y: 0 }; m.orb.vel = { x: 0.01, y: 0 }; m.players.forEach((p) => { p.pos = { ...m.arena.zones[p.seat].center }; }); m.orb.vel = { x: 3, y: 0.2 }; run(m, 1.5); return Math.hypot(m.orb.vel.x, m.orb.vel.y); };
    assert.ok(speedAfter('FROST') > speedAfter('GRAND_HALL') + 0.2);
  });

  test(`${mode}: VOID pulls the orb toward the centre equally from every seat's side`, () => {
    const pulls = [];
    for (let k = 0; k < N[mode]; k++) {
      const m = make(mode, 'VOID'); park(m);
      const at = rotate({ x: 0, y: 3 }, k * ang(mode));
      m.orb.pos = at; m.orb.vel = { x: 0, y: 0 };
      step(m, {});
      const dv = m.orb.vel;
      pulls.push(Math.hypot(dv.x, dv.y));
      assert.ok(dv.x * -at.x + dv.y * -at.y > 0, 'toward the centre');
    }
    for (const p of pulls) assert.ok(Math.abs(p - pulls[0]) < 1e-9);
  });

  test(`${mode}: CRYSTAL crystals are evenly spaced, the orb bounces off them, speed cap holds`, () => {
    const m = make(mode, 'CRYSTAL'); park(m);
    const cs = crystalState(m.hazards, m.arena.centre, 0);
    assert.equal(cs.length, N[mode]);
    for (const c of cs) assert.ok(Math.abs(len(c.pos) - m.hazards.crystals.orbit) < 1e-9);
    const c0 = cs[0];
    const dir = { x: c0.pos.x / len(c0.pos), y: c0.pos.y / len(c0.pos) };
    m.orb.pos = { x: c0.pos.x - dir.x * 2.5, y: c0.pos.y - dir.y * 2.5 }; m.orb.vel = { x: dir.x * 10, y: dir.y * 10 };
    const ev = run(m, 0.5);
    assert.ok(ev.some((e) => e.type === 'bounce' && e.kind === 'crystal'));
    assert.ok(Math.hypot(m.orb.vel.x, m.orb.vel.y) <= maxOrbSpeed(m) + 1e-6);
  });

  test(`${mode}: every arena plays full AI matches without getting stuck`, () => {
    const rng = mulberry32(21);
    for (const arena of THEMES) {
      const m = createMatch({ mode, arena, seed: 3, players: WIZ.slice(0, N[mode]).map((w, i) => ({ id: 'p' + i, wizard: w, spells: pickSpells(rng) })) });
      const ais = m.players.map((p) => createAI(m, p.id, 'HARD'));
      let still = 0;
      for (let i = 0; i < 400 / CONFIG.sim.dt && m.phase !== 'ended'; i++) {
        step(m, Object.fromEntries(ais.map((a) => [a.id, thinkAI(a, m)])));
        assert.ok(Number.isFinite(m.orb.pos.x) && Number.isFinite(m.orb.vel.y));
        still = m.phase === 'play' && !m.orb.frozen && Math.hypot(m.orb.vel.x, m.orb.vel.y) < 0.05 ? still + 1 : 0;
        assert.ok(still < 3 / CONFIG.sim.dt, `${arena}: orb never stays stopped`);
      }
      assert.equal(m.phase, 'ended', `${mode} ${arena} finished`);
    }
  });
}

test('unknown arena is refused; characters are never moved by gimmicks', () => {
  assert.throws(() => make('DUEL', 'LAVA'));
  const m = make('CHAOS', 'VOID');
  const before = m.players.map((p) => ({ ...p.pos }));
  run(m, 1);
  m.players.forEach((p, i) => assert.deepEqual(p.pos, before[i]));
  void sub;
});
