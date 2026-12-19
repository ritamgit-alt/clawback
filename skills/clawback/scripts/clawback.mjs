#!/usr/bin/env node
// Clawback: the ledger and deadline engine behind the Clawback OpenClaw skill.
// Zero dependencies; runs on the Node that OpenClaw already needs.
//
// The agent does the reading (emails, receipt photos, chat) and the talking.
// This script does the parts that must be exact: date math, merchant policy rules,
// the ledger, the money totals, and scheduling OpenClaw automations.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(HERE, '..');
const BUNDLED_POLICIES = path.join(SKILL_DIR, 'policies.json');

const home = () => process.env.CLAWBACK_HOME || path.join(os.homedir(), '.clawback');
const ledgerPath = () => path.join(home(), 'ledger.json');
const userPoliciesPath = () => path.join(home(), 'policies.json');
const openclawBin = () => process.env.CLAWBACK_OPENCLAW_BIN || 'openclaw';
// Which OpenClaw agent owns the reminder jobs: set by setup.sh, else inferred from the agent dir.
const agentId = () => process.env.CLAWBACK_AGENT || (process.env.OPENCLAW_AGENT_DIR ?? '').match(/agents\/([^/]+)\/agent\/?$/)?.[1];

// ───────────────────────────── dates ─────────────────────────────
// All dates are calendar days (YYYY-MM-DD). A deadline is the last day the action still counts.

