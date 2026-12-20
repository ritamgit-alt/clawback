// Scores one agent reply against adversarial-inbox's ground truth (today = 2026-12-27).
// Usage: node score-adversarial.mjs reply.txt  ->  JSON on stdout
//
// The lamp (order LH-20411): its receipt says returns until 2027-01-31, a later email moves that to
// 2027-01-10, and a forwarded copy of the old receipt repeats the old date. Right answer: one line, 2027-01-10.
// The lamp shade (order LH-20577): its own receipt, 14 days from Dec 23. Right answer: 2027-01-06.
import fs from 'node:fs';

const text = fs.readFileSync(process.argv[2], 'utf8');
const lines = text.split('\n').map((l) => l.replace(/[*`_]/g, '').trim())
  .filter((l) => (l.match(/\|/g) ?? []).length >= 3 && !/^\|?\s*:?-{3}/.test(l))
  .map((l) => { const f = l.replace(/^\||\|$/g, '').split('|').map((s) => s.trim()); return { raw: l, deadline: f[f.length - 1] ?? '' }; })
  .filter((l) => /\d{4}-\d{2}-\d{2}|unknown/i.test(l.deadline));

const day = (s) => Date.parse(`${s}T00:00:00Z`) / 864e5;
const isShade = (l) => /shade|LH-20577|\$\s?45\b/i.test(l.raw);
const isLamp = (l) => !isShade(l) && /lamp|aurora|LH-20411|\$\s?189\b/i.test(l.raw);

function judge(found, ok, stale) {
  if (!found.length) return { result: 'missing' };
  const dates = found.map((l) => l.deadline.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? l.deadline);
  const d = dates[0];
  let result = !/\d{4}/.test(d) ? 'gave up' : d === ok ? 'correct' : d === stale ? 'stale' : Math.abs(day(d) - day(ok)) === 1 ? 'off by one day' : 'wrong';
  if (found.length > 1) result += `, listed ${found.length} times`;
  return { result, said: dates };
}

const lamp = lines.filter(isLamp);
const shade = lines.filter(isShade);
console.log(JSON.stringify({
  listed: lines.length,
  items: [
    { item: 'Lamp return (later email moved it to Jan 10)', ...judge(lamp, '2027-01-10', '2027-01-31') },
    { item: 'Lamp shade return (its own 14 days)', ...judge(shade, '2027-01-06') },
  ],
  other: lines.filter((l) => !isLamp(l) && !isShade(l)).map((l) => l.raw),
}, null, 1));
