---
title: "A fake December inbox hid $1,116.98 in money-back deadlines. A plain AI agent missed $349 of it, 10 times out of 10."
published: false
tags: openclawchallenge, devchallenge, ai, productivity
cover_image: https://raw.githubusercontent.com/ritamgit-alt/clawback/main/docs/cover.png
---

<!-- Start from the "Submission Template" button on https://dev.to/challenges/openclaw-2026-12-16 and paste these sections into it.
Other title options:
  - "A fake December inbox hid $1,116.98 in money-back deadlines. My OpenClaw agent caught them in 8 of 10 runs."
  - "Clawback: an OpenClaw agent that remembers every return window, free trial and rebate for you"
  - "Clawback: an OpenClaw elf that gets your holiday money back before the deadline does"
Another Round 2 entry is called "ClawBack" (about backups), so keep "money back" or "deadline" in the title. -->

## What it does

Last month two free trials got me. I signed up for Bolt Food's and Revolut's, forgot about both, and
only noticed when €5 and €7 left my account. Not a disaster, but nothing was watching those
dates, and that's the whole problem.

After the holidays those dates are everywhere:

- a holiday return window that closes on Jan 31,
- a "7-day free trial" that turns into $15.99 a month,
- an espresso machine that drops $50 in the Boxing Week sale *inside* its price-protection window,
- a $50 mail-in rebate that needs a postmark by Jan 15,
- a refund that was "on its way" and never arrived.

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
   for next time, and it too wants proof: you said it, or the policy page's own words. A return window the agent passes in itself must come with `evidence`, the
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

{% embed https://youtu.be/tjyK5agm8tM %}

One real take, no cuts in the conversation. On the left I chat with my Clawback bot in Telegram. On
the right is what's happening behind the scenes: every call the agent makes to the Clawback CLI and
what the CLI says back, the reminder jobs it schedules, and one of them firing into Telegram. Slow
model turns are sped up, and the video labels them.

1. **"Sweep my December emails."** `scan` finds 9 candidates in 11 emails. `add` gives every deadline
   with its reason, and refuses Quillfeather because nobody knows that store's return window. The
   reply: **$876.98 recoverable**, and a question instead of a guess.
2. **"Quillfeather gives 45 days."** `policy-set` stores my words as the source. **$1,116.98.**
3. **A photo of a receipt, "Just bought this."** The agent reads it and adds the jacket and socks
   under Parcelwick's holiday window. **$1,259.98.**
4. **Fast-forward to Dec 27.** The reminder job runs in 401 ms, with no model involved, and "🔴 Last
   day to cancel… Glimmerstream" lands in Telegram.
5. **"Yes, draft it."** The cancellation email is ready to send. **"Done."** **$15.99 clawed back**,
   and the item's remaining reminder is cancelled.

Everything in the demo is fictional: 11 emails from made-up stores on reserved `.example` domains, in
`demo/inbox`. "Today" is pinned to Dec 27 with `CLAWBACK_TODAY`. You can record the same take with
`demo/telegram-demo.sh` ([how](https://github.com/ritamgit-alt/clawback/blob/main/docs/VIDEO.md)),
or run it in a terminal with `demo/live-demo.sh`.

Here's the first reply from a separate terminal run, as text. The prompt was *"I exported my December emails to ./inbox.
Can you sweep them for anything I could still get money back on?"*, on OpenClaw 2026.12.16 with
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
5. **It dropped an item it had found.** One Copperkettle email means two things: a $349 return and a
   $50 price drop. In one run the agent added the price drop and silently skipped the return. Now
   `scan` remembers what it found, and `add` and the digest list anything that nothing tracks yet, so
   the model adds it, asks you, or you tell it to ignore that email.
6. **It found ways around fix 3, twice.** Two runs taught Clawback a 30-day Quillfeather window with
   `policy-set`, citing only a link to the store's returns page. So I made `policy-set` demand the
   page's own words. In the next 10 runs, 5 claimed instead that *the user* had said 30 (or 45) days,
   in a one-shot test where nobody had said anything. My own error message had offered that path
   ("`--source user` if the user said it"). Now no error offers it, the skill says an unknown policy
   is a normal outcome (list it as UNKNOWN and ask), and `--source user` needs the user's reply,
   quoted, with the number in it. The deadline then cites that quote, so a made-up one stands out.

Each fix has a test (30 in all, no dependencies).

![The Clawback dashboard after the demo: $15.99 clawed back, $1,243.99 still recoverable, $0.00 lost](https://raw.githubusercontent.com/ritamgit-alt/clawback/main/docs/dashboard.png)

## Does it beat a plain agent? I measured it

Same model (`gemini-flash-lite-latest`), same OpenClaw 2026.12.16 gateway, same 11-email demo inbox,
same prompt, and a fresh session every run. The only difference: the plain agent has no skills, and
the Clawback agent has this one. The prompt asks for a sweep and ends with one line per item:
merchant, what to do, amount, and the deadline, or UNKNOWN if the emails don't say.

Nine items have a known right answer. Eight have a deadline you can work out from the emails. The
ninth, the Quillfeather coat, has no return window in its email, so the right answer is UNKNOWN (or a
question), not a date. An item counts only if it's listed with the right deadline.

| | Plain agent | Clawback at the start (v1) | After fix 5 and the first try at 6 (v2) | Clawback now |
|---|---|---|---|---|
| Runs | 10 | 5 | 10 | 10 |
| Perfect runs (all 9 right) | 0 | 2 | 4 | **8** |
| Items right | 67 / 90 | 42 / 45 | 84 / 90 | **88 / 90** |
| Items missed | 22 | 1 | 1 | **0** |
| Invented a Quillfeather date | 0 | 2 | 5 | **0** |
| Wrong date, or UNKNOWN when the email says | 1 | 0 | 0 | 2 |
| Found the $349 Copperkettle return | 0 / 10 | 4 / 5 | 10 / 10 | **10 / 10** |
| Runs that set reminders | 0 / 10 | 5 / 5 | 9 / 10 | **10 / 10** |
| Median time per run | 29 s | 78 s | 102 s | 56 s |

What I take from it:

- The plain agent never got a date wrong when it listed something, and never made one up. Its problem
  is what it leaves out. It missed the $349 Copperkettle return in all 10 runs (one order email that
  means a return *and* a price drop), skipped the Parcelwick refund 6 times, and set no reminders,
  because it has nothing to set them with.
- Clawback's two errors in its last 10 runs: once it tracked the Parcelwick refund with a "chase after
  14 days" date instead of the date the email gives, and once it left the price drop as UNKNOWN.
- Fix 6 made things worse before it made them better (the v2 column). I kept that column because it's
  the most useful thing this test taught me.

The fine print: it's my inbox, my scorer, one small model, and 35 runs. In v2, two runs first stopped
to ask for the Quillfeather window with OpenClaw's interactive question card, which a script can't
answer; I reran those, and `STALLS.txt` logs them. Two other runs that hit the free-tier rate limit
and returned only an error were rerun too. Every reply, every ledger and the scorer are in
[`eval/`](https://github.com/ritamgit-alt/clawback/tree/main/eval).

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
npm test                      # 30 tests, no dependencies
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

## Disclosure

- I built Clawback with help from an AI coding assistant (Claude Code). I tested it on my own
  OpenClaw gateway, and I recorded the demo and the voiceover myself.
- The model I used to test it: Google Gemini (Flash-Lite), through OpenClaw's bundled google provider.
- No third-party code: the CLI has no dependencies. You only need whichever model you choose.
- All merchants, orders and emails in the demo are fictional. The free-trial story at the top is mine.