const DAY = 86400000;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const toUTC = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUTC = (t) => new Date(t).toISOString().slice(0, 10);
export const addDays = (s, n) => fromUTC(toUTC(s) + n * DAY);
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / DAY);
export const addMonths = (s, n) => {
  const [y, m, d] = s.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return fromUTC(target.getTime());
};
export function today() {
  if (process.env.CLAWBACK_TODAY) return process.env.CLAWBACK_TODAY;
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}
const pretty = (s) =>
  new Date(toUTC(s)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

function parseDate(v, field) {
  if (v == null || v === '') return undefined;
  const s = String(v).trim();
  if (isDate(s)) return s;
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new CbError('BAD_DATE', `Can't read ${field} "${s}". Use YYYY-MM-DD.`);
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ───────────────────────────── money ─────────────────────────────

function parseMoney(v) {
  if (v == null || v === '') return undefined;
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
}
const SYMBOL = { USD: '$', CAD: 'CA$', AUD: 'A$', EUR: '€', GBP: '£', INR: '₹', JPY: '¥' };
export const money = (n, cur = 'USD') =>
  `${SYMBOL[cur] ?? cur + ' '}${(n ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// What an open item is worth if the user acts in time. Warranties protect value
// rather than recover it, so they don't count towards "recoverable".
export const atStake = (it) => (it.kind === 'warranty' ? 0 : it.potential ?? it.amount ?? 0);

// ───────────────────────────── errors / io ─────────────────────────────

class CbError extends Error {
  constructor(code, message, exitCode = 2) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
  }
}

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw new CbError('BAD_FILE', `${file} is not valid JSON: ${e.message}`);
  }
}
function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

export function loadLedger() {
  const l = readJSON(ledgerPath(), null) ?? { version: 1, currency: 'USD', items: [], events: [] };
  l.items ??= [];
  l.events ??= [];
  return l;
}
export const saveLedger = (l) => writeJSON(ledgerPath(), l);

// ───────────────────────────── policies ─────────────────────────────

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function loadPolicies() {
  const bundled = readJSON(BUNDLED_POLICIES, { merchants: [] }).merchants ?? [];
  const user = readJSON(userPoliciesPath(), { merchants: [] }).merchants ?? [];
  // User-taught policies win over bundled ones with the same name.
  const seen = new Set(user.map((p) => norm(p.name)));
  return [...user.map((p) => ({ ...p, origin: 'taught' })), ...bundled.filter((p) => !seen.has(norm(p.name))).map((p) => ({ ...p, origin: 'bundled' }))];
}

export function findPolicy(merchant) {
  const key = norm(merchant);
  if (!key) return undefined;
  const all = loadPolicies();
  return (
    all.find((p) => norm(p.name) === key || (p.aliases ?? []).some((a) => norm(a) === key)) ??
    all.find((p) => key.includes(norm(p.name)) || norm(p.name).includes(key))
  );
}

// Holiday windows: items bought between purchased_from and purchased_to (MM-DD)
// can be returned until return_by (MM-DD), in the year after purchased_from if the
// window wraps past New Year.
export function holidayDeadline(policy, purchase) {
  const h = policy?.holiday_window;
  if (!h) return undefined;
  const y = Number(purchase.slice(0, 4));
  for (const startYear of [y, y - 1]) {
    const from = `${startYear}-${h.purchased_from}`;
    const toYear = h.purchased_to < h.purchased_from ? startYear + 1 : startYear;
    const to = `${toYear}-${h.purchased_to}`;
    if (purchase >= from && purchase <= to) {
      const byYear = h.return_by < h.purchased_from ? startYear + 1 : startYear;
      return `${byYear}-${h.return_by}`;
    }
  }
  return undefined;
}

// ───────────────────────────── obligations ─────────────────────────────

const KINDS = {
  return: { action: 'return it', verb: 'Return' },
  trial: { action: 'cancel before it renews', verb: 'Cancel' },
  price_adjust: { action: 'claim the price adjustment', verb: 'Claim' },
  rebate: { action: 'submit the rebate', verb: 'Submit' },
  refund_pending: { action: 'chase the refund', verb: 'Chase' },
  warranty: { action: 'file a warranty claim if it breaks', verb: 'Claim' },
};
const KIND_ALIASES = {
  returns: 'return', 'return-window': 'return', subscription: 'trial', 'free-trial': 'trial', free_trial: 'trial',
  'price-adjust': 'price_adjust', 'price-protection': 'price_adjust', price_protection: 'price_adjust', price_match: 'price_adjust',
  refund: 'refund_pending', 'refund-pending': 'refund_pending', guarantee: 'warranty',
};
const normKind = (k) => {
  const s = String(k ?? '').toLowerCase().trim();
  const kind = KIND_ALIASES[s] ?? s;
  if (!KINDS[kind]) throw new CbError('BAD_KIND', `Unknown kind "${k}". Use one of: ${Object.keys(KINDS).join(', ')}.`);
  return kind;
};

const makeId = (it) =>
  'cb-' + crypto.createHash('sha1').update([it.kind, norm(it.merchant), norm(it.order_id), norm(it.item)].join('|')).digest('hex').slice(0, 6);

// Works out the deadline, and records in plain words how it got there, so the
// agent can explain it and the user can check it.
export function computeDeadline(it, now = today()) {
  if (it.deadline) return { deadline: parseDate(it.deadline, 'deadline'), basis: it.deadline_basis ?? 'date stated by the merchant' };
  const purchase = parseDate(it.purchase_date, 'purchase_date') ?? now;
  const policy = findPolicy(it.merchant);
  const cite = policy ? ` (${policy.origin === 'taught' ? 'policy you taught me' : 'known policy'}${policy.source ? `: ${policy.source}` : ''})` : '';

  switch (it.kind) {
    case 'return': {
      const days = it.return_days ?? policy?.return_days;
      if (days == null) throw new CbError('POLICY_UNKNOWN', `I don't know ${it.merchant}'s return window. Ask the user or look it up, then run: policy-set "${it.merchant}" --days N --source <url>`, 3);
      let deadline = addDays(purchase, Number(days));
      let basis = `${days}-day return window from ${pretty(purchase)}${it.return_days != null ? '' : cite}`;
      const hol = it.return_days == null ? holidayDeadline(policy, purchase) : undefined;
      if (hol && hol > deadline) {
        deadline = hol;
        basis = `holiday return window: bought ${pretty(purchase)}, returnable until ${pretty(hol)}${cite}`;
      }
      return { deadline, basis };
    }
    case 'trial': {
      const start = parseDate(it.start_date, 'start_date') ?? purchase;
      const renews = parseDate(it.renews_on, 'renews_on') ?? (it.trial_days != null ? addDays(start, Number(it.trial_days)) : undefined);
      if (!renews) throw new CbError('MISSING_FIELD', 'A trial needs renews_on, or trial_days with start_date.');
      return { deadline: addDays(renews, -1), basis: `renews ${pretty(renews)}, so cancel by the day before` };
    }
    case 'price_adjust': {
      const days = it.price_adjust_days ?? policy?.price_adjust_days;
      if (days == null) throw new CbError('POLICY_UNKNOWN', `I don't know ${it.merchant}'s price-adjustment window. Ask the user or look it up, then run: policy-set "${it.merchant}" --price-adjust-days N --source <url>`, 3);
      return { deadline: addDays(purchase, Number(days)), basis: `${days}-day price-adjustment window from ${pretty(purchase)}${it.price_adjust_days != null ? '' : cite}` };
    }
    case 'warranty': {
      const months = it.warranty_months ?? policy?.warranty_months;
      if (months == null) throw new CbError('MISSING_FIELD', 'A warranty needs warranty_months (or a deadline).');
      return { deadline: addDays(addMonths(purchase, Number(months)), -1), basis: `${months}-month warranty from ${pretty(purchase)}` };
    }
    case 'refund_pending': {
      const due = parseDate(it.expected_by, 'expected_by') ?? addDays(purchase, 14);
      return { deadline: due, basis: it.expected_by ? 'refund promised by this date' : 'no date promised; chasing after 14 days' };
    }
    case 'rebate':
      throw new CbError('MISSING_FIELD', 'A rebate needs its submit-by date as deadline.');
  }
}

const FIELDS = ['kind', 'merchant', 'item', 'amount', 'potential', 'currency', 'order_id', 'purchase_date', 'start_date', 'renews_on',
  'trial_days', 'return_days', 'price_adjust_days', 'warranty_months', 'expected_by', 'deadline', 'deadline_basis', 'contact', 'source', 'notes', 'current_price'];

export function addItem(ledger, raw, now = today()) {
  if (!raw || typeof raw !== 'object') throw new CbError('BAD_INPUT', 'Each item must be a JSON object.');
  const it = {};
  for (const f of FIELDS) if (raw[f] !== undefined && raw[f] !== null && raw[f] !== '') it[f] = raw[f];
  if (!it.merchant) throw new CbError('MISSING_FIELD', 'merchant is required.');
  it.kind = normKind(it.kind ?? 'return');
  for (const f of ['amount', 'potential', 'current_price']) if (it[f] !== undefined) it[f] = parseMoney(it[f]);
  for (const f of ['purchase_date', 'start_date', 'renews_on', 'expected_by']) if (it[f] !== undefined) it[f] = parseDate(it[f], f);
  if (it.kind === 'price_adjust' && it.potential === undefined && it.amount != null && it.current_price != null)
    it.potential = Math.max(0, Math.round((it.amount - it.current_price) * 100) / 100);
  it.currency = (it.currency ?? ledger.currency ?? 'USD').toUpperCase();

  const { deadline, basis } = computeDeadline(it, now);
  it.deadline = deadline;
  it.deadline_basis = basis;
  it.action = KINDS[it.kind].action;
  it.id = makeId(it);

  const existing = ledger.items.find((x) => x.id === it.id);
  if (existing) {
    Object.assign(existing, it, { status: existing.status, added_at: existing.added_at });
    return { item: existing, created: false };
  }
  const item = { ...it, status: 'open', added_at: now };
  ledger.items.push(item);
  ledger.events.push({ at: now, id: item.id, type: 'added' });
  return { item, created: true };
}

// Open items whose deadline has passed become "missed" and their money counts as lost.
// A late refund isn't lost, it's overdue: it stays open so the agent keeps chasing it.
export function refresh(ledger, now = today()) {
  const changed = [];
  for (const it of ledger.items) {
    if (it.status === 'open' && it.kind !== 'refund_pending' && it.deadline < now) {
      it.status = 'missed';
      it.closed_at = now;
      ledger.events.push({ at: now, id: it.id, type: 'missed', amount: atStake(it) });
      changed.push(it);
    }
  }
  return changed;
}

// A return and a price adjustment on the same purchase are alternatives (you either send it
// back or get the difference), so only the bigger one counts towards "recoverable".
const purchaseKey = (it) => (it.kind === 'return' || it.kind === 'price_adjust' ? `${norm(it.merchant)}|${norm(it.order_id) || norm(it.item)}` : `id|${it.id}`);

export function totals(ledger) {
  const t = { recoverable: 0, recovered: 0, lost: 0, open: 0, done: 0, missed: 0, skipped: 0 };
  const open = new Map();
  const missed = new Map();
  const keepMax = (m, it) => m.set(purchaseKey(it), Math.max(m.get(purchaseKey(it)) ?? 0, atStake(it)));
  for (const it of ledger.items) {
    t[it.status] = (t[it.status] ?? 0) + 1;
    if (it.status === 'open') keepMax(open, it);
    if (it.status === 'missed') keepMax(missed, it);
    if (it.status === 'done') t.recovered += it.recovered ?? 0;
  }
  for (const v of open.values()) t.recoverable += v;
  for (const v of missed.values()) t.lost += v;
  for (const k of ['recoverable', 'recovered', 'lost']) t[k] = Math.round(t[k] * 100) / 100;
  return t;
}

export function bucket(it, now = today()) {
  const d = daysBetween(now, it.deadline);
  if (d < 0) return 'overdue';
  if (d === 0) return 'today';
  if (d <= 2) return 'soon';
  if (d <= 7) return 'week';
  return 'later';
}

const getItem = (ledger, id) => {
  const it = ledger.items.find((x) => x.id === id || x.id === `cb-${id}`);
  if (!it) throw new CbError('NOT_FOUND', `No item ${id}. Run "list" to see ids.`);
  return it;
};

function when(it, now) {
  const d = daysBetween(now, it.deadline);
  if (d < 0) return `${-d} day${d === -1 ? '' : 's'} overdue`;
  if (d === 0) return 'last day is TODAY';
  if (d === 1) return 'last day is tomorrow';
  return `${d} days left (by ${pretty(it.deadline)})`;
}
function worth(it) {
  const cur = it.currency;
  if (it.kind === 'trial') return it.amount != null ? `${money(it.amount, cur)} renewal` : 'renewal charge';
  if (it.kind === 'price_adjust') return it.potential ? `${money(it.potential, cur)} back` : 'price drop';
  if (it.kind === 'warranty') return it.amount != null ? `covers ${money(it.amount, cur)}` : 'coverage';
  return it.amount != null ? money(it.amount, cur) : '';
}
// The item name without a repeated merchant prefix ("Glimmerstream Premium" from Glimmerstream).
const itemName = (it) => {
  if (!it.item) return '';
  const m = String(it.merchant ?? '');
  return it.item.toLowerCase().startsWith(m.toLowerCase() + ' ') ? it.item.slice(m.length + 1) : it.item;
};
export const line = (it, now = today()) =>
  `${it.id}  ${KINDS[it.kind].verb} · ${it.merchant}${itemName(it) ? ` — ${itemName(it)}` : ''}${worth(it) ? ` (${worth(it)})` : ''} · ${when(it, now)}`;

// ───────────────────────────── commands ─────────────────────────────

function cmdAdd(args) {
  let src = args.data ?? (args.file ? fs.readFileSync(args.file, 'utf8') : undefined);
  if (src === '-' || (src === undefined && !process.stdin.isTTY)) src = fs.readFileSync(0, 'utf8');
  if (!src) throw new CbError('BAD_INPUT', 'Pass the item as --data \'{"kind":"return",...}\', --file item.json, or on stdin.');
  let parsed;
  try {
    parsed = JSON.parse(src);
  } catch (e) {
    throw new CbError('BAD_INPUT', `Item is not valid JSON: ${e.message}`);
  }
  const ledger = loadLedger();
  const now = today();
  const out = [];
  const errors = [];
  for (const raw of Array.isArray(parsed) ? parsed : [parsed]) {
    try {
      out.push(addItem(ledger, raw, now));
    } catch (e) {
      if (!(e instanceof CbError)) throw e;
      errors.push({ merchant: raw?.merchant, item: raw?.item, code: e.code, message: e.message });
    }
  }
  refresh(ledger, now);
  saveLedger(ledger);
  if (args.json) return print({ added: out.map((o) => ({ ...o.item, created: o.created })), errors });
  for (const o of out) print(`${o.created ? 'Added' : 'Updated'} ${line(o.item, now)}\n  why: ${o.item.deadline_basis}`);
  for (const e of errors) print(`NEEDS INPUT [${e.code}] ${e.merchant ?? ''}${e.item ? ` — ${e.item}` : ''}: ${e.message}`);
  // Exit 3 whenever a policy is missing, even if other items in the batch were saved.
  if (errors.some((e) => e.code === 'POLICY_UNKNOWN')) process.exitCode = 3;
  else if (errors.length) process.exitCode = out.length ? 0 : 2;
}

function cmdList(args) {
  const ledger = loadLedger();
  const now = today();
  refresh(ledger, now);
  saveLedger(ledger);
  const status = args.status ?? 'open';
  const items = ledger.items.filter((i) => status === 'all' || i.status === status).sort((a, b) => a.deadline.localeCompare(b.deadline));
  if (args.json) return print(items);
  if (!items.length) return print(status === 'open' ? 'Nothing open. Every deadline is handled.' : `No ${status} items.`);
  for (const it of items) print(`${status === 'all' ? `[${it.status}] ` : ''}${line(it, now)}`);
}

function cmdDue(args) {
  const ledger = loadLedger();
  const now = today();
  refresh(ledger, now);
  saveLedger(ledger);
  const within = Number(args.within ?? 7);
  const items = ledger.items
    .filter((i) => i.status === 'open' && daysBetween(now, i.deadline) <= within)
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
  if (args.json) return print(items);
  if (!items.length) return print(`Nothing due in the next ${within} days.`);
  for (const it of items) print(line(it, now));
}

export function digest(ledger, now = today(), { within = 14 } = {}) {
  const newlyMissed = refresh(ledger, now);
  const t = totals(ledger);
  const cur = ledger.currency ?? 'USD';
  const open = ledger.items.filter((i) => i.status === 'open').sort((a, b) => a.deadline.localeCompare(b.deadline));
  const groups = { overdue: [], today: [], soon: [], week: [], later: [] };
  for (const it of open) groups[bucket(it, now)].push(it);
  const out = [`🦞 Clawback · ${pretty(now)}`, `${money(t.recoverable, cur)} still recoverable · ${money(t.recovered, cur)} clawed back · ${money(t.lost, cur)} lost`];
  const section = (title, items, limit = Infinity) => {
    if (!items.length) return;
    out.push('', title);
    for (const it of items.slice(0, limit)) out.push(`• ${line(it, now)}`);
    if (items.length > limit) out.push(`• …and ${items.length - limit} more`);
  };
  if (newlyMissed.length) section('💸 MISSED since last check', newlyMissed);
  section('⏰ OVERDUE — chase now', groups.overdue);
  section('🔴 TODAY', groups.today);
  section('🟠 NEXT 2 DAYS', groups.soon);
  section('🟡 THIS WEEK', groups.week);
  section(`🟢 LATER`, groups.later.filter((i) => daysBetween(now, i.deadline) <= within), 3);
  if (!open.length) out.push('', 'Nothing open. Every deadline is handled. ✨');
  return out.join('\n');
}

function cmdDigest(args) {
  const ledger = loadLedger();
  const before = ledger.items.filter((i) => i.status === 'open').length;
  const text = digest(ledger, today(), { within: Number(args.within ?? 30) });
  saveLedger(ledger);
  // --silent (used by scheduled jobs): nothing open and nothing newly missed → OpenClaw's silence token.
  const quiet = !before && !ledger.items.some((i) => i.status === 'open');
  print(args.silent && quiet ? SILENT : text);
}

function cmdClose(args, status) {
  const ledger = loadLedger();
  const now = today();
  const it = getItem(ledger, args._[0]);
  if (it.status !== 'open' && it.status !== 'missed') throw new CbError('ALREADY_CLOSED', `${it.id} is already ${it.status}.`);
  it.status = status;
  it.closed_at = now;
  if (status === 'done') it.recovered = parseMoney(args.recovered) ?? atStake(it);
  if (args.reason) it.close_reason = String(args.reason);
  ledger.events.push({ at: now, id: it.id, type: status, amount: it.recovered });
  // Sent it back? Then its price-adjustment window no longer matters.
  if (status === 'done' && it.kind === 'return')
    for (const pa of ledger.items.filter((x) => x.kind === 'price_adjust' && x.status === 'open' && purchaseKey(x) === purchaseKey(it))) {
      pa.status = 'skipped';
      pa.closed_at = now;
      pa.close_reason = `returned instead (${it.id})`;
      ledger.events.push({ at: now, id: pa.id, type: 'skipped' });
      cancelReminders(pa);
    }
  const cancelled = cancelReminders(it);
  saveLedger(ledger);
  const t = totals(ledger);
  const tail = cancelled ? ` (${cancelled} reminder${cancelled === 1 ? '' : 's'} cancelled)` : '';
  if (status === 'done') print(`✅ ${it.id} done — ${money(it.recovered, it.currency)} clawed back. Total recovered: ${money(t.recovered, ledger.currency)}.${tail}`);
  else print(`👍 ${it.id} skipped (keeping it). ${money(t.recoverable, ledger.currency)} still recoverable.${tail}`);
}

// OpenClaw drops a scheduled job's output when it is exactly this token.
const SILENT = 'NO_REPLY';

// What a scheduled reminder says when it fires. NOTHING_TO_DO means stay quiet.
export function remindText(it, now = today()) {
  if (!it || it.status !== 'open') return 'NOTHING_TO_DO';
  const d = daysBetween(now, it.deadline);
  const what = `${it.merchant}${itemName(it) ? ` ${itemName(it)}` : ''}`;
  const w = worth(it) ? ` (${worth(it)})` : '';
  if (d < 0 && it.kind === 'refund_pending') return `⏰ ${what}${w}: the refund was due ${pretty(it.deadline)} and hasn't been marked received. Want me to draft a follow-up? [${it.id}]`;
  if (d < 0) return 'NOTHING_TO_DO';
  if (d === 0) return `🔴 Last day to ${it.action ?? KINDS[it.kind].action}: ${what}${w}. Want me to draft it now? [${it.id}]`;
  if (d <= 2) return `🟠 ${d} day${d === 1 ? '' : 's'} left to ${it.action ?? KINDS[it.kind].action}: ${what}${w}. [${it.id}]`;
  return `🟡 Heads-up: ${d} days left to ${it.action ?? KINDS[it.kind].action}: ${what}${w}, by ${pretty(it.deadline)}. [${it.id}]`;
}

function cmdRemind(args) {
  const ledger = loadLedger();
  const now = today();
  refresh(ledger, now);
  saveLedger(ledger);
  const it = ledger.items.find((x) => x.id === args._[0] || x.id === `cb-${args._[0]}`);
  const text = remindText(it, now);
  print(args.silent && text === 'NOTHING_TO_DO' ? SILENT : text);
}

function runOpenclaw(argv, dry) {
  if (dry) return `$ ${openclawBin()} ${argv.map((a) => (/[\s"'*$]/.test(a) ? JSON.stringify(a) : a)).join(' ')}`;
  try {
    return execFileSync(openclawBin(), argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (e) {
    throw new CbError('OPENCLAW_FAILED', `openclaw ${argv.slice(0, 2).join(' ')} failed: ${(e.stderr || e.message || '').toString().trim()}`, 1);
  }
}

const jobId = (out) => {
  try {
    const j = JSON.parse(out); // plain job, or { created, job } when a declaration key is used
    return j.job?.id ?? j.id;
  } catch {
    return out.match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0];
  }
};

// A handled item's pending reminders would only fire to stay silent, so cancel them.
function cancelReminders(it) {
  let n = 0;
  for (const r of it.reminders ?? []) {
    if (!r.job || r.cancelled || new Date(r.at) <= new Date()) continue;
    try {
      runOpenclaw(['automations', 'remove', r.job]);
      r.cancelled = true;
      n++;
    } catch {
      // Best effort: if the job is gone or the gateway is down, the reminder still stays quiet.
    }
  }
  return n;
}

// Local wall-clock time on a calendar day, as an ISO instant.
const localISO = (date, hhmm) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi).toISOString();
};

