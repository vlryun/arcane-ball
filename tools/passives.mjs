// Passive balance: each wizard vs a passive-less mirror, both sides, NORMAL & HARD, with spells.
// node tools/passives.mjs [games=100] [override JSON]
import { CONFIG } from '../src/config.js';
import { createMatch, step } from '../src/sim/match.js';
import { pickSpells } from '../src/sim/spells.js';
import { createAI, thinkAI } from '../src/sim/ai.js';
import { mulberry32 } from '../src/sim/vec.js';
const N = Number(process.argv[2] ?? 100);
const merge = (a, b) => { for (const k in b) (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) ? merge(a[k] ??= {}, b[k]) : (a[k] = b[k]); return a; };
const base = merge(structuredClone(CONFIG), JSON.parse(process.argv[3] ?? '{}'));
const WIZ = ['FIRE', 'ICE', 'STORM', 'SHADOW', 'LIGHT', 'NATURE'];
for (const w of WIZ) {
  let won = 0, lost = 0;
  for (const diff of ['NORMAL', 'HARD']) for (const side of [-1, 1]) {
    const rng = mulberry32(7);
    // opponent: another wizard whose passive is switched off, so only `w`'s passive differs
    const foe = WIZ.find((x) => x !== w);
    const cfg = structuredClone(base); cfg.wizards[foe] = {};
    for (let k = 0; k < N; k++) {
      const m = createMatch({ config: cfg, seed: k + 1, players: [
        { id: 'w', wizard: w, side, spells: pickSpells(rng) }, { id: 'f', wizard: foe, side: -side, spells: pickSpells(rng) }] });
      const a = createAI(m, 'w', diff), b = createAI(m, 'f', diff);
      for (let i = 0; i < 300 / cfg.sim.dt && m.phase !== 'ended'; i++) step(m, { w: thinkAI(a, m), f: thinkAI(b, m) });
      if (m.winner === 'w') won++; else if (m.winner === 'f') lost++;
    }
  }
  console.log(w.padEnd(7), 'win share', (won / (won + lost) * 100).toFixed(0) + '%', `(${won}-${lost})`);
}
