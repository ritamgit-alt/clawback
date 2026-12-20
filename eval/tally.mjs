// Tallies scored runs: node tally.mjs results/clawback-final
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const dir = process.argv[2];
const score = (f) => JSON.parse(execFileSync('node', [fileURLToPath(new URL('./score.mjs', import.meta.url)), f], { encoding: 'utf8' }));
const out = {};
for (const agent of ['plain', 'clawback']) {
  const runs = fs.readdirSync(dir).filter((f) => f.startsWith(`${agent}-`) && f.endsWith('.txt')).sort((a, b) => parseInt(a.split('-')[1]) - parseInt(b.split('-')[1]));
  const t = { runs: runs.length, perfect: 0, counts: {}, perItem: {}, noise: 0, followups: 0, seconds: [], reminders: [] };
  for (const f of runs) {
    const s = score(`${dir}/${f}`);
    const base = f.replace(/\.txt$/, '');
    const meta = JSON.parse(fs.readFileSync(`${dir}/${base}.meta.json`, 'utf8'));
    t.seconds.push(meta.seconds);
    if (fs.existsSync(`${dir}/${base}.followup`)) t.followups++;
    const ledger = `${dir}/${base}.ledger/ledger.json`;
    t.reminders.push(fs.existsSync(ledger)
      ? JSON.parse(fs.readFileSync(ledger, 'utf8')).items.flatMap((i) => i.reminders ?? []).filter((r) => r.job).length
      : meta.jobs_created);
    if (s.noise.length) t.noise++;
    let ok = !s.noise.length;
    for (const i of s.items) {
      t.counts[i.result] = (t.counts[i.result] ?? 0) + 1;
      (t.perItem[i.item] ??= {})[i.result] = (t.perItem[i.item][i.result] ?? 0) + 1;
      if (i.result !== 'correct') ok = false;
    }
    if (ok) t.perfect++;
    console.log(agent, base.split('-')[1].padStart(2), s.items.map((i) => (i.result === 'correct' ? '✓' : i.result[0].toUpperCase())).join(''), s.noise.length ? 'noise' : '', `${meta.seconds}s`);
  }
  t.seconds.sort((a, b) => a - b);
  t.medianSeconds = t.seconds[t.seconds.length >> 1];
  out[agent] = t;
}
console.log('legend: ✓ correct, M missing, W wrong, O off by one, I invented, G gave up, U unclear');
console.log(JSON.stringify(out, (k, v) => (k === 'seconds' ? undefined : v), 1));
