#!/usr/bin/env node
// The right half of the Telegram demo: while you chat with the Clawback bot, this shows what the agent
// does (from OpenClaw's own session trace) and what the deterministic Clawback CLI answered (from
// demo/trace-cli.mjs). After the receipt it lists the reminders and fires today's; after "done" it
// shows the scoreboard. Started by demo/telegram-demo.sh, which sets the environment below.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const OC = process.env.OPENCLAW_BIN || 'openclaw';
const HOME = process.env.DEMO_HOME;
const TRACE = `${HOME}/trace.jsonl`;
const KEY = process.env.CB_SESSION_KEY || 'agent:clawback:main';
const TIMELINE = process.env.CB_TIMELINE || '';
const CLI = process.env.CLAWBACK_REAL_CLI;
const MODEL = process.env.CB_MODEL || ''; // e.g. "Gemini Flash-Lite", shown on each new message

const B = '\x1b[1m', D = '\x1b[2m', C = '\x1b[36m', Y = '\x1b[33m', G = '\x1b[32m', M = '\x1b[35m', R = '\x1b[0m';
const cols = () => Math.max(40, (process.stdout.columns || 90) - 2);
const clip = (s, n = cols()) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const say = (s = '') => process.stdout.write(s + '\n');
const mark = (what) => { if (TIMELINE) fs.appendFileSync(TIMELINE, `${what} ${Date.now()}\n`); };
const cb = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: process.env });
const ledger = () => { try { return JSON.parse(cb('list', '--status', 'all', '--json').stdout); } catch { return []; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scene = (t) => { say(''); say(`${B}━━ ${t}${R}`); };

// ── What the Clawback CLI printed, one call at a time ────────────────────────────────────────────
function showCall({ args, code, out }) {
  const cmd = args[0];
  const shown = args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ');
  say(`${C}  $ clawback ${clip(shown, cols() - 14)}${R}`);
  const lines = out.split('\n').filter((l) => l.trim());
  const pick = [];
  if (cmd === 'scan') {
    try { const j = JSON.parse(out); pick.push(`${j.scanned} emails · ${j.candidates} look like money-back items · ${j.ignored_as_noise} ignored as noise`); } catch {}
  } else if (cmd === 'add') {
    for (const l of lines) {
      const a = l.match(/^(Added|Updated) \S+\s+(.*?) — .*?(\(\$[\d,.]+[^)]*\)).* · (.*)$/);
      if (a) pick.push(`✚ ${a[2]} ${a[3]} → ${a[4]}`);
      else if (/^\s+why:/.test(l)) pick.push(`   ${l.trim()}`);
      else if (/^NEEDS INPUT|^Refused|^Error/.test(l)) pick.push(l.trim());
    }
  } else if (cmd === 'policy-set') {
    const m = out.match(/policy: (\{.*\})/);
    if (m) { const p = JSON.parse(m[1]); pick.push(`📚 learned: ${p.name} gives ${p.return_days} days${p.user_said ? ` (you said: "${p.user_said}")` : ` (source: ${p.source})`}`); }
    else pick.push(...lines.slice(0, 2));
  } else if (cmd === 'schedule') {
    const n = lines.filter((l) => l.startsWith('⏰')).length;
    pick.push(n ? `⏰ ${n} reminder${n > 1 ? 's' : ''} scheduled as OpenClaw automations` : lines[0] ?? '');
  } else if (cmd === 'draft') {
    pick.push(...lines.filter((l) => /^(To|Subject):/.test(l)));
  } else if (cmd === 'digest' || cmd === 'list' || cmd === 'due') {
    if (cmd === 'digest') pick.push(lines.find((l) => /recoverable/.test(l)) ?? lines[0] ?? '');
    else pick.push(`${lines.length} lines`);
  } else {
    pick.push(...lines.slice(0, 3));
  }
  for (const l of pick.slice(0, 20)) {
    const t = l.replace(/^NEEDS INPUT \[POLICY_UNKNOWN\] (.*?):.*$/, '❓ $1: return window unknown → must ask you, not guess')
      .replace(/^NEEDS INPUT \[(\w+)\] (.*?):.*$/, '⛔ refused [$1] $2: no proof yet');
    const color = /^[❓⛔]/.test(t) ? Y : /^(✚|✅|📚|⏰)/.test(t) ? G : D;
    say(`${color}    ${clip(t, cols() - 4)}${R}`);
  }
  if (code && code !== 3) say(`${Y}    (exit ${code})${R}`);
}

let traceAt = 0;
function pollTrace() {
  let buf;
  try { buf = fs.readFileSync(TRACE, 'utf8'); } catch { return; }
  if (buf.length <= traceAt) return;
  const fresh = buf.slice(traceAt); const end = fresh.lastIndexOf('\n');
  if (end < 0) return;
  traceAt += end + 1;
  for (const l of fresh.slice(0, end).split('\n')) {
    let call; try { call = JSON.parse(l); } catch { continue; }
    if (!busy) { busy = true; turns++; mark(`in${turns}`); say(''); say(`${M}📩 Telegram → OpenClaw agent "clawback"${MODEL ? ` (${MODEL})` : ""}${R}`); }
    showCall(call); lastCall = Date.now();
  }
}

// ── OpenClaw's own trace of the agent's turns ───────────────────────────────────────────────────
let lastReply = 0, lastCall = 0, turns = 0, busy = false;
function onTraceLine(line) {
  const m = line.match(/^\S+\s+(\S+)\s+\S+\s*(\S*)\s*(.*)$/);
  if (!m) return;
  const [, ev, tool, rest] = m;
  if (ev === 'session.ended') {
    pollTrace();
    if (busy) { busy = false; lastReply = Date.now(); mark(`out${turns}`); say(`${M}💬 reply sent to Telegram${R}`); }
  }
}
function follow() {
  const p = spawn(OC, ['sessions', 'tail', '--agent', 'clawback', '--session-key', KEY, '--follow', '--tail', '0'], { stdio: ['ignore', 'pipe', 'ignore'] });
  let rest = '';
  p.stdout.on('data', (d) => { rest += d; const parts = rest.split('\n'); rest = parts.pop(); for (const l of parts) onTraceLine(l); });
  p.on('exit', () => setTimeout(follow, 1500));
}

// ── The parts the terminal does itself ──────────────────────────────────────────────────────────
function demoJobs() {
  const r = spawnSync(OC, ['automations', 'list', '--json'], { encoding: 'utf8' });
  try {
    const j = JSON.parse(r.stdout.slice(r.stdout.indexOf('{')));
    return (j.jobs ?? j).filter((x) => /^clawback /.test(x.name) && x.payload?.env?.CLAWBACK_HOME === HOME)
      .map((x) => ({ id: x.id, name: x.name, at: x.schedule?.at ?? '' })).sort((a, b) => a.at.localeCompare(b.at));
  } catch { return []; }
}
// The agent has answered: OpenClaw reported the turn's end, or (fallback) no CLI call for 20 s.
const settled = (ms = 3000) => {
  if (busy && lastCall && Date.now() - lastCall > 20000) { busy = false; lastReply = Date.now() - ms; mark(`out${turns}`); }
  return !busy && lastReply && Date.now() - lastReply > ms;
};

async function reminders() {
  await sleep(4000);
  mark('reminders');
  scene('The reminders it scheduled for itself, as OpenClaw automations');
  const jobs = demoJobs();
  const items = Object.fromEntries(ledger().map((i) => [i.id, i]));
  for (const j of jobs.slice(0, 8)) {
    const [, id, tag] = j.name.split(' ');
    say(`  ${j.at.slice(0, 10)}  ${tag.padEnd(4)} ${clip(items[id] ? `${items[id].merchant} · ${items[id].item}` : id, cols() - 20)}`);
  }
  if (jobs.length > 8) say(`${D}  … ${jobs.length - 8} more, ${jobs.length} in all${R}`);
  say(`${D}  Each one runs the Clawback CLI on time and posts to Telegram: no model, no tokens.${R}`);
  await sleep(9000);

  mark('fire');
  scene('Fast-forward to the morning of Dec 27: run today\'s reminder job');
  const g = ledger().find((i) => i.merchant === 'Glimmerstream');
  const job = jobs.find((j) => g && j.name === `clawback ${g.id} T-0`);
  if (!job) { say(`${Y}  (no T-0 reminder for Glimmerstream)${R}`); return; }
  say(`${C}  $ openclaw automations run ${job.id}${R}`);
  if (process.env.CB_DRY) { say(`${D}    (dry run: not fired)${R}`); mark('fired'); return; }
  const r = spawnSync(OC, ['automations', 'run', job.id, '--wait'], { encoding: 'utf8' });
  try {
    const run = JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))).run ?? {};
    say(`${G}    ran in ${run.durationMs} ms · ${run.deliveryStatus === 'delivered' ? 'delivered to Telegram 📱' : `not delivered (${run.deliveryStatus})`}${R}`);
  } catch { say(`${Y}    ${clip(r.stdout.trim() || r.stderr.trim())}${R}`); }
  mark('fired');
}

async function scoreboard() {
  await sleep(4000);
  mark('score');
  scene('The scoreboard');
  for (const l of cb('stats').stdout.trim().split('\n')) say(`  ${l}`);
  mark('end');
}

async function main() {
  process.stdout.write('\x1b[2J\x1b[H');
  say(`${B}🦞 Clawback${R}  ${D}behind the scenes of the Telegram chat on the left${R}`);
  scene(`A fictional December inbox: ${fs.readdirSync(`${process.env.WS}/inbox`).length} emails`);
  for (const f of fs.readdirSync(`${process.env.WS}/inbox`).sort()) say(`  ${f}`);
  mark('start');
  follow();
  setInterval(pollTrace, 300);

  // Wait for the receipt to land in the ledger, then for the agent to finish its reply.
  while (!(ledger().some((i) => /parcelwick/i.test(i.merchant) && /jacket|trailrunner/i.test(i.item)) && settled())) await sleep(500);
  await reminders();
  while (!(ledger().some((i) => i.merchant === 'Glimmerstream' && i.status === 'done') && settled())) await sleep(500);
  await scoreboard();
  say('');
  say(`${D}(done)${R}`);
  setInterval(() => {}, 1 << 30);
}
main();
