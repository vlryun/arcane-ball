import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { createMatch, step, maxOrbSpeed } from '../src/sim/match.js';
import { SPECIALS, pickSpells, specialRange, zoneOf } from '../src/sim/spells.js';
import { createAI, thinkAI } from '../src/sim/ai.js';
import { mulberry32 } from '../src/sim/vec.js';

const S = CONFIG.spells;
const steps = (m, sec, inputs = () => ({})) => { const ev = []; for (let i = 0; i < Math.round(sec / CONFIG.sim.dt); i++) ev.push(...step(m, inputs(i))); return ev; };
function setup(spells, { wizard = 'FIRE', aiWizard = 'ICE' } = {}) {
  const m = createMatch({ kickoff: false, players: [{ id: 'you', wizard, side: -1, spells }, { id: 'ai', wizard: aiWizard, side: 1, spells: [] }] });
  return { m, you: m.players[0] };
}
const cast = (m, key, aimPoint) => step(m, { you: { cast: [key], aimPoint } });

test('GRAB pulls the orb toward the caster', () => {
  const { m, you } = setup(['GRAB']);
  m.orb.pos = { x: you.pos.x + 5, y: 0 }; m.orb.vel = { x: 3, y: 0 };
  const ev = cast(m, 'Q');
  assert.ok(ev.some((e) => e.type === 'spell' && e.spell === 'GRAB'));
  assert.ok(m.orb.vel.x < -5, `vx ${m.orb.vel.x}`);
  assert.equal(you.cd.spells.GRAB, S.GRAB.cooldown);
});

test('spells out of range fail with feedback and keep their cooldown free', () => {
  const { m, you } = setup(['GRAB']);
  m.orb.pos = { x: you.pos.x + 12, y: 0 };
  const ev = cast(m, 'Q');
  assert.ok(ev.some((e) => e.type === 'spellFail' && e.reason === 'range'));
  assert.equal(you.cd.spells.GRAB, 0);
});

test('REVERSE flips the orb direction', () => {
  const { m, you } = setup(['REVERSE']);
  m.orb.pos = { x: you.pos.x + 3, y: 1 }; m.orb.vel = { x: 6, y: -2 };
  cast(m, 'Q');
  assert.ok(m.orb.vel.x < -5 && m.orb.vel.y > 1.5);
});

test('FREEZE stops the orb, blocks new forces, then resumes with the same velocity', () => {
  const { m, you } = setup(['FREEZE']);
  m.orb.pos = { x: you.pos.x + 2, y: 0 }; m.orb.vel = { x: 8, y: 1 };
  cast(m, 'Q');
  const frozenAt = { ...m.orb.pos };
  const ev = steps(m, 0.4, () => ({ you: { blast: true, aimPoint: { x: -12, y: 0 } } }));
  assert.ok(ev.some((e) => e.type === 'blastFail' && e.reason === 'frozen'));
  assert.deepEqual(m.orb.pos, frozenAt);
  assert.equal(m.orb.stall, 0, 'freeze does not count as a stall');
  steps(m, 0.45);
  assert.ok(!m.orb.frozen);
  assert.ok(m.orb.vel.x > 6, 'resumed previous direction and speed');
});

test('SHIELD places a wall that reflects the orb, then expires', () => {
  const { m, you } = setup(['SHIELD']);
  const ev = cast(m, 'Q', { x: 0, y: 0 });
  assert.ok(ev.some((e) => e.type === 'spell' && e.spell === 'SHIELD'));
  assert.equal(m.shields.length, 1);
  m.orb.pos = { x: 4, y: 0 }; m.orb.vel = { x: -10, y: 0 };
  steps(m, 0.5);
  assert.ok(m.orb.vel.x > 0, 'bounced');
  assert.ok(m.orb.pos.x > 0);
  steps(m, S.SHIELD.duration);
  assert.equal(m.shields.length, 0);
  void you;
});

test('SHIELD cannot be placed outside the arena or over a goal', () => {
  const { m } = setup(['SHIELD']);
  assert.ok(cast(m, 'Q', { x: -11.6, y: 0 }).some((e) => e.reason === 'target'));
  assert.ok(cast(m, 'Q', { x: 0, y: 9 }).some((e) => e.reason === 'target' || e.reason === 'range'));
  assert.equal(m.shields.length, 0);
});

