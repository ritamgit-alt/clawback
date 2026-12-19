# 🦞 Clawback

**An OpenClaw agent that makes sure you never lose money to a missed deadline again.**

After the holidays, money quietly leaks away through return windows that close, free trials that renew,
price drops nobody claims, mail-in rebates nobody mails and refunds that never arrive. Clawback catches
every one of those deadlines from your emails or receipt photos and remembers them. It nudges you at
the right moment with the return or cancellation email already written, and it keeps score.

```
🦞 Clawback · Sun, Dec 27
$1,116.98 still recoverable · $0.00 clawed back · $0.00 lost

⏰ OVERDUE — chase now
• cb-055283  Chase · Parcelwick — Fleece-lined slippers ($64.00) · 1 day overdue

🔴 TODAY
• cb-5b3975  Cancel · Glimmerstream — Premium ($15.99 renewal) · last day is TODAY

🟠 NEXT 2 DAYS
• cb-ced39f  Claim · Copperkettle Kitchen — Barista Pro Espresso Machine ($50.00 back) · 2 days left (by Tue, Dec 29)
…
```

## What OpenClaw does here

Clawback is a skill plus a dedicated agent. The model does the reading and the talking, and a
zero-dependency CLI does everything that has to be exact.

| Piece | OpenClaw feature | Job |
|---|---|---|
| `agent/` | a dedicated agent (`openclaw agents add`) with AGENTS.md, SOUL.md, IDENTITY.md and a skills allowlist | One focused persona you can bind to Telegram, so receipts forwarded from your phone land here |
| `skills/clawback/SKILL.md` | Skill | Reads receipts (`view_image`) and emails and turns them into structured obligations: `return`, `trial`, `price_adjust`, `rebate`, `refund_pending`, `warranty` |
| `scripts/clawback.mjs scan` | `exec` | Cheap deterministic pre-filter over an exported inbox: 11 emails → 9 candidates, noise dropped, plus a sale email from a store you just bought from flagged as a **possible price drop** |
| `scripts/clawback.mjs add` | `exec` + state | Computes each deadline from merchant policy (holiday windows included), dedupes by order, and says **why** in plain words |
| `policy-set` | memory | Unknown store? The agent **refuses to guess**, asks you (or looks it up and cites the page), then remembers the policy |
| `schedule` / `setup` | **automations** (`openclaw automations create --command-argv`) | One-shot reminders 7 days, 2 days and the morning of each deadline, plus a daily digest. They're command jobs: the Gateway runs the CLI and announces its output to your chat, with no model turn and no tokens (`--agent-turn` makes them agent turns instead) |
| `remind --silent` | `NO_REPLY` | A reminder for something you already handled prints OpenClaw's silence token and sends nothing, and closing an item cancels its pending jobs |
| `draft` | | The return / cancellation / price-adjustment / refund-chase email, ready to send. **You** send it: Clawback never contacts a merchant or cancels anything itself |
| `done` / `stats` / `dashboard` | | "Clawed back" vs "still recoverable" vs "lost" scoreboard, plus an HTML dashboard it can send you |

## Install

Requires [OpenClaw](https://docs.openclaw.ai/install) (2026.12+, Node 24.16+) and any model provider.

```bash
git clone https://github.com/ritamgit-alt/clawback && cd clawback
./setup.sh                     # creates the clawback agent and installs the skill
./setup.sh --bind telegram     # …or bind it to your Telegram bot as well
```

Then talk to it:

```bash
openclaw agent --agent clawback --message "Set up my daily digest for 9am"
openclaw agent --agent clawback --message "I just started a 7-day free trial of Glimmerstream, \$15.99/month after"
```

On Telegram you can just forward order emails or send a photo of a receipt.

## Try the demo (no real data)

`demo/inbox/` is a fictional December inbox: 11 emails from made-up stores on reserved `.example`
domains (orders, two free trials, a rebate, a late refund, a Boxing Week sale, a newsletter and a
work email).

```bash
cp -R demo/inbox ~/.openclaw/workspace-clawback/inbox
openclaw config set skills.entries.clawback.env.CLAWBACK_TODAY 2026-12-27   # pin "today" for the demo
openclaw agent --agent clawback --message "I exported my December emails to ./inbox. Sweep them for anything I could still get money back on."
```

No OpenClaw handy? `demo/cli-walkthrough.sh` runs the same engine by hand: scan, add, the
unknown-policy stop, teaching the policy, digest, reminders (dry run), draft, done, stats, dashboard.

## CLI

```
node skills/clawback/scripts/clawback.mjs help
```

Data lives in `$CLAWBACK_HOME` (default `~/.clawback`): `ledger.json`, the policies you've taught it,
and `dashboard.html`. Set `CLAWBACK_TODAY=YYYY-MM-DD` to replay a date.

## Tests

```bash
npm test   # node --test, 21 tests, no dependencies
```

They cover deadline math (holiday windows that wrap New Year, trials, month-end warranties),
policy lookup by alias and email domain, dedupe, missed vs. overdue, no double counting of a return
and a price adjustment on the same purchase, the inbox sweep, the exact `openclaw automations`
arguments, cancelling reminders on close, and HTML escaping.

## Design notes

- **The model never does date math.** Every deadline comes from the CLI with a `why:` line, so you can check it.
- **No invented policies.** The bundled `policies.json` covers only the fictional demo stores. Real
  policies change every year, so Clawback asks, or looks it up and cites it, then remembers.
- **You stay in control.** Clawback drafts and reminds. It doesn't email stores, cancel subscriptions
  or log into accounts.
- **Local-first.** The ledger is a JSON file on your machine.

## License

MIT
