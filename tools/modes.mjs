// TRINITY / CHAOS probe: AI-only matches. Reports goals, how matches end, length, and wins per
// seat (fairness: seats are rotated through the wizards so no seat keeps one passive).
// node tools/modes.mjs [games=60] [mode=both] [difficulty=NORMAL]
import { CONFIG } from '../src/config.js';
import { createMatch, step } from '../src/sim/match.js';
import { pickSpells } from '../src/sim/spells.js';
import { createAI, thinkAI } from '../src/sim/ai.js';
import { mulberry32 } from '../src/sim/vec.js';

const games = Number(process.argv[2] ?? 60);
const modes = process.argv[3] ? [process.argv[3]] : ['TRINITY', 'CHAOS'];
const diff = process.argv[4] ?? 'NORMAL';
const WIZ = ['FIRE', 'ICE', 'STORM', 'SHADOW', 'LIGHT', 'NATURE'];
for (const mode of modes) {
  const n = mode === 'TRINITY' ? 3 : 4;
  const off = Number(process.env.SEED ?? 0); const rng = mulberry32(5 + off);
  const seatWins = Array(n).fill(0), wizWins = {}, wizGames = {};
  let goals = 0, byElim = 0, byTime = 0, ot = 0, unfinished = 0, dur = 0, own = 0, firstOut = 0;
  for (let k = 0; k < games; k++) {
    const wiz = Array.from({ length: n }, (_, i) => WIZ[(k + i * (n === 3 ? 2 : 1)) % 6]); // rotates wizards over seats
    const m = createMatch({ mode, arena: process.env.ARENA, seed: k + 1 + off * 1000, players: wiz.map((w, i) => ({ id: 'p' + i, wizard: w, spells: process.env.SPELLS === '0' ? [] : pickSpells(rng) })) });
    const ais = m.players.map((p) => createAI(m, p.id, diff));
    let i = 0, outAt = null;
    for (; i < 400 / CONFIG.sim.dt && m.phase !== 'ended'; i++) {
      for (const e of step(m, Object.fromEntries(ais.map((a) => [a.id, thinkAI(a, m)])))) {
        if (e.type === 'goal') { goals++; if (!e.scorer) own++; }
        if (e.type === 'eliminated' && outAt === null) outAt = m.elapsed;
      }
    }
    for (const w of wiz) wizGames[w] = (wizGames[w] ?? 0) + 1;
    if (m.phase !== 'ended') { unfinished++; continue; }
    const win = m.players.find((p) => p.id === m.winner);
    seatWins[win.seat]++; wizWins[win.wizard] = (wizWins[win.wizard] ?? 0) + 1;
    if (m.players.filter((p) => !p.out).length === 1) byElim++; else byTime++;
    if (m.overtime) ot++;
    if (outAt !== null) firstOut += outAt;
    dur += i * CONFIG.sim.dt;
  }
  const done = games - unfinished;
  console.log(`${mode} ${diff} x${games}: goals/match ${(goals / games).toFixed(1)} (own ${own})  ends: last-standing ${byElim}, time ${byTime} (OT ${ot}), unfinished ${unfinished}  avgLen ${(dur / done).toFixed(0)}s`);
  console.log(`  seat wins ${seatWins.join(' / ')}   wizard win% ${WIZ.map((w) => `${w} ${Math.round(100 * (wizWins[w] ?? 0) / (wizGames[w] || 1))}`).join(', ')}`);
}
