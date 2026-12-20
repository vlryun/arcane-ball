import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { createMatch, step, zoneOf, maxOrbSpeed } from '../src/sim/match.js';
import { createAI, thinkAI } from '../src/sim/ai.js';

const run = (m, seconds, inputs = () => ({})) => {
  const events = [];
  const n = Math.round(seconds / CONFIG.sim.dt);
  for (let i = 0; i < n; i++) events.push(...step(m, inputs(m, i)));
  return events;
};
const quiet = () => createMatch({ kickoff: false });

test('fast orb never leaves the arena through a wall', () => {
  const m = quiet();
  const A = m.arena;
  for (const [vx, vy] of [[0, 400], [0, -400], [400, 300], [-300, 500]]) {
    m.orb.pos = { x: 0, y: 3 }; m.orb.vel = { x: vx, y: vy }; m.speedMult = 40; // cap off
    for (let i = 0; i < 240; i++) {
      step(m, {});
      if (m.phase !== 'play') break;
      assert.ok(Math.abs(m.orb.pos.y) <= A.halfWidth, 'stays inside long walls');
      if (Math.abs(m.orb.pos.y) >= A.goalHalfWidth) assert.ok(Math.abs(m.orb.pos.x) <= A.halfLength, 'stays inside short walls');
    }
    m.phase = 'play'; m.orb.visible = true;
  }
});

test('goal is scored, play waits 1.5 s, then resumes in the conceder zone', () => {
  const m = quiet();
  m.orb.pos = { x: -10, y: 0 }; m.orb.vel = { x: -12, y: 0 };
  const ev = run(m, 0.5);
  const goal = ev.find((e) => e.type === 'goal');
  assert.equal(goal.scorer, 'ai'); assert.equal(goal.conceder, 'you');
  assert.equal(m.players[1].score, 1);
  assert.equal(m.phase, 'goal');
  run(m, 1.6);
  assert.equal(m.phase, 'play');
  assert.ok(zoneOf(m.arena, 0, 0).contains(m.orb.pos), 'orb in conceder zone');
});

test('orb stopped for 2 s is relaunched', () => {
  const m = quiet();
  m.orb.pos = { x: 3, y: 1 }; m.orb.vel = { x: 0, y: 0 };
  assert.equal(run(m, 1.9).filter((e) => e.type === 'relaunch').length, 0);
  assert.equal(run(m, 0.2).filter((e) => e.type === 'relaunch').length, 1);
});

test('relaunch near a goal fires inward', () => {
  const m = quiet();
  m.orb.pos = { x: 10.5, y: 4 }; m.orb.vel = { x: 0, y: 0 };
  run(m, 2.05);
  assert.ok(m.orb.vel.x < 0);
});

test('players cannot leave their zone, even when dashing', () => {
  const m = quiet();
  run(m, 3, (_, i) => ({ you: { move: { x: 1, y: 1 }, dash: i % 50 === 0 }, ai: { move: { x: -1, y: -1 }, dash: i % 50 === 0 } }));
  for (const p of m.players) {
    assert.ok(zoneOf(m.arena, p.seat, CONFIG.player.radius - 1e-6).contains(p.pos));
  }
});

test('BLAST only works in range and respects the 0.8 s cooldown', () => {
  const m = quiet();
  const you = m.players[0];
  m.orb.pos = { x: you.pos.x + 10, y: 0 };
  let ev = step(m, { you: { blast: true, aimPoint: { x: 0, y: 0 } } });
  assert.ok(ev.some((e) => e.type === 'blastFail'));
  assert.equal(you.cd.blast, 0, 'failed blast keeps cooldown free');
  m.orb.pos = { x: you.pos.x + 1.5, y: 0 };
  ev = step(m, { you: { blast: true, aimPoint: { x: 10, y: 0 } } });
  assert.ok(ev.some((e) => e.type === 'blast'));
  assert.ok(m.orb.vel.x > 8);
  ev = step(m, { you: { blast: true } });
  assert.ok(!ev.some((e) => e.type === 'blast'), 'cooldown blocks second blast');
});