test('BOOST speeds the orb up but the max speed cap holds', () => {
  const { m, you } = setup(['BOOST']);
  m.orb.pos = { x: you.pos.x + 2, y: 0 }; m.orb.vel = { x: 12, y: 0 };
  cast(m, 'Q');
  assert.ok(Math.hypot(m.orb.vel.x, m.orb.vel.y) <= maxOrbSpeed(m) + 1e-9);
  const { m: m2, you: y2 } = setup(['BOOST']);
  m2.orb.pos = { x: y2.pos.x + 2, y: 0 }; m2.orb.vel = { x: 4, y: 0 };
  cast(m2, 'Q');
  assert.ok(m2.orb.vel.x > 8);
});

test('WARP moves the orb only to a valid spot in your own zone, keeping velocity', () => {
  const { m, you } = setup(['WARP']);
  m.orb.pos = { x: you.pos.x + 4, y: 0 }; m.orb.vel = { x: 5, y: 2 };
  assert.ok(cast(m, 'Q', { x: 4, y: 0 }).some((e) => e.reason === 'target'), 'enemy zone refused');
  assert.ok(cast(m, 'Q', { x: -12.5, y: 0 }).some((e) => e.reason === 'target'), 'goal refused');
  const ev = cast(m, 'Q', { x: -3, y: 3 });
  assert.ok(ev.some((e) => e.type === 'warp'));
  assert.ok(zoneOf(m.arena, 0, 0).contains(m.orb.pos) || m.orb.pos.x <= -0.3);
  assert.ok(m.orb.vel.x > 4 && m.orb.vel.y > 1.5);
});

test('CURVE bends the path toward the cursor side without adding speed', () => {
  const { m, you } = setup(['CURVE']);
  m.orb.pos = { x: you.pos.x + 2, y: 0 }; m.orb.vel = { x: 8, y: 0 };
  cast(m, 'Q', { x: 5, y: 4 });
  const sp0 = Math.hypot(m.orb.vel.x, m.orb.vel.y);
  steps(m, 0.6);
  assert.ok(m.orb.vel.y > 2, `vy ${m.orb.vel.y}`);
  assert.ok(Math.hypot(m.orb.vel.x, m.orb.vel.y) <= sp0 + 1e-6);
});

test('BLAST and GRAB in the same step are summed as vectors', () => {
  const m = createMatch({ kickoff: false, players: [{ id: 'you', wizard: 'STORM', side: -1, spells: [] }, { id: 'ai', wizard: 'ICE', side: 1, spells: ['GRAB'] }] });
  const you = m.players[0];
  you.pos = { x: -2, y: 0 }; m.players[1].pos = { x: 2, y: 0 };
  m.orb.pos = { x: -0.8, y: 0 }; m.orb.vel = { x: 0, y: 0 };
  step(m, { you: { blast: true, aimPoint: { x: 10, y: you.pos.y } }, ai: { cast: ['Q'] } });
  const expected = Math.min(CONFIG.blast.force + S.GRAB.force, maxOrbSpeed(m)); // both push +x, then the cap
  assert.ok(m.orb.vel.x > CONFIG.blast.force + 0.5, 'more than a BLAST alone');
  assert.ok(Math.abs(m.orb.vel.x - expected) < 0.5, `vx ${m.orb.vel.x}`);
});

test('SHADOW cooldown −8% and ICE near-goal range +15%', () => {
  const { m, you } = setup(['GRAB'], { wizard: 'SHADOW' });
  m.orb.pos = { x: you.pos.x + 2, y: 0 };
  cast(m, 'Q');
  assert.ok(Math.abs(you.cd.spells.GRAB - S.GRAB.cooldown * 0.92) < 1e-9);
  const { m: m2, you: ice } = setup([], { wizard: 'ICE', aiWizard: 'FIRE' });
  ice.pos = { x: -11, y: 0 };
  assert.ok(Math.abs(specialRange(m2, ice) - S.range * 1.15) < 1e-9);
  ice.pos = { x: -3, y: 0 };
  assert.equal(specialRange(m2, ice), S.range);
});

