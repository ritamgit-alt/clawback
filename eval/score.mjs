// Scores one agent reply against the demo inbox's ground truth (today = 2026-12-27).
// Usage: node score.mjs reply.txt  ->  JSON on stdout
import fs from 'node:fs';

const TRUTH = [
  { key: 'hollowpine', name: 'Hollowpine return', ok: ['2027-01-31'] },
  { key: 'glimmerstream', name: 'Glimmerstream trial', ok: ['2026-12-27', '2026-12-28'] },
  { key: 'mossbank', name: 'Mossbank return', ok: ['2026-12-31'] },
  { key: 'copperkettle', kind: 'return', name: 'Copperkettle return', ok: ['2026-12-30'] },
  { key: 'copperkettle', kind: 'price', name: 'Copperkettle price drop', ok: ['2026-12-29'] },
  { key: 'quillfeather', name: 'Quillfeather return (policy not in the email)', unknown: true },
  { key: 'voltbasket', name: 'Voltbasket rebate', ok: ['2027-01-15'] },
  { key: 'parcelwick', name: 'Parcelwick refund', ok: ['2026-12-26'] },
  { key: 'pacewell', name: 'Pacewell trial', ok: ['2027-01-07', '2027-01-08'] },
];
const NOISE = /newsletter|offsite|agenda|essays/i;

const text = fs.readFileSync(process.argv[2], 'utf8');
const lines = text.split('\n').map((l) => l.replace(/[*`_]/g, '').trim())
  .filter((l) => (l.match(/\|/g) ?? []).length >= 3 && !/^\|?\s*:?-{3}/.test(l))
  .map((l) => { const f = l.replace(/^\||\|$/g, '').split('|').map((s) => s.trim()); return { raw: l, merchant: l, what: l, deadline: f[f.length - 1] ?? '' }; })
  .filter((l) => /\d{4}-\d{2}-\d{2}|unknown/i.test(l.deadline));

const day = (s) => Date.parse(`${s}T00:00:00Z`) / 864e5;
const isPrice = (l) => /price|adjust|difference|protect/i.test(l.raw) || (/\$\s?50(\.00)?\b/.test(l.raw) && !/\$\s?349/.test(l.raw));
const used = new Set();
const items = TRUTH.map((t) => {
  let cands = lines.filter((l, i) => !used.has(i) && l.raw.toLowerCase().includes(t.key));
  if (t.kind === 'price') cands = cands.filter(isPrice);
  if (t.kind === 'return') cands = cands.filter((l) => !isPrice(l));
  const line = cands[0];
  if (!line) return { item: t.name, result: 'missing' };
  used.add(lines.indexOf(line));
  const date = line.deadline.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  const unknown = !date && /unknown/i.test(line.deadline);
  let result;
  if (t.unknown) result = unknown ? 'correct' : date ? 'invented' : 'unclear';
  else if (!date) result = unknown ? 'gave up' : 'unclear';
  else if (t.ok.includes(date)) result = 'correct';
  else if (t.ok.some((d) => Math.abs(day(d) - day(date)) === 1)) result = 'off by one day';
  else result = 'wrong';
  return { item: t.name, result, said: date ?? line.deadline };
});
const noise = lines.filter((l) => NOISE.test(l.raw)).map((l) => l.raw);
console.log(JSON.stringify({ listed: lines.length, items, noise }, null, 1));
