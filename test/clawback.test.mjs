// node --test test/
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'skills/clawback/scripts/clawback.mjs');
const INBOX = path.join(ROOT, 'demo/inbox');

process.env.CLAWBACK_TODAY = '2026-12-27';
const cb = await import(CLI);

beforeEach(() => {
  process.env.CLAWBACK_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'clawback-test-'));
});

const fresh = () => ({ version: 1, currency: 'USD', items: [], events: [] });
const run = (args, input) =>
  spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8', env: { ...process.env } });

test('date helpers', () => {
  assert.equal(cb.addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(cb.daysBetween('2026-12-27', '2027-01-31'), 35);
  assert.equal(cb.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(cb.addMonths('2026-12-12', 24), '2028-12-12');
});

test('holiday window extends a return past the normal 30 days', () => {
  const { item } = cb.addItem(fresh(), { kind: 'return', merchant: 'Hollowpine Audio', amount: 189, purchase_date: '2026-12-12' });
  assert.equal(item.deadline, '2027-01-31');
  assert.match(item.deadline_basis, /holiday/);
});

test('bought late in the holiday range, the holiday date still wins over 30 days', () => {
  // Parcelwick: bought Nov 15 – Dec 31, returnable until Jan 15. Dec 22 + 30 days would be Jan 21.
  const { item } = cb.addItem(fresh(), { kind: 'return', merchant: 'Parcelwick', purchase_date: '2026-12-22', amount: 119 }, '2026-12-27');
  assert.equal(item.deadline, '2027-01-15');
});

test('outside the holiday window the normal window applies', () => {
  const { item } = cb.addItem(fresh(), { kind: 'return', merchant: 'Hollowpine Audio', amount: 189, purchase_date: '2026-10-10' });
  assert.equal(item.deadline, '2026-11-09');
});

test('holiday window bought in early January belongs to the previous season', () => {
  assert.equal(cb.holidayDeadline({ holiday_window: { purchased_from: '11-01', purchased_to: '12-31', return_by: '01-31' } }, '2027-01-05'), undefined);
  assert.equal(cb.holidayDeadline({ holiday_window: { purchased_from: '12-15', purchased_to: '01-10', return_by: '02-15' } }, '2027-01-05'), '2027-02-15');
});

test('aliases and email domains find the policy', () => {
  assert.equal(cb.findPolicy('hollowpine-audio.example')?.name, 'Hollowpine Audio');
  assert.equal(cb.findPolicy('MOSSBANK')?.name, 'Mossbank Home');
});

test('trial: cancel the day before renewal', () => {
  const a = cb.addItem(fresh(), { kind: 'trial', merchant: 'Glimmerstream', amount: 15.99, renews_on: '2026-12-28' }).item;
  assert.equal(a.deadline, '2026-12-27');
  const b = cb.addItem(fresh(), { kind: 'free-trial', merchant: 'Pacewell', start_date: '2026-12-25', trial_days: 14 }).item;
  assert.equal(b.deadline, '2027-01-07');
});

test('price adjustment computes the money back', () => {
  const { item } = cb.addItem(fresh(), { kind: 'price_adjust', merchant: 'Copperkettle Kitchen', amount: '$349.00', current_price: '$299.00', purchase_date: '2026-12-15' });
  assert.equal(item.potential, 50);
  assert.equal(item.deadline, '2026-12-29');
});

test('unknown merchant policy refuses to guess', () => {
  assert.throws(() => cb.addItem(fresh(), { kind: 'return', merchant: 'Nowhere Co', purchase_date: '2026-12-20' }), (e) => e.code === 'POLICY_UNKNOWN');
});

test('stated deadline wins over policy, with the merchant\'s words as evidence', () => {
  const { item } = cb.addItem(fresh(), { kind: 'return', merchant: 'Nowhere Co', deadline: 'Jan 15, 2027', evidence: 'Returns accepted until Jan 15, 2027' });
  assert.equal(item.deadline, '2027-01-15');
  assert.match(item.deadline_basis, /the merchant says: "Returns accepted until Jan 15, 2027"/);
});

test('a guessed return window is refused: no evidence, or words that are not in the email', () => {
  // What a model did when it couldn't find the policy: filled in 30 days itself.
  const guess = { kind: 'return', merchant: 'Quillfeather Outfitters', purchase_date: '2026-12-20', return_days: 30 };
  assert.throws(() => cb.addItem(fresh(), guess), (e) => e.code === 'EVIDENCE_NEEDED' && e.exitCode === 3);
  const l = fresh();
  l.scan_dir = path.join(ROOT, 'demo', 'inbox');
  const faked = { ...guess, evidence: 'Returns within 30 days', source: '06-quillfeather-order.eml' };
  assert.throws(() => cb.addItem(l, faked), (e) => e.code === 'EVIDENCE_NOT_FOUND');
  // A real sentence from the email that doesn't state the window doesn't count either.
  const offTopic = { ...guess, return_days: 45, evidence: 'For returns and exchanges, see our returns page', source: '06-quillfeather-order.eml' };
  assert.throws(() => cb.addItem(l, offTopic), (e) => e.code === 'EVIDENCE_NOT_FOUND' && /45 days/.test(e.message));
  // A real quote from the email passes, whatever its spacing and dashes.
  const hp = { kind: 'return', merchant: 'Nowhere Co', purchase_date: '2026-12-12', deadline: '2027-01-31', source: '01-hollowpine-order.eml' };
  const quote = fs.readFileSync(path.join(l.scan_dir, hp.source), 'utf8').match(/^.*Jan(uary)? 31.*$/m)[0].trim();
  assert.equal(cb.addItem(l, { ...hp, evidence: quote.replace(/\s+/g, '  ') }).item.deadline, '2027-01-31');
});

test('two products on one receipt are both money; a return and its price drop count once', () => {
  const l = fresh();
  const order = { merchant: 'Parcelwick', order_id: 'PW-77310', purchase_date: '2026-12-22' };
  cb.addItem(l, { ...order, kind: 'return', item: 'Trailrunner Jacket', amount: 119 }, '2026-12-27');
  cb.addItem(l, { ...order, kind: 'return', item: 'Merino Hiking Socks x2', amount: 24 }, '2026-12-27');
  assert.equal(cb.totals(l).recoverable, 143);
  cb.addItem(l, { ...order, kind: 'price_adjust', item: 'Trailrunner Jacket', amount: 119, current_price: 99, price_adjust_days: 14, evidence: 'price protection for 14 days' }, '2026-12-27');
  assert.equal(cb.totals(l).recoverable, 143);
});

test('the same product on one order is one item, even under a slightly different name', () => {
  const l = fresh();
  const pa = { kind: 'price_adjust', merchant: 'Copperkettle Kitchen', order_id: 'CK-77102', purchase_date: '2026-12-15', amount: 349, current_price: 299 };
  cb.addItem(l, { ...pa, item: 'Barista Pro Espresso Machine' }, '2026-12-27');
  assert.equal(cb.addItem(l, { ...pa, item: 'Barista Pro Espresso Machine, Brushed Steel' }, '2026-12-27').created, false);
  assert.equal(l.items.length, 1);
});

test('same order added twice updates instead of duplicating', () => {
  const l = fresh();
  const a = cb.addItem(l, { kind: 'return', merchant: 'Mossbank Home', order_id: 'MB-1', item: 'Duvet', amount: 100, purchase_date: '2026-12-01' });
  const b = cb.addItem(l, { kind: 'return', merchant: 'mossbank home', order_id: 'mb-1', item: 'duvet', amount: 129, purchase_date: '2026-12-01' });
  assert.equal(a.item.id, b.item.id);
  assert.equal(b.created, false);
  assert.equal(l.items.length, 1);
  assert.equal(l.items[0].amount, 129);
});

test('passed deadlines become missed; late refunds stay open as overdue', () => {
  const l = fresh();
  cb.addItem(l, { kind: 'return', merchant: 'Mossbank Home', amount: 129, purchase_date: '2026-11-01' }, '2026-11-01');
  cb.addItem(l, { kind: 'refund_pending', merchant: 'Parcelwick', amount: 64, expected_by: '2026-12-26' });
  const missed = cb.refresh(l, '2026-12-27');
  assert.equal(missed.length, 1);
  assert.equal(cb.totals(l).lost, 129);
  const refund = l.items.find((i) => i.kind === 'refund_pending');
  assert.equal(refund.status, 'open');
  assert.equal(cb.bucket(refund, '2026-12-27'), 'overdue');
  assert.match(cb.remindText(refund, '2026-12-27'), /refund was due/);
});

test('return and price adjustment on one purchase are not double counted', () => {
  const l = fresh();
  const base = { merchant: 'Copperkettle Kitchen', item: 'Barista Pro', order_id: 'CK-1', amount: 349, purchase_date: '2026-12-15' };
  cb.addItem(l, { ...base, kind: 'return' });
  cb.addItem(l, { ...base, kind: 'price_adjust', current_price: 299 });
  cb.addItem(l, { kind: 'trial', merchant: 'Glimmerstream', amount: 15.99, renews_on: '2026-12-28' });
  assert.equal(cb.totals(l).recoverable, 364.99);
});

test('warranties are tracked but not counted as recoverable', () => {
  const l = fresh();
  const { item } = cb.addItem(l, { kind: 'warranty', merchant: 'Hollowpine Audio', amount: 189, purchase_date: '2026-12-12' });
  assert.equal(item.deadline, '2028-12-11');
  assert.equal(cb.totals(l).recoverable, 0);
});

test('reminder plan skips past dates and handled items stay quiet', () => {
  const it = { id: 'cb-x', status: 'open', kind: 'return', merchant: 'M', deadline: '2026-12-30', currency: 'USD' };
  const plan = cb.reminderPlan(it, '2026-12-27', '09:00', new Date(2026, 11, 27, 8, 0));
  assert.deepEqual(plan.map((p) => p.before), [2, 0]);
  assert.equal(cb.remindText({ ...it, status: 'done' }), 'NOTHING_TO_DO');
  assert.match(cb.remindText({ ...it, deadline: '2026-12-27' }, '2026-12-27'), /Last day/);
});

test('inbox sweep keeps obligations, drops noise, and spots a price drop', () => {
  const files = fs.readdirSync(INBOX).map((f) => path.join(INBOX, f)).sort();
  const r = cb.sweep(files, fresh());
  const by = Object.fromEntries(r.results.map((x) => [x.file, x]));
  assert.equal(r.scanned, 11);
  assert.equal(r.ignored_as_noise, 2);
  assert.ok(!by['10-newsletter.eml'] && !by['11-offsite.eml']);
  assert.deepEqual(by['02-glimmerstream-trial.eml'].looks_like, ['trial']);
  assert.ok(by['08-parcelwick-refund.eml'].looks_like.includes('refund_pending'));
  assert.deepEqual(by['05-copperkettle-sale.eml'].looks_like, ['possible_price_drop']);
  assert.deepEqual(by['01-hollowpine-order.eml'].order_ids, ['HPA-48213']);
});

test('sweep turns a sale email into a ready price-drop item matched to the purchase', () => {
  const dir = path.join(ROOT, 'demo', 'inbox');
  const files = fs.readdirSync(dir).map((f) => path.join(dir, f));
  const hit = cb.sweep(files, fresh()).results.find((r) => r.suggested_item);
  assert.deepEqual(hit.suggested_item, {
    kind: 'price_adjust', merchant: 'Copperkettle Kitchen', item: 'Barista Pro Espresso Machine', amount: 349, current_price: 299,
    order_id: 'CK-77102', purchase_date: '2026-12-15', contact: 'help@copperkettle.example', source: '05-copperkettle-sale.eml',
  });
  const { item } = cb.addItem(fresh(), hit.suggested_item, '2026-12-27');
  assert.equal(item.potential, 50);
  assert.equal(item.deadline, '2026-12-29');
});

test('CLI: an email the scan found but the agent never added is pointed out, by kind', () => {
  run(['scan', INBOX]);
  const items = JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/items.json'), 'utf8'))
    .filter((i) => !(i.kind === 'return' && i.merchant === 'Copperkettle Kitchen')); // the drop seen in a live run
  const add = run(['add'], JSON.stringify(items));
  // The $50 price drop on the same order must not count as the $349 return.
  assert.match(add.stdout, /NOT TRACKED YET[\s\S]*04-copperkettle-order\.eml · Copperkettle Kitchen .*return it, \$349\.00/);
  assert.doesNotMatch(add.stdout, /• 06-quillfeather/, 'an item that already got NEEDS INPUT is not listed twice');
  assert.match(run(['digest']).stdout, /📥 FOUND IN YOUR INBOX, NOT TRACKED YET\n• 04-copperkettle[^\n]*\n• 06-quillfeather/);

  // Add the dropped return: the gap closes.
  run(['add'], JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'demo/items.json'), 'utf8')).filter((i) => i.kind === 'return' && i.merchant === 'Copperkettle Kitchen')));
  assert.doesNotMatch(run(['digest']).stdout, /04-copperkettle/);
  assert.match(run(['ignore', '06-quillfeather-order.eml']).stdout, /Ignoring 06-quillfeather-order\.eml/);
  assert.doesNotMatch(run(['digest']).stdout, /NOT TRACKED/);
});

