// Mixed-difficulty probe for TRINITY / CHAOS: every match has different AI levels, rotated over
// seats and wizards, so win share per level shows whether higher levels really play better.
// node tools/diffmix.mjs [games=120] [mode=CHAOS] [arena]
import { CONFIG } from '../src/config.js';
import { createMatch, step } from '../src/sim/match.js';
import { pickSpells } from '../src/sim/spells.js';
import { createAI, thinkAI } from '../src/sim/ai.js';
import { mulberry32 } from '../src/sim/vec.js';

const games = Number(process.argv[2] ?? 120), mode = process.argv[3] ?? 'CHAOS', arena = process.argv[4];
const LV = mode === 'TRINITY' ? ['EASY', 'NORMAL', 'MASTER'] : ['EASY', 'NORMAL', 'HARD', 'MASTER'];
const WIZ = ['FIRE', 'ICE', 'STORM', 'SHADOW', 'LIGHT', 'NATURE'];
const n = LV.length, wins = Object.fromEntries(LV.map((l) => [l, 0])), places = Object.fromEntries(LV.map((l) => [l, 0]));
const rng = mulberry32(11);
let goals = 0, dur = 0;
for (let k = 0; k < games; k++) {
  const lv = LV.map((_, i) => LV[(i + k) % n]);
  const m = createMatch({ mode, arena, seed: k + 1, players: lv.map((_, i) => ({ id: 'p' + i, wizard: WIZ[(k + i) % 6], spells: pickSpells(rng) })) });
  const ais = m.players.map((p, i) => createAI(m, p.id, lv[i]));
  let i = 0;
  for (; i < 400 / CONFIG.sim.dt && m.phase !== 'ended'; i++) for (const e of step(m, Object.fromEntries(ais.map((a) => [a.id, thinkAI(a, m)])))) if (e.type === 'goal') goals++;
  dur += i * CONFIG.sim.dt;
  if (m.phase !== 'ended') continue;
  m.players.forEach((p, j) => { places[lv[j]] += p.place; if (p.id === m.winner) wins[lv[j]]++; });
}
console.log(`${mode}${arena ? ' ' + arena : ''} x${games}: goals ${(goals / games).toFixed(1)} len ${(dur / games).toFixed(0)}s | ` + LV.map((l) => `${l} win ${Math.round(100 * wins[l] / games)}% avgPlace ${(places[l] / games).toFixed(2)}`).join(' | '));
