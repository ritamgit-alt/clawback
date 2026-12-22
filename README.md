# 🦞 Clawback

![Clawback: never lose money to a missed return window or free trial again](docs/cover.png)

[![tests](https://github.com/ritamgit-alt/clawback/actions/workflows/test.yml/badge.svg)](https://github.com/ritamgit-alt/clawback/actions/workflows/test.yml)

**An OpenClaw agent that makes sure you never lose money to a missed deadline again.**

After the holidays, money quietly leaks away through return windows that close, free trials that renew,
price drops nobody claims, mail-in rebates nobody mails and refunds that never arrive. Clawback catches
every one of those deadlines from your emails or receipt photos and remembers them. It nudges you at
the right moment with the return or cancellation email already written, and it keeps score.

**Try it in one command, no install, no API key, no OpenClaw needed** (Node 22+, macOS/Linux/WSL):

```bash
npx github:ritamgit-alt/clawback
```

It runs the whole flow on a fictional 11-email inbox with no model, in a throwaway folder that's deleted afterwards.

▶️ **[Watch the 2¾-minute demo](https://youtu.be/tjyK5agm8tM)**: one real take on Telegram, with what the agent does behind the scenes ([how it was made](docs/VIDEO.md)).

📝 **[The full write-up on DEV](https://dev.to/ritamgit_alt/a-fake-december-inbox-hid-111698-in-money-back-deadlines-a-plain-ai-agent-missed-349-of-it-10-3iia)**: how it works, what testing it on a real gateway taught me, and the eval against a plain agent. Entry for the DEV OpenClaw Challenge, Round 2.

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
| `scripts/clawback.mjs scan` | `exec` | Cheap deterministic pre-filter over an exported inbox: 11 emails → 9 candidates, noise dropped. A sale email from a store you just bought from is matched line by line against your order, so "now $299.00" on a $349 espresso machine becomes a ready **$50 price-drop claim**. The scan is remembered, so if the agent leaves anything out, `add` and the digest list it as **not tracked yet** |
| `scripts/clawback.mjs add` | `exec` + state | Computes each deadline from merchant policy (holiday windows included), dedupes by order, and says **why** in plain words |
| `policy-set` | memory | Unknown store? The agent **refuses to guess**, asks you (or looks it up and cites the page), then remembers the policy. A window the agent states itself needs the merchant's exact words as `evidence`, and the CLI checks them against the email. Teaching a policy needs the same: the user's own reply (`--source user --user-said "…"`), or the policy page's own words |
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

### Or just the skill, from ClawHub

The skill alone is on ClawHub as [`clawback-deadlines`](https://clawhub.ai/ritamgit-alt/skills/clawback-deadlines):

```bash
openclaw skills install @ritamgit-alt/clawback-deadlines
openclaw agent --message "Use the clawback skill: what's due this week?"
```

It finds its own CLI and keeps its ledger in `~/.clawback`. Start a conversation by naming it
("use the clawback skill…"): in testing, a general-purpose agent with many skills often answered from the
emails itself unless asked to. For an agent that uses it on every message, use `./setup.sh` above.
Settings for this install go under `skills.entries.clawback-deadlines.env`.

## Use it on your own inbox

Clawback reads real email exports, the way mail clients actually write them: multipart MIME, base64 and
quoted-printable bodies, HTML-only receipts, common charsets (UTF-8, Windows-1252…), emoji subjects. Attachments are skipped.

- **A few emails:** in Gmail, open the email, then ⋮ → *Download message* (saves a `.eml`). In Apple Mail,
  drag emails into a Finder folder. Then tell Clawback: *"sweep the emails in ~/Receipts"*.
- **A whole mailbox:** export it with [Google Takeout](https://takeout.google.com) (Mail → `.mbox`) or
  Apple Mail's *Mailbox → Export Mailbox…*, then: *"import my mailbox at ~/Downloads/All mail.mbox"*.
  `import` streams the file (a multi-gigabyte Takeout is fine), keeps the last 120 days (`--days N` to
  change it) and writes them to `~/.clawback/inbox` for the sweep.
- **One at a time:** forward or paste an order email to the bot, or send a photo of the receipt.

**Tested on a real inbox.** I ran the sweep on five of my own emails: two subscription trials and three
store emails (an order, a refund, a delivery). It caught both trials, but it also showed five things the
made-up emails never had, all fixed in 1.3.1:

- European prices: `€ 24,99` was read as 2,499. A decimal comma is now understood.
- The key sentence sits far down: one trial deadline was at character 1,279 and a "30 days" return rule at
  4,469, past the 900-character excerpt the agent reads. The excerpt now keeps the opening plus every line
  that states a trial, a refund, a window, a date or an amount, cut around the words that matter, with
  tracking links removed.
- A "your refund is on the way" email was taken for a return. It's now a refund to chase.
- Order numbers (a long number right after "Your order", or one only in the HTML version) and day-first dates (`17.12.2026`,
  `21/12/2026`) were missed. Both are read now.
- A ledger of euro items totalled in dollars. Totals now use the items' currency.

Those emails stay private. The tests use made-up look-alikes in `test/fixtures/real-world/`.

## Privacy and limits

- **Your data stays on your machine.** The ledger, the policies you teach it and imported emails live in
  `~/.clawback` (imported emails are written readable only by you).
- **What the model sees:** the email excerpts from a sweep and whatever you send the agent go to the model
  provider you set up in OpenClaw. Reminders and the daily digest run without the model, so they send it
  nothing.
- **It never acts on your accounts.** It drafts and reminds. It doesn't email stores, log in anywhere or
  cancel anything.
- **Limits:** there's no live Gmail connection, so you export or forward. Spotting money-back emails relies
  on English wording. A store policy it doesn't know needs your answer or the policy page's own words.
  And it tracks the dates a store gave you; it can't make a store honor them.

## Try the demo (no real data)

`demo/inbox/` is a fictional December inbox: 11 emails from made-up stores on reserved `.example`
domains (orders, two free trials, a rebate, a late refund, a Boxing Week sale, a newsletter and a
work email).

```bash
demo/live-demo.sh            # the whole story with the real agent, a scene at a time
demo/live-demo.sh --cleanup  # put everything back
```

It sweeps the inbox, answers the one store policy Clawback asks about, sends a receipt photo
(`demo/receipts/`), lists the reminders it scheduled, fires today's, asks for the draft, closes the
item and shows the scoreboard. It uses its own ledger and pins "today" to Dec 27, 2026.

On Telegram instead: `demo/telegram-demo.sh` opens a live behind-the-scenes view while you send the
5 messages in [docs/VIDEO.md](docs/VIDEO.md) to your bot. That's how the demo video was recorded.

No OpenClaw handy? `npx github:ritamgit-alt/clawback` (or `demo/cli-walkthrough.sh` in a clone) runs the same engine by hand: scan, add, the
unknown-policy stop, teaching the policy, digest, reminders (dry run), draft, done, stats, dashboard.

## CLI

```
node skills/clawback/scripts/clawback.mjs help
```

Data lives in `$CLAWBACK_HOME` (default `~/.clawback`): `ledger.json`, the policies you've taught it,
and `dashboard.html`. Set `CLAWBACK_TODAY=YYYY-MM-DD` to replay a date.
Reminders go to the chat you last talked to Clawback on. To pin them to one chat instead, set
`CLAWBACK_CHANNEL` and `CLAWBACK_TO` in the skill's env, for example
`openclaw config set skills.entries.clawback.env.CLAWBACK_CHANNEL telegram` and `… CLAWBACK_TO <your chat id>`.

## Tests

```bash
npm test   # node --test, 49 tests, no dependencies
```

They cover deadline math (holiday windows that wrap New Year, trials, month-end warranties),
policy lookup by alias and email domain, dedupe, missed vs. overdue, no double counting of a return
and a price adjustment on the same product (while two products on one receipt both count), the inbox
sweep and its price-drop match, flagging an email the agent found but never added, refusing a guessed window or a quote that isn't in the email, the
exact `openclaw automations` arguments, an interrupted schedule keeping its jobs, cancelling
reminders on close, and HTML escaping.

### Live eval: plain agent vs. Clawback

[`eval/`](eval/) holds 35 end-to-end runs on a real OpenClaw gateway: the same model, prompt and demo
inbox, once with a plain agent and once with Clawback, scored against the inbox's known deadlines.

| | Plain agent (10 runs) | Clawback (10 runs) |
|---|---|---|
| Perfect runs | 0 | 8 |
| Items right | 67 / 90 | 88 / 90 |
| Invented a deadline | 0 | 0 |
| Set reminders | 0 runs | 10 runs |

`node eval/tally.mjs eval/results/clawback-final` re-scores the saved replies.

## Design notes

- **The model never does date math.** Every deadline comes from the CLI with a `why:` line, so you can check it.
- **No invented policies.** The bundled `policies.json` covers only the fictional demo stores. Real
  policies change every year, so Clawback asks, or looks it up and cites it, then remembers.
- **You stay in control.** Clawback drafts and reminds. It doesn't email stores, cancel subscriptions
  or log into accounts.
- **Local-first.** The ledger is a JSON file on your machine.

## License

MIT