test('FIRE passive gives +10% BLAST force; same blast otherwise', () => {
  const hit = (wizard) => {
    const m = createMatch({ kickoff: false, players: [{ id: 'you', wizard, side: -1 }, { id: 'ai', wizard: wizard === 'ICE' ? 'FIRE' : 'ICE', side: 1 }] });
    const p = m.players[0];
    m.orb.pos = { x: p.pos.x + 1.2, y: 0 };
    step(m, { you: { blast: true, aimPoint: { x: 10, y: p.pos.y } } });
    return m.orb.vel.x;
  };
  const fire = hit('FIRE'), storm = hit('STORM');
  assert.ok(Math.abs(fire / storm - 1.1) < 0.02, `ratio ${fire / storm}`);
});

test('duplicate wizards are rejected', () => {
  assert.throws(() => createMatch({ players: [{ id: 'a', wizard: 'FIRE', side: -1 }, { id: 'b', wizard: 'FIRE', side: 1 }] }));
});

test('speed cap rises smoothly by quarter and never jumps', () => {
  const m = quiet();
  let prev = m.speedMult, maxJump = 0;
  for (let i = 0; i < 120 / CONFIG.sim.dt && m.phase !== 'ended'; i++) {
    m.orb.pos = { x: 0, y: 0 }; m.orb.vel = { x: 0, y: 5 }; m.players[0].score = 1; // keep play going, avoid tie
    step(m, {});
    maxJump = Math.max(maxJump, Math.abs(m.speedMult - prev)); prev = m.speedMult;
  }
  assert.ok(maxJump <= CONFIG.orb.multiplierRate * CONFIG.sim.dt + 1e-9);
  assert.ok(prev > 1.25 && prev <= 1.3 + 1e-9, `end multiplier ${prev}`);
  assert.ok(maxOrbSpeed(m) <= CONFIG.orb.baseMaxSpeed * 1.3 + 1e-9);
});

test('time up with a tie goes to sudden-death overtime; next goal wins', () => {
  const m = quiet();
  m.time = 0.01;
  const ev = run(m, 0.05, () => ({}));
  assert.ok(ev.some((e) => e.type === 'overtime'));
  m.orb.pos = { x: 10.5, y: 0 }; m.orb.vel = { x: 12, y: 0 };
  const ev2 = run(m, 0.5);
  assert.ok(ev2.some((e) => e.type === 'end' && e.winner === 'you'));
});

test('first to 5 wins', () => {
  const m = quiet();
  m.players[0].score = 4;
  m.orb.pos = { x: 10.5, y: 0 }; m.orb.vel = { x: 12, y: 0 };
  run(m, 0.5);
  assert.equal(m.phase, 'ended'); assert.equal(m.winner, 'you');
});

test('AI vs AI full match finishes without errors', () => {
  const m = createMatch({ seed: 7 });
  const a = createAI(m, 'you', 'HARD'), b = createAI(m, 'ai', 'NORMAL');
  let steps = 0;
  while (m.phase !== 'ended' && steps < 400 / CONFIG.sim.dt) {
    step(m, { you: thinkAI(a, m), ai: thinkAI(b, m) }); steps++;
  }
  assert.equal(m.phase, 'ended');
  assert.ok(m.players[0].score + m.players[1].score > 0, 'someone scored');
});

test('orb pinned into a corner by a player stays inside the walls', () => {
  const m = quiet();
  const you = m.players[0];
  m.orb.pos = { x: -11.3, y: 6.3 }; m.orb.vel = { x: 0, y: 0 };
  for (let i = 0; i < 600; i++) {
    step(m, { you: { move: { x: -1, y: 1 } } });
    assert.ok(Math.abs(m.orb.pos.y) <= m.arena.halfWidth - CONFIG.orb.radius + 1e-9);
    if (m.orb.visible && Math.abs(m.orb.pos.y) >= m.arena.goalHalfWidth) assert.ok(Math.abs(m.orb.pos.x) <= m.arena.halfLength - CONFIG.orb.radius + 1e-9);
  }
  void you;
});