export function reminderPlan(it, now = today(), time = '09:00', nowInstant = new Date()) {
  const plan = [];
  for (const before of [7, 2, 0]) {
    const day = addDays(it.deadline, -before);
    if (day < now) continue;
    const at = localISO(day, time);
    if (new Date(at) <= nowInstant) continue;
    plan.push({ before, day, at, name: `clawback ${it.id} T-${before}` });
  }
  return plan;
}

// The node a scheduled job should run, weeks from now. process.execPath can be a versioned path
// (Homebrew's Cellar/node/23.7.0/…) that an upgrade deletes, so prefer the PATH entry that points
// at the same binary (e.g. /opt/homebrew/bin/node).
function nodeBin() {
  const real = (p) => { try { return fs.realpathSync(p); } catch { return undefined; } };
  const self = real(process.execPath);
  for (const dir of (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const p = path.join(dir, process.platform === 'win32' ? 'node.exe' : 'node');
    if (path.isAbsolute(p) && real(p) === self) return p;
  }
  return process.execPath;
}

// How a scheduled job runs and where its text goes.
// Default: an OpenClaw command job. The Gateway runs this script itself (no model turn, no
// tokens) and announces its stdout to the chat the user last talked on, unless --channel/--to
// pin one. A handled item prints NO_REPLY, which OpenClaw suppresses. The reminder lands in
// that chat's transcript, so a reply like "draft it" reaches the agent with context.
// --agent-turn: run an isolated agent turn with `prompt` instead (for Gateways that disable
// host command jobs). --main: drop `prompt` into the main session as a system event.
function deliveryArgs(args, cliArgs, prompt) {
  const agent = args.agent ?? agentId();
  const route = ['--announce', '--channel', String(args.channel ?? 'last'), ...(args.to ? ['--to', String(args.to)] : [])];
  let run;
  if (args.main) run = ['--session', 'main', '--system-event', prompt];
  else if (args['agent-turn']) run = ['--message', prompt, '--session', 'isolated', ...route];
  else {
    const env = [`CLAWBACK_HOME=${path.resolve(home())}`, ...(process.env.CLAWBACK_TODAY ? [`CLAWBACK_TODAY=${process.env.CLAWBACK_TODAY}`] : [])];
    run = ['--command-argv', JSON.stringify([nodeBin(), path.join(SKILL_DIR, 'scripts', 'clawback.mjs'), ...cliArgs, '--silent']), ...env.flatMap((e) => ['--command-env', e]), ...route];
  }
  return [...run, ...(agent ? ['--agent', String(agent)] : [])];
}

function cmdSchedule(args) {
  const ledger = loadLedger();
  const now = today();
  const ids = args.all ? ledger.items.filter((i) => i.status === 'open').map((i) => i.id) : [args._[0]];
  if (!ids[0]) throw new CbError('BAD_INPUT', 'Give an item id, or --all.');
  const time = String(args.time ?? '09:00');
  let count = 0;
  for (const id of ids) {
    const it = getItem(ledger, id);
    it.reminders ??= [];
    for (const r of reminderPlan(it, now, time)) {
      if (it.reminders.some((x) => x.name === r.name && x.at === r.at)) continue;
      const prompt = `Clawback reminder for ${it.id}. Run: node "${SKILL_DIR}/scripts/clawback.mjs" remind ${it.id} — if it prints NOTHING_TO_DO, reply exactly NO_REPLY. Otherwise reply with that text and offer to draft the message.`;
      const out = runOpenclaw(
        ['automations', 'create', '--at', r.at, '--name', r.name, '--declaration-key', `${r.name}@${r.at}`, ...deliveryArgs(args, ['remind', it.id], prompt), '--delete-after-run'],
        args['dry-run'],
      );
      const job = args['dry-run'] ? undefined : jobId(out);
      print(args['dry-run'] ? out : `⏰ ${r.name} → ${pretty(r.day)} ${time}${job ? ` (job ${job.slice(0, 8)})` : ''}`);
      if (!args['dry-run']) it.reminders.push({ name: r.name, at: r.at, job });
      count++;
    }
  }
  if (!args['dry-run']) saveLedger(ledger);
  if (!count) print('No new reminders to schedule (already scheduled, or the dates have passed).');
}

function cmdSetup(args) {
  const time = String(args.time ?? '09:00');
  const [h, m] = time.split(':').map(Number);
  const tz = String(args.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const prompt = `Clawback daily digest. Run: node "${SKILL_DIR}/scripts/clawback.mjs" digest — then reply with its output exactly as printed. If it says nothing is open, reply exactly NO_REPLY.`;
  const out = runOpenclaw(
    ['automations', 'create', '--cron', `${m} ${h} * * *`, '--tz', tz, '--name', 'clawback daily digest', '--declaration-key', 'clawback-daily-digest', ...deliveryArgs(args, ['digest'], prompt)],
    args['dry-run'],
  );
  const job = args['dry-run'] ? undefined : jobId(out);
  print(args['dry-run'] ? out : `🦞 Daily digest scheduled at ${time} (${tz})${job ? ` (job ${job.slice(0, 8)})` : ''}.`);
}

export function draftText(it) {
  const order = it.order_id ? ` (order ${it.order_id})` : '';
  const thing = it.item ?? 'my purchase';
  const paid = it.amount != null ? money(it.amount, it.currency) : '';
  const bought = it.purchase_date ? ` on ${pretty(it.purchase_date)}` : '';
  const to = it.contact ? `To: ${it.contact}\n` : '';
  switch (it.kind) {
    case 'return':
      return `${to}Subject: Return request${order}\n\nHi ${it.merchant} team,\n\nI'd like to return ${thing}${order}, bought${bought}${paid ? ` for ${paid}` : ''}. It's within your return window (${it.deadline_basis}; last day ${pretty(it.deadline)}).\n\nCould you send a return label or tell me how to drop it off? Please refund the original payment method.\n\nThanks!`;
    case 'trial':
      return `${to}Subject: Please cancel my subscription before renewal\n\nHi ${it.merchant} support,\n\nPlease cancel my ${thing} subscription so it doesn't renew${it.renews_on ? ` on ${pretty(it.renews_on)}` : ''}${paid ? ` at ${paid}` : ''}. Please confirm by email that the cancellation went through and that I won't be charged.\n\nThanks!`;
    case 'price_adjust':
      return `${to}Subject: Price adjustment request${order}\n\nHi ${it.merchant} team,\n\nI bought ${thing}${order}${bought}${paid ? ` for ${paid}` : ''}. It's now listed${it.current_price != null ? ` at ${money(it.current_price, it.currency)}` : ' for less'}. I'm still inside your price-adjustment window (until ${pretty(it.deadline)}), so could you refund the difference${it.potential ? ` of ${money(it.potential, it.currency)}` : ''}?\n\nThanks!`;
    case 'rebate':
      return `Rebate checklist — ${it.merchant} ${thing}\n• Submit by ${pretty(it.deadline)} (postmark/online)\n• Have ready: receipt, UPC/barcode cut from the box, order${order || ' number'}\n• Expected back: ${paid || 'see rebate form'}\n• Keep a photo of everything you send`;
    case 'refund_pending':
      return `${to}Subject: Where is my refund?${order}\n\nHi ${it.merchant} team,\n\nI returned ${thing}${order}${paid ? ` (${paid})` : ''} and the refund was due by ${pretty(it.deadline)}, but I haven't received it yet. Could you check on it and confirm when it will reach my original payment method?\n\nThanks!`;
    case 'warranty':
      return `${to}Subject: Warranty claim${order}\n\nHi ${it.merchant} team,\n\n${thing}${order}, bought${bought}, has stopped working properly: [describe the fault]. It's still under warranty (until ${pretty(it.deadline)}). How can I get it repaired or replaced?\n\nThanks!`;
  }
}

function cmdDraft(args) {
  const it = getItem(loadLedger(), args._[0]);
  print(draftText(it));
}

// ── inbox sweep: cheap, deterministic pre-filter so the model reads 6 emails, not 600 ──

function parseEmail(raw) {
  const sep = raw.search(/\r?\n\r?\n/);
  const head = sep > 0 ? raw.slice(0, sep) : '';
  let body = sep > 0 ? raw.slice(sep).trim() : raw;
  const headers = {};
  if (/^[A-Za-z-]+:/.test(head)) {
    for (const l of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
      const m = l.match(/^([A-Za-z-]+):\s*(.*)$/);
      if (m) headers[m[1].toLowerCase()] = m[2];
    }
  } else body = raw;
  body = body
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
  return { headers, body };
}

const SIGNALS = [
  ['trial', /free trial|trial (ends|period|expires)|will (automatically )?renew|renews on|auto-?renew/i],
  ['price_adjust', /price (protection|adjustment|match|guarantee)/i],
  ['rebate', /rebate/i],
  ['refund_pending', /refund (is|has been)? ?(being processed|initiated|issued|on its way)|we('ve| have) received your return|return (received|processed)/i],
  ['warranty', /warranty|guarantee period/i],
  ['return', /order (confirmation|#|number|no)|thanks for your (order|purchase)|receipt|your order|order total|return (policy|window|by)/i],
];

export function scanFile(file) {
  const { headers, body } = parseEmail(fs.readFileSync(file, 'utf8'));
  const text = `${headers.subject ?? ''}\n${body}`;
  const kinds = SIGNALS.filter(([, re]) => re.test(text)).map(([k]) => k);
  if (!kinds.length) return null;
  const amounts = [...new Set(text.match(/(?:[$€£₹]|USD\s?)\s?\d[\d,]*(?:\.\d{2})?/g) ?? [])].slice(0, 6);
  const orders = [...new Set([...text.matchAll(/order\s*(?:#|no\.?|number)\s*:?\s*([A-Z0-9][A-Z0-9-]{4,})/gi)].map((m) => m[1]))];
  const dates = [...new Set(text.match(/\b(?:\d{4}-\d{2}-\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(?:, \d{4})?)\b/g) ?? [])].slice(0, 6);
  return {
    file: path.basename(file),
    from: headers.from,
    subject: headers.subject,
    date: headers.date,
    looks_like: kinds,
    amounts,
    order_ids: orders,
    dates_mentioned: dates,
    excerpt: body.slice(0, 900),
  };
}

function cmdScan(args) {
  const dir = args._[0];
  if (!dir) throw new CbError('BAD_INPUT', 'Give a folder of .eml/.txt/.html files to sweep.');
  const files = fs
    .readdirSync(dir)
    .filter((f) => /\.(eml|txt|html?|md)$/i.test(f))
    .sort()
    .map((f) => path.join(dir, f));
  const ledger = loadLedger();
  print(sweep(files, ledger));
}

const domainRoot = (from) => {
  const m = String(from ?? '').match(/@([a-z0-9.-]+)/i);
  return m ? norm(m[1].split('.').slice(-2, -1)[0] ?? m[1]) : '';
};

// Two passes. First, emails that are obviously obligations. Second, a marketing email is
// normally noise, but a sale from a merchant you just bought from may mean a price drop
// you can claim back, so those come through too, tagged possible_price_drop.
export function sweep(files, ledger) {
  const tracked = new Set(ledger.items.map((i) => i.source).filter(Boolean));
  const hits = [];
  const rest = [];
  for (const f of files) {
    const r = scanFile(f);
    if (r) hits.push({ ...r, already_tracked: tracked.has(r.file) });
    else rest.push(f);
  }
  const bought = new Set([
    ...hits.filter((h) => h.looks_like.includes('return')).map((h) => domainRoot(h.from)),
    ...ledger.items.filter((i) => i.status === 'open' && i.kind === 'return').map((i) => norm(i.merchant)),
  ].filter(Boolean));
  let noise = 0;
  for (const f of rest) {
    const { headers, body } = parseEmail(fs.readFileSync(f, 'utf8'));
    const root = domainRoot(headers.from);
    const amounts = body.match(/[$€£₹]\s?\d[\d,]*(?:\.\d{2})?/g) ?? [];
    const match = root && [...bought].some((b) => b.includes(root) || root.includes(b));
    if (match && amounts.length) {
      hits.push({
        file: path.basename(f), from: headers.from, subject: headers.subject, date: headers.date,
        looks_like: ['possible_price_drop'], amounts: [...new Set(amounts)].slice(0, 6), order_ids: [], dates_mentioned: [],
        excerpt: body.slice(0, 900), already_tracked: tracked.has(path.basename(f)),
        hint: 'Marketing email from a merchant you bought from. If it shows a lower price for something you bought inside its price-adjustment window, add a price_adjust item with current_price.',
      });
    } else noise++;
  }
  return { scanned: files.length, candidates: hits.length, ignored_as_noise: noise, results: hits };
}

function cmdStats(args) {
  const ledger = loadLedger();
  refresh(ledger, today());
  saveLedger(ledger);
  const t = totals(ledger);
  if (args.json) return print(t);
  const cur = ledger.currency ?? 'USD';
  print(
    `🦞 Clawback scoreboard\n  Clawed back:  ${money(t.recovered, cur)} (${t.done ?? 0} done)\n  Recoverable:  ${money(t.recoverable, cur)} (${t.open ?? 0} open)\n  Lost:         ${money(t.lost, cur)} (${t.missed ?? 0} missed)\n  Kept on purpose: ${t.skipped ?? 0}`,
  );
}

function cmdPolicy(args) {
  const name = args._.join(' ');
  if (!name) {
    for (const p of loadPolicies()) print(`${p.name} [${p.origin}]: ${p.return_days ?? '?'}-day returns${p.holiday_window ? ', holiday window' : ''}${p.price_adjust_days ? `, ${p.price_adjust_days}-day price adjust` : ''}`);
    return;
  }
  const p = findPolicy(name);
  print(p ?? `UNKNOWN: no policy for "${name}". Ask the user or look it up, then policy-set.`);
}

function cmdPolicySet(args) {
  const name = args._.join(' ');
  if (!name) throw new CbError('BAD_INPUT', 'Give the merchant name.');
  const file = userPoliciesPath();
  const data = readJSON(file, { merchants: [] });
  data.merchants ??= [];
  let p = data.merchants.find((x) => norm(x.name) === norm(name));
  if (!p) data.merchants.push((p = { name }));
  if (args.days != null) p.return_days = Number(args.days);
  if (args['price-adjust-days'] != null) p.price_adjust_days = Number(args['price-adjust-days']);
  if (args['warranty-months'] != null) p.warranty_months = Number(args['warranty-months']);
  if (args['holiday-until']) p.holiday_window = { purchased_from: String(args['holiday-from'] ?? '11-01'), purchased_to: String(args['holiday-to'] ?? '12-31'), return_by: String(args['holiday-until']) };
  if (args.source) p.source = String(args.source);
  if (args.notes) p.notes = String(args.notes);
  if (args.alias) p.aliases = [...new Set([...(p.aliases ?? []), String(args.alias)])];
  p.learned_at = today();
  writeJSON(file, data);
  print(`📚 Learned ${p.name}'s policy: ${JSON.stringify(p)}`);
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function dashboardHTML(ledger, now = today()) {
  refresh(ledger, now);
  const t = totals(ledger);
  const cur = ledger.currency ?? 'USD';
  const open = ledger.items.filter((i) => i.status === 'open').sort((a, b) => a.deadline.localeCompare(b.deadline));
  const closed = ledger.items.filter((i) => i.status !== 'open').sort((a, b) => (b.closed_at ?? '').localeCompare(a.closed_at ?? ''));
  const tone = { overdue: '#b42318', today: '#b42318', soon: '#c4320a', week: '#a15c07', later: '#3b6b3b' };
  const row = (it) => {
    const b = bucket(it, now);
    const d = daysBetween(now, it.deadline);
    return `<tr><td><span class="pill" style="background:${tone[b]}">${d < 0 ? `${-d}d late` : d === 0 ? 'today' : `${d}d`}</span></td><td><b>${esc(it.merchant)}</b><div class="sub">${esc(it.item ?? '')}</div></td><td>${esc(KINDS[it.kind].action)}</td><td class="num">${esc(worth(it))}</td><td><div>${esc(pretty(it.deadline))}</div><div class="sub">${esc(it.deadline_basis)}</div></td></tr>`;
  };
  const crow = (it) =>
    `<tr><td><span class="tag ${it.status}">${it.status}</span></td><td><b>${esc(it.merchant)}</b><div class="sub">${esc(it.item ?? '')}</div></td><td class="num">${it.status === 'done' ? money(it.recovered, it.currency) : it.status === 'missed' ? '−' + money(atStake(it), it.currency) : '—'}</td><td class="sub">${esc(it.closed_at ?? '')}</td></tr>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Clawback</title><style>
:root{color-scheme:light;--ink:#1d1a16;--muted:#6b645b;--line:#e7e1d8;--bg:#fbf8f3}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg)}
main{max-width:920px;margin:0 auto;padding:32px 20px 48px}h1{font-size:26px;margin:0}h2{font-size:15px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);margin:32px 0 10px}
.top{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap}.date{color:var(--muted)}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:20px}.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px}
.card .k{color:var(--muted);font-size:13px}.card .v{font-size:28px;font-weight:700;font-variant-numeric:tabular-nums;margin-top:4px}
.v.good{color:#2f6f3e}.v.warn{color:#a15c07}.v.bad{color:#b42318}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid var(--line);border-radius:12px;overflow:hidden}
td{padding:10px 12px;border-top:1px solid var(--line);vertical-align:top}tr:first-child td{border-top:0}.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.sub{color:var(--muted);font-size:13px}.pill{display:inline-block;color:#fff;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:600;white-space:nowrap}
.tag{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.04em}.tag.done{color:#2f6f3e}.tag.missed{color:#b42318}.tag.skipped{color:var(--muted)}
@media (max-width:640px){.cards{grid-template-columns:1fr}td:nth-child(3){display:none}}
</style></head><body><main>
<div class="top"><h1>🦞 Clawback</h1><div class="date">${esc(pretty(now))}</div></div>
<div class="cards"><div class="card"><div class="k">Clawed back</div><div class="v good">${money(t.recovered, cur)}</div></div><div class="card"><div class="k">Still recoverable</div><div class="v warn">${money(t.recoverable, cur)}</div></div><div class="card"><div class="k">Lost to missed deadlines</div><div class="v bad">${money(t.lost, cur)}</div></div></div>
<h2>Open deadlines (${open.length})</h2>${open.length ? `<table>${open.map(row).join('')}</table>` : '<p>Nothing open. Every deadline is handled.</p>'}
${closed.length ? `<h2>History</h2><table>${closed.map(crow).join('')}</table>` : ''}
</main></body></html>`;
}

function cmdDashboard(args) {
  const ledger = loadLedger();
  const html = dashboardHTML(ledger, today());
  saveLedger(ledger);
  const out = path.resolve(String(args.out ?? path.join(home(), 'dashboard.html')));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  print(out);
}

// ───────────────────────────── cli ─────────────────────────────

const BOOL = new Set(['json', 'dry-run', 'all', 'main']);
export function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      if (v !== undefined) args[k] = v;
      else if (BOOL.has(k) || i + 1 >= argv.length || argv[i + 1].startsWith('--')) args[k] = true;
      else args[k] = argv[++i];
    } else args._.push(a);
  }
  return args;
}

process.stdout.on('error', (e) => {
  if (e.code === 'EPIPE') process.exit(0);
  throw e;
});

function print(x) {
  process.stdout.write((typeof x === 'string' ? x : JSON.stringify(x, null, 2)) + '\n');
}

const HELP = `clawback — never miss a return window, trial cancellation or refund again

  add --data '<json>' | --file f.json | stdin   add or update obligation(s); computes the deadline
  scan <folder>                                 pre-filter an inbox export for money-back emails
  digest [--within 30] [--silent]               today's chat digest (--silent: NO_REPLY if nothing open)
  list [--status open|done|missed|skipped|all]  list items      due [--within 7]   due soon
  remind <id> [--silent]                        text for a reminder (NOTHING_TO_DO, or NO_REPLY with --silent, if handled)
  draft <id>                                    ready-to-send return / cancel / claim message
  done <id> [--recovered 12.34]                 mark recovered   skip <id> [--reason ...]  keep it
  schedule <id>|--all [--time 09:00] [--channel telegram --to <chat>] [--agent-turn|--main] [--dry-run]
  setup [--time 09:00] [--tz Area/City] [--channel ... --to ...] [--agent-turn|--main] [--dry-run]   daily digest job
                      (jobs run this script with no model turn and post to the chat you last used,
                       unless --channel/--to pin one; --agent-turn makes them agent turns instead)
  policy [merchant]   policy-set <merchant> --days N [--holiday-until 01-31] [--price-adjust-days N] [--source url]
  stats               dashboard [--out file.html]

Item fields: kind (return|trial|price_adjust|rebate|refund_pending|warranty), merchant, item, amount,
currency, order_id, purchase_date, start_date, renews_on, trial_days, return_days, price_adjust_days,
current_price, warranty_months, expected_by, deadline, contact, source, notes.
Exit 3 = a merchant policy is unknown: ask the user or look it up, then policy-set and add again.
Data: $CLAWBACK_HOME (default ~/.clawback). Pin "today" with CLAWBACK_TODAY=YYYY-MM-DD.`;

const COMMANDS = {
  add: cmdAdd, list: cmdList, due: cmdDue, digest: cmdDigest, remind: cmdRemind, draft: cmdDraft,
  done: (a) => cmdClose(a, 'done'), skip: (a) => cmdClose(a, 'skipped'),
  schedule: cmdSchedule, setup: cmdSetup, scan: cmdScan, stats: cmdStats,
  policy: cmdPolicy, 'policy-set': cmdPolicySet, dashboard: cmdDashboard,
};

export function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') return print(HELP);
  const fn = COMMANDS[cmd];
  if (!fn) {
    print(`Unknown command "${cmd}".\n\n${HELP}`);
    process.exitCode = 2;
    return;
  }
  try {
    fn(parseArgs(rest));
  } catch (e) {
    if (!(e instanceof CbError)) throw e;
    process.stderr.write(`ERROR [${e.code}] ${e.message}\n`);
    process.exitCode = e.exitCode;
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