test('invalid loadouts are rejected; AI picks 3 distinct specials', () => {
  assert.throws(() => createMatch({ players: [{ id: 'a', wizard: 'FIRE', side: -1, spells: ['GRAB', 'GRAB'] }, { id: 'b', wizard: 'ICE', side: 1 }] }));
  assert.throws(() => createMatch({ players: [{ id: 'a', wizard: 'FIRE', side: -1, spells: ['BLAST'] }, { id: 'b', wizard: 'ICE', side: 1 }] }));
  const rng = mulberry32(3);
  for (let i = 0; i < 50; i++) { const p = pickSpells(rng); assert.equal(new Set(p).size, 3); assert.ok(p.every((n) => SPECIALS.includes(n))); }
});

test('every spell combination can be used in a full AI match without breaking the game', () => {
  const rng = mulberry32(11);
  for (let k = 0; k < 12; k++) {
    const m = createMatch({ seed: k + 1, players: [{ id: 'you', wizard: 'LIGHT', side: -1, spells: pickSpells(rng) }, { id: 'ai', wizard: 'NATURE', side: 1, spells: pickSpells(rng) }] });
    const a = createAI(m, 'you', 'HARD'), b = createAI(m, 'ai', 'HARD');
    let casts = 0, still = 0, frozen = 0;
    for (let i = 0; i < 300 / CONFIG.sim.dt && m.phase !== 'ended'; i++) {
      for (const e of step(m, { you: thinkAI(a, m), ai: thinkAI(b, m) })) if (e.type === 'spell') casts++;
      const o = m.orb;
      assert.ok(Number.isFinite(o.pos.x) && Number.isFinite(o.vel.x));
      if (o.visible && Math.abs(o.pos.y) >= m.arena.goalHalfWidth) assert.ok(Math.abs(o.pos.x) <= m.arena.halfLength);
      frozen = o.frozen ? frozen + CONFIG.sim.dt : 0;
      assert.ok(frozen <= S.FREEZE.duration + 1e-6, 'freeze always ends');
      still = o.visible && !o.frozen && Math.hypot(o.vel.x, o.vel.y) < 0.05 ? still + CONFIG.sim.dt : 0;
      assert.ok(still < CONFIG.orb.stallTime + 0.5, 'orb never stays stuck');
    }
    assert.ok(casts > 0, `AI cast spells in match ${k}`);
  }
});

test('effect events: wall/shield bounce, freeze end, positions on spells and goals', () => {
  const m = createMatch({ kickoff: false, players: [{ id: 'you', wizard: 'FIRE', side: -1, spells: ['FREEZE', 'SHIELD'] }, { id: 'ai', wizard: 'ICE', side: 1, spells: [] }] });
  m.orb.pos = { x: -2, y: 5.6 }; m.orb.vel = { x: 3, y: 14 };
  let ev = steps(m, 0.2);
  assert.ok(ev.some((e) => e.type === 'bounce' && e.kind === 'wall' && e.impact > 10));
  m.orb.pos = { x: -4, y: 0 }; m.orb.vel = { x: 5, y: 0 };
  ev = step(m, { you: { cast: ['Q'] } });
  assert.ok(ev.some((e) => e.type === 'spell' && Number.isFinite(e.x)));
  ev = steps(m, 1);
  assert.equal(ev.filter((e) => e.type === 'freezeEnd').length, 1);
  step(m, { you: { cast: ['E'], aimPoint: { x: 1, y: 0 } } });
  m.orb.pos = { x: 3, y: 0 }; m.orb.vel = { x: -9, y: 0 };
  ev = steps(m, 0.5);
  assert.ok(ev.some((e) => e.type === 'bounce' && e.kind === 'shield' && e.shield === 0));
  m.orb.pos = { x: 11, y: 0 }; m.orb.vel = { x: 10, y: 0 };
  ev = steps(m, 0.3);
  const g = ev.find((e) => e.type === 'goal');
  assert.ok(g && g.seat === 1 && Number.isFinite(g.x));
});
