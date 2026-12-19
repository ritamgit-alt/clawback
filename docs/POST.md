---
title: "A fake December inbox hid $1,116.98 in money-back deadlines. My OpenClaw agent caught every one."
published: false
tags: openclawchallenge, devchallenge, ai, productivity
cover_image: <upload docs/dashboard.png here>
---

<!-- Start from the "Submission Template" button on https://dev.to/challenges/openclaw-2026-12-16 and paste these sections into it.
Other title options:
  - "Clawback: an OpenClaw agent that remembers every return window, free trial and rebate for you"
  - "Clawback: an OpenClaw elf that gets your holiday money back before the deadline does"
Another Round 2 entry is called "ClawBack" (about backups), so keep "money back" or "deadline" in the title. -->

## What it does

<!-- REPLACE THIS OPENING WITH YOUR OWN STORY: a return window, trial or rebate you actually missed, and
what it cost you. Judges and readers respond to a real moment. Don't keep a story that isn't yours. -->

Every January, money quietly leaks out through deadlines nobody writes down:

- the headphones I meant to return (the holiday return window closed on Jan 31),
- the "7-day free trial" that became $15.99 a month,
- the espresso machine that dropped $50 in the Boxing Week sale *inside* its price-protection window,
- the $50 mail-in rebate that needed a postmark by Jan 15,
- the refund that was "on its way" and never arrived.

None of these is hard. They're just **deadlines buried in emails**, and nobody tracks them.

**Clawback** is an OpenClaw agent that does. Send it a photo of a receipt or an order email, or point
it at a whole exported inbox. It pulls out every money-back deadline, works out the exact date from the
store's policy, remembers it, and pings you on Telegram 7 days before, 2 days before, and the morning
of. Each ping comes with the return or cancellation email already written. When you're done it keeps
score: **clawed back** vs. **still recoverable** vs. **lost**.

## How it works

Clawback is two things you install into OpenClaw: a **skill** and a **dedicated agent**.

```
 Telegram / CLI ──► clawback agent (AGENTS.md · SOUL.md · skills: ["clawback"])
                        │  reads emails & receipt photos (view_image), decides what's real
                        ▼
                   clawback.mjs  (exec)  ──  zero-dependency CLI: everything that must be exact
                   scan · add · policy-set · digest · remind · draft · done · stats · dashboard
                        │                          │
                ledger.json + policies       openclaw automations create --at … --command-argv …
                                                   │   (T-7, T-2, T-0 + daily digest cron)
                                                   ▼
                        Gateway runs `clawback.mjs remind <id>`, no model → "🔴 Last day to cancel…" → your last chat
```

**The split is the whole design.** The model is good at reading a messy receipt and terrible at date
math, so it never does any. The CLI computes every deadline and prints a `why:` line you can check:

```
Added cb-f294a1  Return · Hollowpine Audio — Drift ANC headphones ($189.00) · 35 days left (by Sun, Jan 31)
  why: holiday return window: bought Sat, Dec 12, returnable until Sun, Jan 31
Added cb-5b3975  Cancel · Glimmerstream — Premium ($15.99 renewal) · last day is TODAY
  why: renews Mon, Dec 28, so cancel by the day before
NEEDS INPUT [POLICY_UNKNOWN] Quillfeather Outfitters — Harbor Wool Overcoat: I don't know Quillfeather Outfitters's return window. Ask the user or look it up…
```

What OpenClaw does at each step:

1. **Inbox sweep (skill + `exec`).** `scan` is a cheap deterministic pre-filter. On the demo inbox it
   turns 11 emails into 9 candidates and drops the newsletter and the work email. It also cross-checks
   marketing mail against what you just bought, so the Boxing Week sale email from the store that sold
   you the espresso machine comes through as a `possible_price_drop`. The model reads only the excerpts
   and turns them into typed obligations: `return`, `trial`, `price_adjust`, `rebate`,
   `refund_pending`, `warranty`.
   When the sale email lists something you just bought at a lower price ("Barista Pro Espresso Machine
   now $299.00"), `scan` matches it to the order email and hands the agent a ready `price_adjust` item:
   $50 back, order CK-77102, inside Copperkettle's 14-day price protection.
2. **It refuses to guess, and the code enforces it.** If a store's policy is unknown, the CLI exits with
   code 3 and the agent asks you (or looks it up and cites the page). Then `policy-set` remembers it
   for next time. A return window the agent passes in itself must come with `evidence`, the
   merchant's exact words, and the CLI checks those words are really in the scanned email. Every
   deadline carries its reason: *the merchant says: "Holiday gifts bought Nov 1 – Dec 31 can be
   returned until January 31."*
3. **It schedules its own follow-ups with OpenClaw automations, and they cost nothing to run.**
   `schedule --all` creates one-shot jobs at 7 days, 2 days and the morning of each deadline
   (`openclaw automations create --at … --command-argv '[node, clawback.mjs, remind, <id>, --silent]'
   --announce --agent clawback --delete-after-run`). These are OpenClaw *command* automations: the
   Gateway runs the CLI itself and announces its output to your last-used chat, with no model turn.
   OpenClaw writes the reminder into that chat's transcript, so when you answer "draft it" the agent
   has the context. A reminder for something you already handled prints `NO_REPLY`, which OpenClaw
   suppresses, and closing an item cancels its pending jobs anyway. The daily digest works the same
   way on a cron schedule.
4. **It drafts, you send.** `draft` writes the return / cancellation / price-adjustment / "where's my
   refund" email. Clawback never emails a store, cancels a subscription or logs into an account itself.
5. **It closes the loop.** "Returned it" → `done` → "✅ $349.00 clawed back. Total recovered: …".
   Returning an item automatically retires its price-adjustment window, and the totals never count both.

Why a **dedicated agent**? On a default OpenClaw install the model sees dozens of skills. With its own
agent, persona and a one-skill allowlist, Clawback loads its skill on every turn without being asked.
You can also bind it to its own Telegram bot.

## Demo

<!-- embed the video: {% embed https://youtu.be/... %} -->

Everything in the demo is fictional: 11 emails from made-up stores on reserved `.example` domains, in
`demo/inbox`. "Today" is pinned to Dec 27 with `CLAWBACK_TODAY`.

This is the real first reply from the Clawback agent to *"I exported my December emails to ./inbox.
Can you sweep them for anything I could still get money back on?"* It ran on OpenClaw 2026.12.16 with
`gemini-flash-lite-latest`:

> 🦞 **$876.98 still recoverable** · Sun, Dec 27
>
> 🔴 **Today:** `cb-7df763` — Glimmerstream Premium ($15.99 renewal): Last day to cancel today (renews Dec 28).
>
> 🟠 **Overdue / Next 2 days:** `cb-055283` — Parcelwick Fleece-lined Slippers ($64.00 refund): 1 day overdue. · `cb-ced39f` — Copperkettle Kitchen Barista Pro Espresso Machine ($50.00 price drop): 2 days left (by Tue, Dec 29).
>
> 🟡 **This week & later:** Copperkettle return ($349.00, by Dec 30) · Mossbank duvet ($129.00, by Dec 31) · Hollowpine headphones ($189.00, Jan 31) · Pacewell Plus ($79.99 renewal, cancel by Jan 7) · Voltbasket rebate ($50.00, by Jan 15)
>
> What is Quillfeather Outfitters's return window for the Harbor Wool Overcoat (`QF-5560`, $240.00), or should I look it up?

In that same turn it created its reminder automations. Firing the Dec 27 one by hand
(`openclaw automations run <id>`) produces this, in 53 ms, with no model involved:

> 🔴 Last day to cancel before it renews: Glimmerstream Premium ($15.99 renewal). Want me to draft it now? [cb-7df763]

The whole demo is one command, `demo/live-demo.sh`: the sweep, the Quillfeather question, a receipt
photo, the reminders, firing one, "draft it", "done", and the scoreboard, all with the real agent.

## What testing it on a real gateway taught me

Unit tests passed from the start. Running the real agent end to end, over and over, is what found
the problems that mattered:

1. **Reminders were burning a model turn each.** My first version ran every reminder as an agent turn.
   One reminder took 34 seconds and about 167k tokens on Gemini Flash-Lite while the model worked out
   its tools. Now each one is an OpenClaw command automation: about 60 ms, zero tokens. The model only
   wakes up when you reply.
2. **The model killed its own scheduling.** `schedule --all` made one `openclaw automations create`
   call per reminder, about 2 seconds each. After 10 seconds the shell tool reported "still running",
   and the model killed the process to move on. Half the reminders were never created, and the ledger
   never recorded the half that were. Now jobs are created six at a time, the ledger is saved after
   every job (an interrupted run keeps what it made, and a rerun fills only the gaps), and the skill
   tells the model to wait.
3. **The model filled in a "typical" 30-day window.** When its web search failed, it passed
   `return_days: 30` for a store whose policy it didn't know, and the CLI accepted it. That's exactly
   the guess Clawback exists to prevent, so now the CLI demands the merchant's own words and checks
   them against the email.
4. **A placeholder that never got filled in.** OpenClaw doesn't fill in the skill's `{baseDir}` when
   Code Mode reads a skill, so the model guessed the script's path wrong and searched the disk for 20
   tool calls. `setup.sh` now passes the exact path in `CLAWBACK_CLI`.

Each fix has a test (25 in all, no dependencies).

![Clawback dashboard](<upload docs/dashboard.png>)

## Track

**All I Want for Clawmas.** It removes a recurring, everyday money headache that peaks right after the
holidays, which is when people actually need it. It's practical: in a realistic December inbox it found $1,116.98
recoverable once I told it the one store policy it didn't know, it saves time (no spreadsheet, no calendar entries, no remembering), and it's
easy to adopt (`./setup.sh`, then forward emails to a Telegram bot).

## Setup

Repo: https://github.com/ritamgit-alt/clawback (MIT)

```bash
git clone https://github.com/ritamgit-alt/clawback && cd clawback
./setup.sh                    # creates the clawback agent + installs the skill
./setup.sh --bind telegram    # optional: route your Telegram bot to it
npm test                      # 25 tests, no dependencies
demo/cli-walkthrough.sh       # the whole flow without a model
demo/live-demo.sh             # the whole story with the real agent (fictional data)
```

Works with any model provider OpenClaw supports. Built and tested end to end on OpenClaw 2026.12.16
with Google Gemini (Flash-Lite). A stronger tool-calling model makes the conversation smoother.

## Agent Session

One real turn from the demo: OpenClaw 2026.12.16, the `clawback` agent, `gemini-flash-lite-latest` in
Code Mode. It's trimmed, and `…` marks the cuts. Everything else is as the agent and the CLI produced it.

> **You:** I exported my December emails to ./inbox. Can you sweep them for anything I could still get money back on?

**1. It loads its skill**, then scans the inbox through the CLI (`$CLAWBACK_CLI` comes from `setup.sh`):

```js
return await skills.read("clawback");
```
```js
const CB = 'node "$CLAWBACK_CLI"';
const sh = async (command) => {
  const r = await exec({ command, awaitResults: true });
  return typeof r === "string" ? r : r.aggregated ?? "";
};
const scanResult = await sh(`${CB} scan ./inbox`);
```
```
{ "scanned": 11, "candidates": 9, "ignored_as_noise": 2, "results": [ … ] }
```

**2. It adds everything in one call.** Where an email states a window, it quotes the store:

```js
const items = [
  {
    "kind": "return",
    "merchant": "Hollowpine Audio",
    "item": "Drift ANC Wireless Headphones",
    "amount": 189,
    "order_id": "HPA-48213",
    "purchase_date": "2026-12-12",
    "deadline": "2027-01-31",
    "evidence": "Holiday gifts bought Nov 1 - Dec 31 can be returned until January 31.",
    …
  },
  …
];
const addRes = await sh([`${CB} add <<'EOF'`, JSON.stringify(items), "EOF"].join("\n"));
```
```
Added cb-9b7780  Return · Hollowpine Audio — Drift ANC Wireless Headphones ($189.00) · 35 days left (by Sun, Jan 31)
  why: the merchant says: "Holiday gifts bought Nov 1 - Dec 31 can be returned until January 31."
Added cb-7df763  Cancel · Glimmerstream — Premium ($15.99 renewal) · last day is TODAY
  why: renews Mon, Dec 28, so cancel by the day before
Added cb-af9e2c  Return · Copperkettle Kitchen — Barista Pro Espresso Machine, Brushed Steel ($349.00) · 3 days left (by Wed, Dec 30)
  why: 15-day return window from Tue, Dec 15 (the merchant says: "Return policy: 15 days from purchase, unused, in the original box.")
Added cb-0aaf07  Submit · Voltbasket — Nestwise Smart Thermostat ($50.00) · 19 days left (by Fri, Jan 15)
  why: the merchant says: "Submissions must be postmarked by Jan 15, 2027."
Added cb-ced39f  Claim · Copperkettle Kitchen — Barista Pro Espresso Machine ($50.00 back) · 2 days left (by Tue, Dec 29)
  why: 14-day price-adjustment window from Tue, Dec 15 (known policy: demo policy (fictional merchant))
…
NEEDS INPUT [POLICY_UNKNOWN] Quillfeather Outfitters — Harbor Wool Overcoat, Charcoal, M: I don't know Quillfeather Outfitters's return window. Ask the user or look it up, then run: policy-set "Quillfeather Outfitters" --days N --source <url>

(Command exited with code 3)
```

**3. It tries to look the policy up.** The search provider returns HTTP 429, and the agent doesn't
fill in a guess.

**4. It schedules the reminders and builds the digest:**

```js
await sh(`${CB} schedule --all`);
return await sh(`${CB} digest`);
```
```
🦞 Clawback · Sun, Dec 27
$876.98 still recoverable · $0.00 clawed back · $0.00 lost
…
```

**5. It replies** with the digest and one question: *"For the Quillfeather Outfitters overcoat
($240.00), I need their return window."*

<!--
Disclosure:
- Model provider used while testing: Google Gemini via OpenClaw's bundled google provider.
- No third-party code; the CLI has zero dependencies. No paid services are required beyond whichever model you choose.
- All merchants, orders and emails in the demo are fictional.
- [Add your own note here on any AI assistance used while building, as the template asks.]
-->