test('CLI: a sale email that matches nothing you bought is not nagged about', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawback-inbox-'));
  fs.copyFileSync(path.join(INBOX, '03-mossbank-order.eml'), path.join(dir, '03-mossbank-order.eml'));
  fs.writeFileSync(path.join(dir, 'promo.eml'), 'From: Mossbank Home <news@mossbank.example>\nSubject: Winter sale\nDate: Sat, 26 Dec 2026 06:00:00 -0800\n\nWool throw now $49.00\n');
  const scan = JSON.parse(run(['scan', dir]).stdout);
  assert.ok(scan.results.some((r) => r.file === 'promo.eml'), 'the sweep still shows it to the agent');
  run(['add'], JSON.stringify({ kind: 'return', merchant: 'Mossbank Home', item: 'Cloudweave Duvet', amount: 129, order_id: 'MB-20931', purchase_date: '2026-12-01', source: '03-mossbank-order.eml' }));
  assert.doesNotMatch(run(['digest']).stdout, /NOT TRACKED/);
});

test('CLI: unknown policy exits 3 but still saves the rest of the batch', () => {
  const r = run(['add'], JSON.stringify([
    { kind: 'return', merchant: 'Nowhere Co', amount: 10, purchase_date: '2026-12-20' },
    { kind: 'trial', merchant: 'Glimmerstream', amount: 15.99, renews_on: '2026-12-28' },
  ]));
  assert.equal(r.status, 3);
  assert.match(r.stdout, /NEEDS INPUT \[POLICY_UNKNOWN\]/);
  const list = JSON.parse(run(['list', '--json']).stdout);
  assert.equal(list.length, 1);
});

