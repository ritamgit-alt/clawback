---
title: "Clawback: an OpenClaw elf that gets your holiday money back before the deadline does"
published: false
tags: openclawchallenge, devchallenge, ai, productivity
cover_image: <upload docs/dashboard.png here>
---

<!-- Start from the "Submission Template" button on https://dev.to/challenges/openclaw-2026-12-16 and paste these sections into it. -->

## What it does

Every January, money quietly leaks out of my life through deadlines I never wrote down:

- the headphones I meant to return (the holiday return window closed on Jan 31),
- the "7-day free trial" that became $15.99 a month,
- the espresso machine that dropped $50 in the Boxing Week sale *inside* its price-protection window,
- the $50 mail-in rebate that needed a postmark by Jan 15,
- the refund that was "on its way" and never arrived.

None of these is hard. They're just **deadlines buried in emails**, and nobody tracks them.

**Clawback** is an OpenClaw agent that does. Forward it an order email or a photo of a receipt, or point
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
2. **It refuses to guess.** If a store's policy is unknown, the CLI exits with code 3 and the agent
   asks you (or looks it up and cites the page). Then `policy-set` remembers it for next time.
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

In that same turn it created 16 reminder automations. Firing a Dec 27 reminder by hand
(`openclaw automations run <id>`) produces:

> 🔴 Last day to cancel before it renews: Glimmerstream Premium ($15.99 renewal). Want me to draft it now? [cb-5b3975]

My first version ran each reminder as an agent turn. Testing it, that one message took 34 seconds and
about 167k tokens on Gemini Flash-Lite while the model worked out its tools. As a command job it takes
under 100 ms and no tokens, and the model only wakes up when you reply. For a reminder for something you
already returned, the job finishes with nothing sent.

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
npm test                      # 21 tests, no dependencies
demo/cli-walkthrough.sh       # the whole flow without a model
```

Works with any model provider OpenClaw supports. Built and tested on OpenClaw 2026.12.16 with Google
Gemini.

<!--
Disclosure:
- Model provider used while testing: Google Gemini via OpenClaw's bundled google provider.
- No third-party code; the CLI has zero dependencies. No paid services are required beyond whichever model you choose.
- All merchants, orders and emails in the demo are fictional.
- [Add your own note here on any AI assistance used while building, as the template asks.]
-->
