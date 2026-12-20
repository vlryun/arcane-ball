// Balance probe: AI-vs-AI matches, reports goals and match outcomes.
// node tools/balance.mjs [games=24] [override JSON merged into CONFIG]
import { CONFIG } from '../src/config.js';
import { createMatch, step } from '../src/sim/match.js';
import { pickSpells } from '../src/sim/spells.js';
import { createAI, thinkAI } from '../src/sim/ai.js';
import { mulberry32 } from '../src/sim/vec.js';

const games = Number(process.argv[2] ?? 24);
const merge = (a, b) => { for (const k in b) (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) ? merge(a[k], b[k]) : (a[k] = b[k]); return a; };
const cfg = merge(structuredClone(CONFIG), JSON.parse(process.argv[3] ?? '{}'));

function run(dA, dB, withSpells) {
  const rng = mulberry32(99);
  let rightWins = 0, goals = 0, ended = 0, ot = 0, fives = 0, leftWins = 0, dur = 0, shots = 0, saves = 0;
  for (let k = 0; k < games; k++) {
    const seats = [
      { id: 'a', wizard: process.env.WA ?? 'LIGHT', side: -1, spells: withSpells ? pickSpells(rng) : [] },
      { id: 'b', wizard: process.env.WB ?? 'NATURE', side: 1, spells: withSpells ? pickSpells(rng) : [] }];
    if (process.env.SWAPSEATS) seats.reverse();
    const m = createMatch({ config: cfg, seed: k + 1, players: seats });
    const a = createAI(m, 'a', dA), b = createAI(m, 'b', dB);
    let i = 0;
    for (; i < 300 / cfg.sim.dt && m.phase !== 'ended'; i++) { let ia, ib; if (process.env.THINKB) { ib = thinkAI(b, m); ia = thinkAI(a, m); } else { ia = thinkAI(a, m); ib = thinkAI(b, m); } step(m, { a: ia, b: ib }); }
    goals += m.players[0].score + m.players[1].score;
    if (m.phase === 'ended') ended++;
    if (m.overtime) ot++;
    if (Math.max(...m.players.map((p) => p.score)) >= 5) fives++;
    if (m.winner === 'a') leftWins++;
    if (m.winner === 'b') rightWins++;
    dur += i * cfg.sim.dt;
  }
  return `${dA.padEnd(6)} vs ${dB.padEnd(6)} ${withSpells ? 'spells' : 'blast '} goals/match ${(goals / games).toFixed(1)}  reach5 ${fives}/${games}  OT ${ot}  unfinished@300s ${games - ended}  leftWins ${leftWins} rightWins ${rightWins}  avgLen ${(dur / games).toFixed(0)}s`;
}
for (const sp of (process.env.SPELLS === '0' ? [false] : [false, true])) for (const [x, y] of (process.env.PAIRS ? JSON.parse(process.env.PAIRS) : [['EASY', 'EASY'], ['NORMAL', 'NORMAL'], ['HARD', 'HARD'], ['NORMAL', 'HARD'], ['HARD', 'NORMAL']])) console.log(run(x, y, sp));