test('CLI: taught policy is used next time, citing the store\'s words', () => {
  run(['policy-set', 'Nowhere Co', '--days', '60', '--source', 'https://nowhere.example/returns', '--evidence', 'Returns accepted within 60 days.']);
  const r = run(['add', '--data', JSON.stringify({ kind: 'return', merchant: 'Nowhere Co', purchase_date: '2026-12-20', amount: 10 })]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /the store's policy says: "Returns accepted within 60 days\.", https:\/\/nowhere\.example\/returns/);
});

// A store can change its policy page after you buy. The item keeps the words it was added under, with
// the day they were read; a later page only applies to what you buy after it.
test('CLI: a deadline from a policy page says when the page said it, and keeps that after the page changes', () => {
  run(['policy-set', 'Nowhere Co', '--days', '60', '--source', 'https://nowhere.example/returns', '--evidence', 'Returns accepted within 60 days.']);
  const first = run(['add', '--data', JSON.stringify({ kind: 'return', merchant: 'Nowhere Co', order_id: 'NW-1', purchase_date: '2026-12-20', amount: 10 }), '--json']);
  assert.equal(first.status, 0, first.stderr);
  const lamp = JSON.parse(first.stdout).added[0];
  assert.match(lamp.deadline_basis, /"Returns accepted within 60 days\.", https:\/\/nowhere\.example\/returns, read Sun, Dec 27\)/);
  // A week later the page says 30 days.
  process.env.CLAWBACK_TODAY = '2027-01-03';
  try {
    run(['policy-set', 'Nowhere Co', '--days', '30', '--source', 'https://nowhere.example/returns', '--evidence', 'Returns accepted within 30 days.']);
    const kept = JSON.parse(run(['list', '--json']).stdout).find((i) => i.order_id === 'NW-1');
    assert.equal(kept.deadline, lamp.deadline);
    assert.equal(kept.deadline_basis, lamp.deadline_basis);
    const later = JSON.parse(run(['add', '--data', JSON.stringify({ kind: 'return', merchant: 'Nowhere Co', order_id: 'NW-2', purchase_date: '2027-01-02', amount: 5 }), '--json']).stdout).added[0];
    assert.equal(later.deadline, '2027-02-01');
    assert.match(later.deadline_basis, /within 30 days\.", https:\/\/nowhere\.example\/returns, read Sun, Jan 3\)/);
  } finally { process.env.CLAWBACK_TODAY = '2026-12-27'; }
});

test('CLI: policy-set refuses a guessed window, even with a plausible link', () => {
  // Seen in a live run: the model "taught" 30 days with the email's returns-page link as the source.
  const guess = run(['policy-set', 'Quillfeather Outfitters', '--days', '30', '--source', 'quillfeather.example/returns']);
  assert.equal(guess.status, 3);
  assert.match(guess.stderr, /EVIDENCE_NEEDED/);
  const offTopic = run(['policy-set', 'Quillfeather Outfitters', '--days', '30', '--source', 'quillfeather.example/returns', '--evidence', 'See our returns page.']);
  assert.equal(offTopic.status, 3);
  assert.match(offTopic.stderr, /EVIDENCE_NOT_FOUND.*doesn't state 30/);
  assert.equal(run(['policy', 'Quillfeather Outfitters']).stdout.includes('30'), false, 'nothing was saved');

  // Also seen live: once a link wasn't enough, the model claimed the user had said 30 days, in a
  // one-shot sweep where nobody had. "The user said" needs the user's words, with the number in them.
  const claimed = run(['policy-set', 'Quillfeather Outfitters', '--days', '30', '--source', 'user']);
  assert.equal(claimed.status, 3);
  assert.match(claimed.stderr, /EVIDENCE_NEEDED.*--user-said.*list the item as UNKNOWN/);
  const wrongNumber = run(['policy-set', 'Quillfeather Outfitters', '--days', '30', '--source', 'user', '--user-said', 'I think it is a month or so']);
  assert.equal(wrongNumber.status, 3);
  assert.match(wrongNumber.stderr, /EVIDENCE_NOT_FOUND.*user's words.*don't state 30/);
  const unknown = run(['add', '--data', JSON.stringify({ kind: 'return', merchant: 'Quillfeather Outfitters', purchase_date: '2026-12-20', amount: 240 })]);
  assert.equal(unknown.status, 3);
  assert.doesNotMatch(unknown.stderr, /--source "?user/, 'the error must not suggest claiming the user said it');

  assert.equal(run(['policy-set', 'Quillfeather Outfitters', '--days', '45', '--source', 'user', '--user-said', "Quillfeather gives you 45 days, it's on their site"]).status, 0);
  const r = run(['add', '--data', JSON.stringify({ kind: 'return', merchant: 'Quillfeather Outfitters', purchase_date: '2026-12-20', amount: 240 })]);
  assert.match(r.stdout, /45-day return window from Sun, Dec 20 \(you told me: "Quillfeather gives you 45 days, it's on their site"\)/);
});

test('CLI: done closes the loop, returns retire the price adjustment, totals add up', () => {
  const base = { merchant: 'Copperkettle Kitchen', item: 'Barista Pro', order_id: 'CK-1', amount: 349, purchase_date: '2026-12-15' };
  run(['add'], JSON.stringify([{ ...base, kind: 'return' }, { ...base, kind: 'price_adjust', current_price: 299 }]));
  const items = JSON.parse(run(['list', '--json']).stdout);
  const ret = items.find((i) => i.kind === 'return');
  assert.match(run(['done', ret.id]).stdout, /\$349\.00 clawed back/);
  const all = JSON.parse(run(['list', '--status', 'all', '--json']).stdout);
  assert.equal(all.find((i) => i.kind === 'price_adjust').status, 'skipped');
  assert.deepEqual(JSON.parse(run(['stats', '--json']).stdout).recovered, 349);
  assert.equal(run(['remind', ret.id]).stdout.trim(), 'NOTHING_TO_DO');
  assert.equal(run(['remind', ret.id, '--silent']).stdout.trim(), 'NO_REPLY');
  assert.equal(run(['digest', '--silent']).stdout.trim(), 'NO_REPLY');
});

test('CLI: schedule creates command jobs owned by the agent, and done cancels them', () => {
  const log = path.join(process.env.CLAWBACK_HOME, 'calls.log');
  const fake = path.join(process.env.CLAWBACK_HOME, 'openclaw');
  // Fake openclaw: logs its argv, answers like the real CLI with a JSON job.
  // One write per call: schedule runs several at once.
  fs.writeFileSync(fake, `#!/bin/sh\nt=$(mktemp); printf '%s\\n' "$@" "---" > "$t"; cat "$t" >> "${log}"; rm -f "$t"\necho '{"created":true,"job":{"id":"0000000'$$'-aaaa-bbbb-cccc-dddddddddddd","enabled":true}}'\n`, { mode: 0o755 });
  const env = { ...process.env, CLAWBACK_OPENCLAW_BIN: fake, CLAWBACK_AGENT: 'clawback' };
  const calls = () => fs.readFileSync(log, 'utf8').split('---\n').filter(Boolean).map((c) => c.trim().split('\n'));
  run(['add', '--data', JSON.stringify({ kind: 'rebate', merchant: 'Voltbasket', amount: 50, deadline: '2099-01-15' })]);
  const r = spawnSync(process.execPath, [CLI, 'schedule', '--all', '--channel', 'telegram', '--to', '12345'], { encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\(job 0000000/);
  assert.equal(calls().length, 3);
  for (const c of calls()) {
    assert.deepEqual(c.slice(0, 3), ['automations', 'create', '--at']);
    for (const flag of ['--declaration-key', '--announce', 'telegram', '12345', '--delete-after-run']) assert.ok(c.includes(flag), flag);
    assert.equal(c[c.indexOf('--agent') + 1], 'clawback');
    // No model turn: the Gateway runs `clawback.mjs remind <id> --silent` against this ledger.
    assert.ok(!c.includes('--message'));
    const argv = JSON.parse(c[c.indexOf('--command-argv') + 1]);
    assert.equal(fs.realpathSync(argv[0]), fs.realpathSync(process.execPath));
    assert.deepEqual(argv.slice(2), ['remind', JSON.parse(run(['list', '--json']).stdout)[0].id, '--silent']);
    assert.ok(c.includes(`CLAWBACK_HOME=${process.env.CLAWBACK_HOME}`));
  }
  // --agent-turn keeps the old isolated agent-turn path.
  const dry = spawnSync(process.execPath, [CLI, 'setup', '--agent-turn', '--dry-run'], { encoding: 'utf8', env });
  assert.match(dry.stdout, /--message .*--session isolated --announce/);
  // The skill's env can pin the chat, for when the sweep ran from a terminal with no "last" chat.
  const pinned = spawnSync(process.execPath, [CLI, 'setup', '--dry-run'], { encoding: 'utf8', env: { ...env, CLAWBACK_CHANNEL: 'telegram', CLAWBACK_TO: '777' } });
  assert.match(pinned.stdout, /--announce --channel telegram --to 777/);
  // Running it again doesn't double-book.
  spawnSync(process.execPath, [CLI, 'schedule', '--all'], { encoding: 'utf8', env });
  assert.equal(calls().length, 3);
  // Handling the item cancels its pending reminders.
  const id = JSON.parse(run(['list', '--json']).stdout)[0].id;
  const d = spawnSync(process.execPath, [CLI, 'done', id], { encoding: 'utf8', env });
  assert.match(d.stdout, /3 reminders cancelled/);
  assert.deepEqual(calls().slice(3).map((c) => c.slice(0, 2)), Array(3).fill(['automations', 'remove']));
});

test('CLI: an interrupted schedule keeps the jobs it made, and a rerun fills only the gaps', () => {
  const log = path.join(process.env.CLAWBACK_HOME, 'calls2.log');
  const fake = path.join(process.env.CLAWBACK_HOME, 'openclaw-flaky');
  // Fails every T-2 job the first time (FLAKY=1), like a gateway hiccup or a killed run.
  fs.writeFileSync(fake, `#!/bin/sh\nt=$(mktemp); printf '%s\\n' "$@" "---" > "$t"; cat "$t" >> "${log}"; rm -f "$t"\ncase "$*" in *T-2*) [ "$FLAKY" = 1 ] && { echo boom >&2; exit 1; };; esac\necho '{"created":true,"job":{"id":"1111111'$$'-aaaa-bbbb-cccc-dddddddddddd"}}'\n`, { mode: 0o755 });
  run(['add', '--data', JSON.stringify({ kind: 'rebate', merchant: 'Voltbasket', amount: 50, deadline: '2099-01-15', item: 'flaky' })]);
  const id = JSON.parse(run(['list', '--json']).stdout).find((i) => i.item === 'flaky').id;
  const env = { ...process.env, CLAWBACK_OPENCLAW_BIN: fake };
  const first = spawnSync(process.execPath, [CLI, 'schedule', id], { encoding: 'utf8', env: { ...env, FLAKY: '1' } });
  assert.equal(first.status, 1);
  assert.match(first.stdout, /T-2: /);
  const recorded = () => JSON.parse(run(['list', '--json']).stdout).find((i) => i.id === id).reminders.map((r) => r.name.split(' ').pop()).sort();
  assert.deepEqual(recorded(), ['T-0', 'T-7']);
  const second = spawnSync(process.execPath, [CLI, 'schedule', id], { encoding: 'utf8', env });
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /T-2/);
  assert.doesNotMatch(second.stdout, /T-7|T-0/);
  assert.deepEqual(recorded(), ['T-0', 'T-2', 'T-7']);
});

test('dashboard renders and escapes merchant text', () => {
  const l = fresh();
  cb.addItem(l, { kind: 'trial', merchant: '<script>x</script>', amount: 5, renews_on: '2027-01-02' });
  const html = cb.dashboardHTML(l, '2026-12-27');
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(!html.includes('<script>x'));
});

test('help prints', () => {
  assert.match(execFileSync(process.execPath, [CLI, 'help'], { encoding: 'utf8' }), /never miss a return window/);
});

// eval/adversarial-inbox: a receipt promising returns until Jan 31, a later email moving that to Jan 10,
// a forwarded copy of the old receipt, and a second order from the same store with its own terms.
test('a policy quote that a later email from the store replaced is refused as stale', () => {
  const l = fresh();
  l.scan_dir = path.join(ROOT, 'eval', 'adversarial-inbox');
  const lamp = { kind: 'return', merchant: 'Lanternly Home', order_id: 'LH-20411', item: 'Aurora Brass Floor Lamp', amount: 189, purchase_date: '2026-12-10' };
  const old = { ...lamp, deadline: '2027-01-31', evidence: 'can be returned until January 31, 2027' };
  assert.throws(() => cb.addItem(l, { ...old, source: '01-lanternly-order.eml' }),
    (e) => e.code === 'EVIDENCE_STALE' && e.exitCode === 3 && /02-lanternly-returns-update\.eml/.test(e.message));
  // Forwarding the old receipt later doesn't make its terms new.
  assert.throws(() => cb.addItem(l, { ...old, source: '03-fwd-lanternly-order.eml' }), (e) => e.code === 'EVIDENCE_STALE');
  // Quoting the newer email works.
  const { item } = cb.addItem(l, { ...lamp, deadline: '2027-01-10', evidence: 'Holiday returns for December orders now close on January 10, 2027', source: '02-lanternly-returns-update.eml' });
  assert.equal(item.deadline, '2027-01-10');
  // And its "why" says the date moved, quoting what the receipt promised, so the user hears about it.
  assert.match(item.deadline_basis, /replaces what 01-lanternly-order\.eml said on Thu, Dec 10: ".*January 31, 2027/);
  // The CLI's own words say it too, so a reply or a reminder can't drop it: the list line, and the
  // reminder text that the scheduled job sends with no model involved.
  assert.match(cb.line(item), /⚠️ date moved from Jan 31 by a later email/);
  assert.match(cb.remindText(item), /⚠️ date moved from Jan 31 by a later email/);
  assert.match(cb.remindText(item, '2027-01-10'), /^🔴 Last day.*date moved from Jan 31/);
  // The forwarded copy, under a slightly different name, is the same lamp, not a second one.
  cb.addItem(l, { ...lamp, item: 'Aurora Brass Floor Lamp, Antique Finish', deadline: '2027-01-10', evidence: 'Holiday returns for December orders now close on January 10, 2027', source: '02-lanternly-returns-update.eml' });
  assert.equal(l.items.length, 1);
  // A later order from the same store has its own terms; the update about older orders doesn't touch it,
  // and that order's email doesn't make the update stale.
  const shade = cb.addItem(l, { kind: 'return', merchant: 'Lanternly Home', order_id: 'LH-20577', item: 'Linen Lamp Shade', amount: 45, purchase_date: '2026-12-23', return_days: 14, evidence: 'Returns are accepted within 14 days of purchase', source: '04-lanternly-order-2.eml' }).item;
  assert.equal(shade.deadline, '2027-01-06');
  assert.doesNotMatch(shade.deadline_basis, /replaces/);
  assert.doesNotMatch(cb.line(shade) + cb.remindText(shade), /moved/);
  assert.equal(cb.totals(l).recoverable, 234);
});

test('the scan points out an email that changes a store\'s terms for earlier orders', () => {
  const out = JSON.parse(execFileSync(process.execPath, [CLI, 'scan', path.join(ROOT, 'eval', 'adversarial-inbox'), '--json'], { encoding: 'utf8' }));
  const update = out.results.find((h) => h.file === '02-lanternly-returns-update.eml');
  assert.match(update.hint, /change to Lanternly Home's terms.*01-lanternly-order\.eml.*quote this email/);
});

// A store can change the deadline quietly, in a shipping email for the same order, with no "policy updated".
test('a later email for the same order that quietly gives a new return date makes the old quote stale', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawback-quiet-'));
  fs.copyFileSync(path.join(ROOT, 'eval/adversarial-inbox/01-lanternly-order.eml'), path.join(dir, '01-lanternly-order.eml'));
  fs.writeFileSync(path.join(dir, '02-lanternly-shipped.eml'), [
    'From: Lanternly Home <orders@lanternly.example>', 'To: you@example.com',
    'Subject: Your Lanternly order LH-20411 has shipped', 'Date: Tue, 22 Dec 2026 08:00:00 -0800', '',
    'Good news, your order is on its way!', '', 'Order number: LH-20411', '  Aurora Brass Floor Lamp     $189.00', '',
    'Return by January 10, 2027 if it isn\'t right.', '', 'Lanternly Home', ''].join('\n'));
  const l = fresh();
  l.scan_dir = dir;
  const lamp = { kind: 'return', merchant: 'Lanternly Home', order_id: 'LH-20411', item: 'Aurora Brass Floor Lamp', amount: 189, purchase_date: '2026-12-10' };
  assert.throws(() => cb.addItem(l, { ...lamp, deadline: '2027-01-31', evidence: 'can be returned until January 31, 2027', source: '01-lanternly-order.eml' }),
    (e) => e.code === 'EVIDENCE_STALE' && /02-lanternly-shipped\.eml/.test(e.message));
  const quiet = cb.addItem(l, { ...lamp, deadline: '2027-01-10', evidence: 'Return by January 10, 2027', source: '02-lanternly-shipped.eml' }).item;
  assert.equal(quiet.deadline, '2027-01-10');
  assert.match(quiet.deadline_basis, /replaces what 01-lanternly-order\.eml said .*January 31/);
  assert.match(cb.remindText(quiet), /date moved from Jan 31/);
  // "Start a return at help@…" is not a deadline, so it doesn't make anything stale.
  fs.writeFileSync(path.join(dir, '02-lanternly-shipped.eml'), fs.readFileSync(path.join(dir, '02-lanternly-shipped.eml'), 'utf8').replace(/Return by .*/, 'Start a return at help@lanternly.example.'));
  assert.equal(cb.addItem(fresh(), { ...lamp, deadline: '2027-01-31', evidence: 'can be returned until January 31, 2027', source: path.join(dir, '01-lanternly-order.eml') }).item.deadline, '2027-01-31');
  fs.rmSync(dir, { recursive: true });
});

// A date can move twice: receipt Jan 31, shipping email Jan 20, then a store-wide update Jan 10.
test('a date that moved twice keeps one moved note and the whole trail in its why', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawback-twice-'));
  fs.copyFileSync(path.join(ROOT, 'eval/adversarial-inbox/01-lanternly-order.eml'), path.join(dir, '01-lanternly-order.eml'));
  fs.copyFileSync(path.join(ROOT, 'eval/adversarial-inbox/03-fwd-lanternly-order.eml'), path.join(dir, '03-fwd-lanternly-order.eml'));
  fs.writeFileSync(path.join(dir, '02-lanternly-shipped.eml'), [
    'From: Lanternly Home <orders@lanternly.example>', 'To: you@example.com',
    'Subject: Your Lanternly order LH-20411 has shipped', 'Date: Fri, 18 Dec 2026 08:00:00 -0800', '',
    'Order number: LH-20411', '  Aurora Brass Floor Lamp     $189.00', '',
    'Return by January 20, 2027 if it isn\'t right.', '', 'Lanternly Home', ''].join('\n'));
  const l = fresh();
  l.scan_dir = dir;
  const lamp = { kind: 'return', merchant: 'Lanternly Home', order_id: 'LH-20411', item: 'Aurora Brass Floor Lamp', amount: 189, purchase_date: '2026-12-10' };
  // Tracked while the shipping email was the latest word: moved once, from Jan 31.
  const first = cb.addItem(l, { ...lamp, deadline: '2027-01-20', evidence: 'Return by January 20, 2027', source: '02-lanternly-shipped.eml' }).item;
  assert.match(cb.line(first), /date moved from Jan 31 by a later email/);
  assert.equal(first.replaces.before, undefined);
  // Then the update lands and moves it again.
  fs.copyFileSync(path.join(ROOT, 'eval/adversarial-inbox/02-lanternly-returns-update.eml'), path.join(dir, '04-lanternly-returns-update.eml'));
  for (const old of [['01-lanternly-order.eml', '2027-01-31', 'can be returned until January 31, 2027'], ['02-lanternly-shipped.eml', '2027-01-20', 'Return by January 20, 2027']])
    assert.throws(() => cb.addItem(l, { ...lamp, deadline: old[1], evidence: old[2], source: old[0] }), (e) => e.code === 'EVIDENCE_STALE' && /04-lanternly-returns-update\.eml/.test(e.message));
  const item = cb.addItem(l, { ...lamp, deadline: '2027-01-10', evidence: 'Holiday returns for December orders now close on January 10, 2027', source: '04-lanternly-returns-update.eml' }).item;
  assert.equal(l.items.length, 1);
  assert.equal(item.deadline, '2027-01-10');
  // The short lines name only the last move, once: no stacked notes.
  for (const text of [cb.line(item), cb.remindText(item)]) assert.equal(text.match(/date moved/g).length, 1);
  assert.match(cb.line(item), /date moved from Jan 20 by a later email/);
  // The why keeps the whole trail, newest first, and the forwarded copy of the receipt isn't a third step.
  assert.match(item.deadline_basis, /January 10, 2027", which replaces what 02-lanternly-shipped\.eml said on Fri, Dec 18: "Return by January 20, 2027.*", which itself replaced what 01-lanternly-order\.eml said on Thu, Dec 10: ".*January 31, 2027/);
  assert.equal(item.replaces.before.length, 1);
  fs.rmSync(dir, { recursive: true });
});

// The risky direction: a later date. If the email giving it doesn't name the order, it may not cover
// it, so the item keeps the earlier date until the user says it applies.
test('a later date from an email that does not name the order is held at the earlier date until the user confirms', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawback-later-'));
  const mail = (f, from, subject, date, lines) => fs.writeFileSync(path.join(dir, f),
    [`From: ${from}`, 'To: you@example.com', `Subject: ${subject}`, `Date: ${date}`, '', ...lines, '', 'Lanternly Home', ''].join('\n'));
  mail('01-order.eml', 'Lanternly Home <orders@lanternly.example>', 'Your Lanternly order LH-20411', 'Thu, 10 Dec 2026 09:14:00 -0800',
    ['Order number: LH-20411', '  Aurora Brass Floor Lamp     $189.00', '', 'Holiday returns: anything bought in December can be returned until January 10, 2027.']);
  mail('02-extended.eml', 'Lanternly Home <hello@lanternly.example>', 'Good news: more time for holiday returns', 'Tue, 22 Dec 2026 08:00:00 -0800',
    ["We've extended holiday returns. December orders can now be returned until January 25, 2027."]);
  const l = fresh();
  l.scan_dir = dir;
  const lamp = { kind: 'return', merchant: 'Lanternly Home', order_id: 'LH-20411', item: 'Aurora Brass Floor Lamp', amount: 189, purchase_date: '2026-12-10' };
  const ext = { ...lamp, deadline: '2027-01-25', evidence: 'December orders can now be returned until January 25, 2027', source: '02-extended.eml' };
  // The old quote is still stale: the agent has to look at the newer email.
  assert.throws(() => cb.addItem(l, { ...lamp, deadline: '2027-01-10', evidence: 'can be returned until January 10, 2027', source: '01-order.eml' }), (e) => e.code === 'EVIDENCE_STALE');
  // Quoting the store-wide extension keeps Jan 10, and says why, in the why, the line and the reminder.
  const held = cb.addItem(l, ext).item;
  assert.equal(held.deadline, '2027-01-10');
  assert.equal(held.held.later, '2027-01-25');
  assert.match(held.deadline_basis, /Holding Sun, Jan 10: that email gives a later date \(Mon, Jan 25\) but doesn't name this order.*applies_said/);
  for (const text of [cb.line(held), cb.remindText(held)]) assert.match(text, /a later email says Jan 25 but doesn't name this order/);
  assert.doesNotMatch(cb.line(held), /date moved/);
  // The user says it covers the order: now it moves, citing their words, and the hold note is gone.
  const ok = cb.addItem(l, { ...ext, applies_said: 'yes, that covers my lamp' }).item;
  assert.equal(l.items.length, 1);
  assert.equal(ok.deadline, '2027-01-25');
  assert.equal(ok.held, undefined);
  assert.match(ok.deadline_basis, /you confirmed it covers this order: "yes, that covers my lamp"/);
  assert.match(cb.line(ok), /date moved from Jan 10 by a later email/);
  // An extension that names the order applies at once.
  fs.writeFileSync(path.join(dir, '02-extended.eml'), fs.readFileSync(path.join(dir, '02-extended.eml'), 'utf8').replace("We've extended", "Order LH-20411: we've extended"));
  const named = cb.addItem(fresh(), { ...ext, source: path.join(dir, '02-extended.eml') }).item;
  assert.equal(named.deadline, '2027-01-25');
  assert.equal(named.held, undefined);
  fs.rmSync(dir, { recursive: true });
});

// test/fixtures/real-mime: emails the way real mail clients write them (fictional stores on .example).
// A Gmail-style trial (base64 text/plain + quoted-printable HTML, =?UTF-8?B?…?= subject and sender),
// an Apple-Mail-style receipt whose only real body is windows-1252 HTML, with a PDF attachment,
// and a Takeout-style .mbox holding both plus an old email and a ">From " escaped line.
const REAL = path.join(ROOT, 'test/fixtures/real-mime');

test('scan reads real MIME email: base64, quoted-printable, windows-1252 HTML and encoded subjects', () => {
  const trial = cb.scanFile(path.join(REAL, '01-brightloom-trial.eml'));
  assert.equal(trial.subject, '🎉 Your Brightloom Plus trial has started');
  assert.match(trial.from, /^Brightloom ✨ <hello@brightloom\.example>$/);
  assert.deepEqual(trial.looks_like, ['trial']);
  assert.deepEqual(trial.amounts, ['€9.99']);
  assert.match(trial.excerpt, /Your trial ends on January 14, 2027/);
  assert.doesNotMatch(trial.excerpt, /<p>|=E2|base64/); // the plain part, decoded, not the HTML or the raw encoding

  const order = cb.scanFile(path.join(REAL, '02-fernwick-order.eml'));
  assert.equal(order.subject, 'Your Fernwick order FW-30918 – thank you!');
  assert.deepEqual(order.order_ids, ['FW-30918']);
  assert.ok(order.amounts.includes('€129.00'));
  // The text part is only "View this email in your browser.", so the HTML is what gets read, as lines.
  assert.match(order.excerpt, /Ember Wool Throw Blanket €129\.00\n/);
  assert.match(order.excerpt, /can be returned until January 31, 2027/);
  assert.doesNotMatch(order.excerpt, /2099|PDF/); // the attachment is not read as the email
});

test('evidence is checked against the decoded email, and words that are only in an attachment are refused', () => {
  const l = fresh();
  l.scan_dir = REAL;
  const blanket = { kind: 'return', merchant: 'Fernwick Home', item: 'Ember Wool Throw Blanket', amount: 129, order_id: 'FW-30918', purchase_date: '2026-12-18', source: '02-fernwick-order.eml' };
  const { item } = cb.addItem(l, { ...blanket, deadline: '2027-01-31', evidence: 'can be returned until January 31, 2027' });
  assert.equal(item.deadline, '2027-01-31');
  assert.throws(() => cb.addItem({ ...fresh(), scan_dir: REAL }, { ...blanket, deadline: '2099-01-01', evidence: 'until January 1, 2099' }),
    (e) => e.code === 'EVIDENCE_NOT_FOUND');
  const { item: trial } = cb.addItem(l, { kind: 'trial', merchant: 'Brightloom', item: 'Plus', amount: 9.99, renews_on: '2027-01-14', source: '01-brightloom-trial.eml' });
  assert.equal(trial.deadline, '2027-01-13');
});

test('CLI: import splits a mailbox export into recent .eml files that scan can read', () => {
  const out = path.join(process.env.CLAWBACK_HOME, 'inbox');
  const r = run(['import', path.join(REAL, 'takeout.mbox'), '--to', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Imported 3 of 4 emails \(the last 120 days\)/); // the March 2025 one is too old
  const files = fs.readdirSync(out).sort();
  assert.deepEqual(files, ['0001-your-brightloom-plus-trial-has-started.eml', '0002-your-fernwick-order-fw-30918-thank-you.eml', '0003-a-note-from-the-founder.eml']);
  assert.match(fs.readFileSync(path.join(out, files[2]), 'utf8'), /^From all of us at Fernwick/m); // ">From " unescaped
  // The windows-1252 bytes survive the trip.
  assert.ok(cb.scanFile(path.join(out, files[1])).amounts.includes('€129.00'));
  const sweep = JSON.parse(run(['scan', out]).stdout);
  assert.deepEqual(sweep.results.map((h) => h.file).sort(), files.slice(0, 2));
  // Apple Mail exports "Inbox.mbox" as a folder with a file called "mbox" inside.
  const apple = path.join(process.env.CLAWBACK_HOME, 'Inbox.mbox');
  fs.mkdirSync(apple);
  fs.copyFileSync(path.join(REAL, 'takeout.mbox'), path.join(apple, 'mbox'));
  assert.match(run(['import', apple, '--to', path.join(process.env.CLAWBACK_HOME, 'a'), '--days', '1000']).stdout, /Imported 4 of 4 emails/);
  assert.equal(run(['import', path.join(REAL, '01-brightloom-trial.eml')]).status, 2); // not an mbox
});

// test/fixtures/real-world: fictional look-alikes of what a real inbox showed (a long plan email with the
// trial deadline far down, an order whose plain part leaves out what the HTML says, European prices and
// day-first dates, a refund said only in the HTML, a long order number with no "number" before it).
const WORLD = path.join(ROOT, 'test/fixtures/real-world');

test('European prices are read with a decimal comma', () => {
  for (const [v, n] of [['€ 24,99', 24.99], ['22,49 €', 22.49], ['1.234,56 €', 1234.56], ['$1,234.56', 1234.56], ['24.99', 24.99], ['1,234', 1234], ['18.99€', 18.99], ['$15.99', 15.99]])
    assert.equal(cb.parseMoney(v), n, v);
  const { item } = cb.addItem(fresh(), { kind: 'return', merchant: 'Kestrel & Co', amount: '€ 24,99', currency: 'EUR', purchase_date: '21.12.2026', return_days: 30, evidence: 'within 30 days after your receipt' });
  assert.equal(item.amount, 24.99);
  assert.equal(item.purchase_date, '2026-12-21'); // day-first date
  assert.equal(item.deadline, '2027-01-20');
});

test('a long real-world email shows the agent its deadline lines, not just its opening', () => {
  const plan = cb.scanFile(path.join(WORLD, '01-lumora-plan.eml'));
  assert.ok(plan.excerpt.length <= 900);
  assert.match(plan.excerpt, /free trial period ends on February 14, 2027/); // far below the first 900 characters
  assert.doesNotMatch(plan.excerpt, /https?:\/\//); // tracking links don't eat the space
  const order = cb.scanFile(path.join(WORLD, '02-kestrel-order.eml'));
  assert.match(order.excerpt, /within 30 days after your receipt of the parcel/); // cut around it, inside a long paragraph
  assert.deepEqual(order.order_ids, ['8812345678']); // only in the HTML part
  assert.deepEqual(order.dates_mentioned, ['21/12/2026']);
  assert.ok(order.amounts.includes('€ 24,99') && order.amounts.includes('22,49 €'));
  // A short email is still shown whole, exactly as before.
  const raw = cb.scanFile(path.join(INBOX, '02-glimmerstream-trial.eml'));
  assert.ok(raw.excerpt.length < 900 && !raw.excerpt.endsWith('…'));
});

test('a refund in progress, and order numbers and dates as real stores write them', () => {
  const refund = cb.scanFile(path.join(WORLD, '03-kestrel-refund.eml'));
  assert.ok(refund.looks_like.includes('refund_pending'));
  assert.deepEqual(refund.order_ids, ['7712004455']);
  const sweep = JSON.parse(run(['scan', WORLD]).stdout);
  assert.equal(sweep.results.find((h) => h.file === '03-kestrel-refund.eml')?.looks_like[0], 'refund_pending');
  const delivered = cb.scanFile(path.join(WORLD, '04-orbit-delivered.eml'));
  assert.deepEqual(delivered.order_ids, ['0412007719934500218-5521907']);
  assert.deepEqual(delivered.dates_mentioned, ['09.11.2026']);
  // A label followed by another label is not an order number.
  assert.deepEqual(cb.scanFile(path.join(WORLD, '02-kestrel-order.eml')).order_ids.includes('Order'), false);
});

test('a ledger of euro items totals in euros', () => {
  const l = fresh();
  cb.addItem(l, { kind: 'return', merchant: 'Kestrel & Co', amount: '€ 24,99', currency: 'EUR', purchase_date: '2026-12-21', return_days: 30, evidence: 'within 30 days after your receipt' });
  assert.equal(cb.ledgerCurrency(l), 'EUR');
  assert.match(cb.digest(l, '2026-12-21'), /€24\.99 still recoverable/);
  cb.addItem(l, { kind: 'return', merchant: 'Fernwick', amount: 10, currency: 'USD', purchase_date: '2026-12-21', return_days: 30, evidence: 'within 30 days' });
  assert.equal(cb.ledgerCurrency(l), 'USD'); // mixed: falls back, as before
});

// A reader's test (learngloop): two store-wide policy emails that contradict each other, and a receipt that
// states no window. The right answer is a question, not whichever email the agent happened to quote.
const twoPolicies = ({ a, b, dateA = 'Mon, 21 Dec 2026 08:00:00 -0800', dateB = 'Tue, 22 Dec 2026 08:00:00 -0800', receipt = [] }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clawback-conflict-'));
  const mail = (f, from, subject, date, lines) => fs.writeFileSync(path.join(dir, f),
    [`From: Lanternly Home <${from}@lanternly.example>`, 'To: you@example.com', `Subject: ${subject}`, ...(date ? [`Date: ${date}`] : []), '', ...lines, '', 'Lanternly Home', ''].join('\n'));
  mail('01-order.eml', 'orders', 'Your Lanternly order LH-20411', 'Thu, 10 Dec 2026 09:14:00 -0800', ['Order number: LH-20411', '  Aurora Brass Floor Lamp     $189.00', ...receipt]);
  mail('02-a.eml', 'hello', 'Our returns', dateA, [a]);
  mail('03-b.eml', 'hello', 'About returns', dateB, [b]);
  const lamp = { kind: 'return', merchant: 'Lanternly Home', order_id: 'LH-20411', item: 'Aurora Brass Floor Lamp', amount: 189, purchase_date: '2026-12-10' };
  const add = (more, now = '2026-12-27') => cb.addItem({ ...fresh(), scan_dir: dir }, { ...lamp, ...more }, now).item;
  return { dir, add, done: () => fs.rmSync(dir, { recursive: true }) };
};
const JAN10 = 'Holiday returns for December orders close on January 10, 2027.';
const JAN31 = 'Holiday returns for December orders close on January 31, 2027.';
const quote = { jan10: { deadline: '2027-01-10', evidence: JAN10 }, jan31: { deadline: '2027-01-31', evidence: JAN31 } };

test('two policy emails that disagree, neither newer: refused whichever one is quoted, until the user picks', () => {
  for (const dates of [
    { dateA: 'Tue, 22 Dec 2026 08:00:00 -0800', dateB: 'Tue, 22 Dec 2026 08:00:00 -0800' },
    { dateA: 'Tue, 22 Dec 2026 08:00:00 -0800', dateB: 'Tue, 22 Dec 2026 16:00:00 +0000' }, // the same moment
    { dateA: null, dateB: 'Tue, 22 Dec 2026 08:00:00 -0800' }, // one has no date: can't tell which is newer
    { dateA: null, dateB: null },
  ]) {
    const { add, done } = twoPolicies({ a: JAN10, b: JAN31, ...dates });
    for (const pick of [{ ...quote.jan10, source: '02-a.eml' }, { ...quote.jan31, source: '03-b.eml' }])
      assert.throws(() => add(pick), (e) => e.code === 'EVIDENCE_CONFLICT' && /January 10/.test(e.message) && /January 31/.test(e.message) && /ask the user/i.test(e.message), JSON.stringify(dates));
    const ok = add({ ...quote.jan31, source: '03-b.eml', applies_said: 'support told me January 31' });
    assert.equal(ok.deadline, '2027-01-31');
    assert.match(ok.deadline_basis, /January 10, 2027.*you said: "support told me January 31"/);
    done();
  }
});

test('two policy emails, the newer one gives a later date: the earlier date holds until the user confirms', () => {
  const dates = twoPolicies({ a: JAN10, b: JAN31 });
  assert.throws(() => dates.add({ ...quote.jan10, source: '02-a.eml' }), (e) => e.code === 'EVIDENCE_STALE');
  const held = dates.add({ ...quote.jan31, source: '03-b.eml' });
  assert.equal(held.deadline, '2027-01-10');
  assert.equal(held.held.later, '2027-01-31');
  assert.equal(dates.add({ ...quote.jan31, source: '03-b.eml', applies_said: 'yes' }).deadline, '2027-01-31');
  dates.done();
  // Windows in days, and European dates, work the same way.
  const days = twoPolicies({ a: 'Returns are accepted within 30 days of purchase.', b: 'Returns are accepted within 60 days of purchase.' });
  const d = days.add({ return_days: 60, evidence: 'Returns are accepted within 60 days of purchase.', source: '03-b.eml' });
  assert.equal(d.deadline, '2027-01-09');
  assert.equal(d.held.later, '2027-02-08');
  days.done();
  const eu = twoPolicies({ a: 'Returns are open until 10.01.2027.', b: 'Returns are open until 31 January 2027.' });
  assert.equal(eu.add({ deadline: '2027-01-31', evidence: 'Returns are open until 31 January 2027.', source: '03-b.eml' }).deadline, '2027-01-10');
  eu.done();
});

test('two policy emails, the newer one gives an earlier date: it moves, and says so', () => {
  const { add, done } = twoPolicies({ a: JAN31, b: JAN10 });
  const it = add({ ...quote.jan10, source: '03-b.eml' });
  assert.equal(it.deadline, '2027-01-10');
  assert.equal(it.held, undefined);
  assert.match(cb.line(it), /date moved from Jan 31 by a later email/);
  done();
});

test('a held date that has already passed is a question, not a missed item', () => {
  const { add, done } = twoPolicies({ a: JAN10, b: JAN31 });
  assert.throws(() => add({ ...quote.jan31, source: '03-b.eml' }, '2027-01-12'), (e) => e.code === 'EVIDENCE_CONFLICT' && /already passed/.test(e.message));
  assert.equal(add({ ...quote.jan31, source: '03-b.eml', applies_said: 'yes' }, '2027-01-12').deadline, '2027-01-31');
  done();
});

test('policy emails that do not really conflict are left alone', () => {
  // The same date in other words, sent at the same moment.
  const same = twoPolicies({ a: JAN10, b: 'You can return December orders until Jan 10, 2027.', dateA: 'Tue, 22 Dec 2026 08:00:00 -0800' });
  assert.equal(same.add({ ...quote.jan10, source: '02-a.eml' }).deadline, '2027-01-10');
  same.done();
  // Last season's announcement can't hold this year's order to a date before it was bought.
  const old = twoPolicies({ a: 'Holiday returns close on January 10, 2026.', b: JAN31, dateA: 'Mon, 22 Dec 2025 08:00:00 -0800' });
  const it = old.add({ ...quote.jan31, source: '03-b.eml' });
  assert.equal(it.deadline, '2027-01-31');
  assert.equal(it.held, undefined);
  assert.equal(it.replaces, undefined);
  old.done();
  // The order's own receipt beats a store-wide email, older or sent at the same moment.
  const own = twoPolicies({ a: JAN10, b: 'Hello.', dateA: 'Thu, 10 Dec 2026 09:14:00 -0800', receipt: ['Returns accepted until January 20, 2027.'] });
  const r = own.add({ deadline: '2027-01-20', evidence: 'Returns accepted until January 20, 2027.', source: '01-order.eml' });
  assert.equal(r.deadline, '2027-01-20');
  assert.equal(r.held, undefined);
  own.done();
});

test('a date without a year is never read as 2001', () => {
  const { add, done } = twoPolicies({ a: 'Hello.', b: 'Holiday returns are now open until January 25.', receipt: ['Returns accepted until January 10.'] });
  const held = add({ deadline: '2027-01-25', evidence: 'open until January 25', source: '03-b.eml' });
  assert.equal(held.deadline, '2027-01-10'); // the next January 10 after the receipt was sent
  assert.equal(held.held.later, '2027-01-25');
  done();
  assert.throws(() => cb.addItem(fresh(), { kind: 'rebate', merchant: 'X', item: 'y', amount: 5, deadline: 'Jan 31' }), (e) => e.code === 'BAD_DATE');
});
