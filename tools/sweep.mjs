// Quick sweep: goals/match for NORMAL-NORMAL (blast only) and HARD-HARD (spells) per override.
import { execFileSync } from 'node:child_process';
const cases = JSON.parse(process.argv[2]);
for (const [name, o] of Object.entries(cases)) {
  const out = execFileSync('node', ['tools/balance.mjs', '16', JSON.stringify(o)], { encoding: 'utf8' }).split('\n');
  const pick = (re) => (out.find((l) => re.test(l)) ?? '').replace(/^.*goals\/match/, 'g').replace(/leftWins.*$/, '');
  console.log(name.padEnd(22), '| NN', pick(/NORMAL vs NORMAL blast/), '| HH+sp', pick(/HARD {3}vs HARD {3}spells/));
}
