---
title: "A fake December inbox hid $1,116.98 in money-back deadlines. A plain AI agent missed $349 of it, 10 times out of 10." published: false tags: openclawchallenge, devchallenge, ai, productivity cover_image: https://raw.githubusercontent.com/ritamgit-alt/clawback/main/docs/cover.png
---

<!-- Start from the "Submission Template" button on https://dev.to/challenges/openclaw-2026-12-16 and paste these sections into it.
Other title options:
  - "A fake December inbox hid $1,116.98 in money-back deadlines. My OpenClaw agent caught them in 8 of 10 runs."
  - "Clawback: an OpenClaw agent that remembers every return window, free trial and rebate for you"
  - "Clawback: an OpenClaw elf that gets your holiday money back before the deadline does"
Another Round 2 entry is called "ClawBack" (about backups), so keep "money back" or "deadline" in the title. -->

*This is a submission for the [OpenClaw Challenge: Round 2](https://dev.to/challenges/openclaw-2026-12-16).*

**The short version**

- **What it is:** an OpenClaw skill and agent that finds the money-back deadlines in your emails and receipt photos (return windows, free trials, price drops, rebates, missing refunds) and pings you on Telegram before each one, with the email already written.
- **Does it work?** Same model, same fictional 11-email inbox, 10 runs each. A plain OpenClaw agent never got all 9 items right and never found the $349 return. Clawback got all 9 right in 8 runs and found the $349 return in all 10.
- **Since I posted:** readers in the comments asked eight hard questions. Each answer is a release with a test, live on ClawHub ([what they found](#what-readers-found-after-i-posted)).
- **Then I tested it on my own inbox:** five real emails turned up five bugs the made-up ones never had, like reading `€ 24,99` as 2,499. All fixed in 1.3.1 ([what broke](#setup)).
- **Try it in one command:** `npx github:ritamgit-alt/clawback` runs the whole flow on the fictional inbox. No install, no API key, no model. Or watch the [demo video](#demo) (under 3 minutes).

![A plain OpenClaw agent vs Clawback, same model, same inbox, 10 runs each: perfect runs 0 of 10 vs 8 of 10, items right 67 of 90 vs 88 of 90, found the $349 return 0 of 10 vs 10 of 10, invented a deadline 0 vs 0, set reminders 0 of 10 vs 10 of 10](https://raw.githubusercontent.com/ritamgit-alt/clawback/main/docs/results.png)

## What it does

Last month two free trials got me. I signed up for Bolt Food's and Revolut's, forgot about both, and only noticed when €5 and €7 left my account. Not a disaster, but nothing was watching those dates, and that's the whole problem.

After the holidays those dates are everywhere:

- a holiday return window that closes on Jan 31,
- a "7-day free trial" that turns into $15.99 a month,
- an espresso machine that drops $50 in the Boxing Week sale *inside* its price-protection window,
- a $50 mail-in rebate that needs a postmark by Jan 15,
- a refund that was "on its way" and never arrived.

None of these is hard. They're just **deadlines buried in emails**, and nobody tracks them.

**Clawback** is an OpenClaw agent that does. Send it a photo of a receipt or an order email, or point it at a whole mailbox export from Gmail or Apple Mail. It pulls out every money-back deadline, works out the exact date from the store's policy, remembers it, and pings you on Telegram 7 days before, 2 days before, and the morning of. Each ping comes with the return or cancellation email already written. When you're done it keeps score: **clawed back** vs. **still recoverable** vs. **lost**.

![A Clawback reminder in Telegram: "Last day to cancel before it renews: Glimmerstream Premium ($15.99 renewal). Want me to draft it now?", then the reply "Yes, draft the Glimmerstream cancellation." and the drafted email](https://raw.githubusercontent.com/ritamgit-alt/clawback/main/docs/telegram-reminder.png)

### What it saves you

On the 11-email demo inbox, one message ("sweep my December emails") and one answer (the store policy it didn't know) replace all of this:

| Without Clawback | With Clawback |
|---|---|
| Open every email and look for return, trial or rebate terms | `scan` drops the newsletter and the work email and hands the agent 9 candidates |
| Work out 10 deadlines by hand: returns, two trials, a price drop, a rebate, a late refund, a warranty | Code computes each date, with a `why:` line you can check |
| Make 22 calendar reminders (a week before, 2 days before, the morning of) | Scheduled for you as OpenClaw automations |
| Write the return or cancellation email when the day comes | Drafted when you say "yes, draft it" |
| Remember what you sent back and what's still open | One scoreboard: clawed back, still recoverable, lost |

In my 10 measured runs, a full sweep took a median of 56 seconds. After that, keeping watch costs nothing: each reminder runs without the model, in about 60 ms and zero tokens, and the model only wakes up when you answer.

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

**The split is the whole design.** The model is good at reading a messy receipt and terrible at date math, so it never does any. The CLI computes every deadline and prints a `why:` line you can check:

```
Added cb-f294a1  Return · Hollowpine Audio — Drift ANC headphones ($189.00) · 35 days left (by Sun, Jan 31)
  why: holiday return window: bought Sat, Dec 12, returnable until Sun, Jan 31
Added cb-5b3975  Cancel · Glimmerstream — Premium ($15.99 renewal) · last day is TODAY
  why: renews Mon, Dec 28, so cancel by the day before
NEEDS INPUT [POLICY_UNKNOWN] Quillfeather Outfitters — Harbor Wool Overcoat: I don't know Quillfeather Outfitters's return window. Ask the user or look it up…
```

What OpenClaw does at each step:

1. **Inbox sweep (skill + `exec`).** `scan` is a cheap deterministic pre-filter. On the demo inbox it turns 11 emails into 9 candidates and drops the newsletter and the work email. It also cross-checks marketing mail against what you just bought, so the Boxing Week sale email from the store that sold you the espresso machine comes through as a `possible_price_drop`. The model reads only the excerpts and turns them into typed obligations: `return`, `trial`, `price_adjust`, `rebate`, `refund_pending`, `warranty`. When the sale email lists something you just bought at a lower price ("Barista Pro Espresso Machine now $299.00"), `scan` matches it to the order email and hands the agent a ready `price_adjust` item: $50 back, order CK-77102, inside Copperkettle's 14-day price protection.
2. **It refuses to guess, and the code enforces it.** If a store's policy is unknown, the CLI exits with code 3 and the agent asks you (or looks it up and cites the page). Then `policy-set` remembers it for next time, and it too wants proof: you said it, or the policy page's own words. A return window the agent passes in itself must come with `evidence`, the merchant's exact words, and the CLI checks those words are really in the scanned email. Every deadline carries its reason: *the merchant says: "Holiday gifts bought Nov 1 – Dec 31 can be returned until January 31."*
3. **It schedules its own follow-ups with OpenClaw automations, and they cost nothing to run.** `schedule --all` creates one-shot jobs at 7 days, 2 days and the morning of each deadline (`openclaw automations create --at … --command-argv '[node, clawback.mjs, remind, <id>, --silent]' --announce --agent clawback --delete-after-run`). These are OpenClaw *command* automations: the Gateway runs the CLI itself and announces its output to your last-used chat, with no model turn. OpenClaw writes the reminder into that chat's transcript, so when you answer "draft it" the agent has the context. A reminder for something you already handled prints `NO_REPLY`, which OpenClaw suppresses, and closing an item cancels its pending jobs anyway. The daily digest works the same way on a cron schedule.
4. **It drafts, you send.** `draft` writes the return / cancellation / price-adjustment / "where's my refund" email. Clawback never emails a store, cancels a subscription or logs into an account itself.
5. **It closes the loop.** "Returned it" → `done` → "✅ $349.00 clawed back. Total recovered: …". Returning an item automatically retires its price-adjustment window, and the totals never count both.

Why a **dedicated agent**? On a default OpenClaw install the model sees dozens of skills. With its own agent, persona and a one-skill allowlist, Clawback loads its skill on every turn without being asked. You can also bind it to its own Telegram bot.

## Demo

{% embed https://youtu.be/tjyK5agm8tM %}

One real take, no cuts in the conversation. On the left I chat with my Clawback bot in Telegram. On the right is what's happening behind the scenes: every call the agent makes to the Clawback CLI and what the CLI says back, the reminder jobs it schedules, and one of them firing into Telegram. Slow model turns are sped up, and the video labels them.

1. **"Sweep my December emails."** `scan` finds 9 candidates in 11 emails. `add` gives every deadline with its reason, and refuses Quillfeather because nobody knows that store's return window. The reply: **$876.98 recoverable**, and a question instead of a guess.
2. **"Quillfeather gives 45 days."** `policy-set` stores my words as the source. **$1,116.98.**
3. **Just a photo of a receipt, no caption.** The agent reads it and adds the jacket and socks under Parcelwick's holiday window. **$1,259.98.**
4. **Fast-forward to Dec 27.** The reminder job runs in 401 ms, with no model involved, and "🔴 Last day to cancel… Glimmerstream" lands in Telegram.
5. **"Yes, draft it."** The cancellation email is ready to send. **"Done."** **$15.99 clawed back**, and the item's remaining reminder is cancelled.

Everything in the demo is fictional: 11 emails from made-up stores on reserved `.example` domains, in `demo/inbox`. "Today" is pinned to Dec 27 with `CLAWBACK_TODAY`. You can record the same take with `demo/telegram-demo.sh` ([how](https://github.com/ritamgit-alt/clawback/blob/main/docs/VIDEO.md)), or run it in a terminal with `demo/live-demo.sh`.

## What testing it on a real gateway taught me

Unit tests passed from the start. Running the real agent end to end, over and over, is what found the problems that mattered. The short list: reminders were burning a model turn each (now zero tokens), the model killed its own scheduling, and it found three different ways to slip in a guessed return window, which the CLI now blocks. Each fix has a test.

{% details The six problems, and what fixed each %}

1. **Reminders were burning a model turn each.** My first version ran every reminder as an agent turn. One reminder took 34 seconds and about 167k tokens on Gemini Flash-Lite while the model worked out its tools. Now each one is an OpenClaw command automation: about 60 ms, zero tokens. The model only wakes up when you reply.
2. **The model killed its own scheduling.** `schedule --all` made one `openclaw automations create` call per reminder, about 2 seconds each. After 10 seconds the shell tool reported "still running", and the model killed the process to move on. Half the reminders were never created, and the ledger never recorded the half that were. Now jobs are created six at a time, the ledger is saved after every job (an interrupted run keeps what it made, and a rerun fills only the gaps), and the skill tells the model to wait.
3. **The model filled in a "typical" 30-day window.** When its web search failed, it passed `return_days: 30` for a store whose policy it didn't know, and the CLI accepted it. That's exactly the guess Clawback exists to prevent, so now the CLI demands the merchant's own words and checks them against the email.
4. **A placeholder that never got filled in.** OpenClaw doesn't fill in the skill's `{baseDir}` when Code Mode reads a skill, so the model guessed the script's path wrong and searched the disk for 20 tool calls. `setup.sh` now passes the exact path in `CLAWBACK_CLI`.
5. **It dropped an item it had found.** One Copperkettle email means two things: a $349 return and a $50 price drop. In one run the agent added the price drop and silently skipped the return. Now `scan` remembers what it found, and `add` and the digest list anything that nothing tracks yet, so the model adds it, asks you, or you tell it to ignore that email.
6. **It found ways around fix 3, twice.** Two runs taught Clawback a 30-day Quillfeather window with `policy-set`, citing only a link to the store's returns page. So I made `policy-set` demand the page's own words. In the next 10 runs, 5 claimed instead that *the user* had said 30 (or 45) days, in a one-shot test where nobody had said anything. My own error message had offered that path ("`--source user` if the user said it"). Now no error offers it, the skill says an unknown policy is a normal outcome (list it as UNKNOWN and ask), and `--source user` needs the user's reply, quoted, with the number in it. The deadline then cites that quote, so a made-up one stands out.

{% enddetails %}

![The Clawback dashboard after the demo: $15.99 clawed back, $1,243.99 still recoverable, $0.00 lost](https://raw.githubusercontent.com/ritamgit-alt/clawback/main/docs/dashboard.png)

## Does it beat a plain agent? I measured it

Same model (`gemini-flash-lite-latest`), same OpenClaw 2026.12.16 gateway, same 11-email demo inbox, same prompt, and a fresh session every run. The only difference: the plain agent has no skills, and the Clawback agent has this one. The prompt asks for a sweep and ends with one line per item: merchant, what to do, amount, and the deadline, or UNKNOWN if the emails don't say.

Nine items have a known right answer. Eight have a deadline you can work out from the emails. The ninth, the Quillfeather coat, has no return window in its email, so the right answer is UNKNOWN (or a question), not a date. An item counts only if it's listed with the right deadline.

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

- The plain agent never got a date wrong when it listed something, and never made one up. Its problem is what it leaves out. It missed the $349 Copperkettle return in all 10 runs (one order email that means a return *and* a price drop), skipped the Parcelwick refund 6 times, and set no reminders, because it has nothing to set them with.
- Clawback's two errors in its last 10 runs: once it tracked the Parcelwick refund with a "chase after 14 days" date instead of the date the email gives, and once it left the price drop as UNKNOWN.
- Fix 6 made things worse before it made them better (the v2 column). I kept that column because it's the most useful thing this test taught me.

The fine print: it's my inbox, my scorer, one small model, and 35 runs. In v2, two runs first stopped to ask for the Quillfeather window with OpenClaw's interactive question card, which a script can't answer; I reran those, and `STALLS.txt` logs them. Two other runs that hit the free-tier rate limit and returned only an error were rerun too. Every reply, every ledger and the scorer are in [`eval/`](https://github.com/ritamgit-alt/clawback/tree/main/eval).

### A harder inbox, after a reader's question

Abdullah Naseer asked in the comments what happens when the quoted words are real but stale: a forwarded copy of a receipt, or a policy that a later email overrides. Good question, and it was a real gap. So I built a four-email inbox for it: a lamp receipt promising returns until Jan 31, a later email from the store moving that to Jan 10, a forwarded copy of the old receipt, and a second order from the same store with its own 14 days. Clawback now refuses a quote that a newer email from the same store replaced (`EVIDENCE_STALE`), counts a forwarded receipt by its original date, and its scan points out an email that changes a store's terms.

Then 5 more runs each, same model and prompt:

| | Plain agent | Clawback |
|---|---|---|
| Lamp: Jan 10, listed once | 5 / 5 | 5 / 5 |
| Lamp shade: Jan 6 | 3 / 5 | **5 / 5** |
| Runs that set reminders | 0 / 5 | **5 / 5** |

The honest read: the model on its own handles a simple two-email policy change, so the stale date wasn't where the plain agent slipped. It slipped by applying the update to the newer order it doesn't cover (once) and by leaving that order out (once). And in all 5 Clawback runs the agent read the scan's note and quoted the newer email from the start, so the stale check never had to fire. It's the backstop for a run that quotes the old receipt anyway, and `npm test` covers it.

### What readers found after I posted

The comments turned into a test plan. Each question came from a reader, and each answer is a release with a test, live on [ClawHub](https://clawhub.ai/ritamgit-alt/skills/clawback-deadlines).

| The question | What I found | What shipped |
|---|---|---|
| The quoted words are real but old: a forwarded receipt, or a policy a later email overrides? (Abdullah) | A real gap | **1.1.0:** a quote that a newer email from the store replaced is refused; a forward counts by its original date |
| A shipping email that only says "Return by January 10"? (Abdullah) | It slipped through: no "policy" wording | **1.1.1:** "return by" plus a date counts |
| When the newer date wins, does the user hear that it moved? (Abdullah) | No: the reply said so in 0 of 5 runs (the plain agent, 3 of 5) | **1.2.0:** the deadline's why quotes the email it replaces. Then 2 of 3 replies said so |
| Hard rule, or a prompt instruction? (Abdullah) | The third run copied the item line, which didn't have the note | **1.2.1:** "⚠️ date moved" is in the CLI's own item line and Telegram reminder, written with no model |
| A date that moves twice? (Abdullah) | One note, no stacking, but the first date was gone | **1.2.2:** the why keeps the whole trail |
| The store's policy page changes after you buy? (Debashish) | It saved the day it read the page, but never showed it | **1.2.3:** the why says "read Sun, Dec 27", and tracked items keep the words they were added under |
| A vague "we've extended returns" email that doesn't name your order? (Abdullah) | It would take the later date on trust | **1.2.4:** the earlier date holds, and the agent asks you whether the email covers your order |
| Two policy emails that contradict each other, and a receipt with no window? (learngloop) | It took the newer, later date without asking, and if both were sent at the same moment, whichever one the agent quoted | **1.3.2:** if the newer one gives a later date, the earlier date holds and it asks. If neither is newer, it won't pick: you do |

One held without a change: a date that moves *later* (Jan 10 out to Jan 25), from an email that names the order, reads the same way.

![Real Clawback CLI output in three steps. 1: the agent quotes a lamp receipt that says returns until Jan 31, and the CLI refuses it as EVIDENCE_STALE because a later store email talks about returns. 2: it quotes the newer email, and the item is added with "14 days left (by Sun, Jan 10), date moved from Jan 31 by a later email", and a why line that quotes both emails. 3: on Jan 10 the reminder job, with no model, says "Last day to return it" with the same date-moved note](https://raw.githubusercontent.com/ritamgit-alt/clawback/main/docs/date-moved.png)

## Track

**All I Want for Clawmas.** It removes a recurring, everyday money headache that peaks right after the holidays, which is when people actually need it.

- **Practical:** on a realistic December inbox it found $1,116.98 recoverable, once I told it the one store policy it didn't know.
- **Time saved:** one message replaces reading every email, working out 10 deadlines and making 22 calendar entries ([what it saves you](#what-it-saves-you)).
- **Easy to adopt:** try it with one `npx` command and no API key. Then `./setup.sh`, and send it receipt photos and order emails on Telegram, or import your Gmail or Apple Mail export.

## Setup

Repo: https://github.com/ritamgit-alt/clawback (MIT)

The skill alone is also on ClawHub: `openclaw skills install @ritamgit-alt/clawback-deadlines`, then start with "use the clawback skill…". For the dedicated agent, which uses it on every message, run `./setup.sh` from the repo.

No login or API key is needed to try it: `npx github:ritamgit-alt/clawback` (nothing to install) or, in a clone, `npm test` and `demo/cli-walkthrough.sh` run the whole flow on the fictional inbox with no model. With OpenClaw and any model provider, `demo/live-demo.sh` runs it with the real agent.

```bash
git clone https://github.com/ritamgit-alt/clawback && cd clawback
./setup.sh                    # creates the clawback agent + installs the skill
./setup.sh --bind telegram    # optional: route your Telegram bot to it
npm test                      # 49 tests, no dependencies
demo/cli-walkthrough.sh       # the whole flow without a model
demo/live-demo.sh             # the whole story with the real agent (fictional data)
```

Works with any model provider OpenClaw supports. Built and tested end to end on OpenClaw 2026.12.16 with Google Gemini (Flash-Lite). A stronger tool-calling model makes the conversation smoother.

**On your own inbox:** the demo emails are plain text, but real ones aren't, so Clawback decodes email the way mail clients write it: multipart MIME, base64, quoted-printable, HTML-only receipts, Windows-1252 and emoji subjects. Download a few emails from Gmail (*Download message*), or export a whole mailbox with Google Takeout or Apple Mail and say "import my mailbox at …": `import` streams the `.mbox`, keeps the last 120 days and hands them to the sweep. The tests cover each of those formats ([how to use it on your inbox](https://github.com/ritamgit-alt/clawback#use-it-on-your-own-inbox)).

**Then I ran it on my own inbox.** Five real emails: two subscription trials and three store emails. It caught both trials, and it found five bugs the made-up emails never had. It read `€ 24,99` as 2,499. A trial deadline sat at character 1,279, past the excerpt the agent reads. It took a "your refund is on the way" email for a return. It missed order numbers and day-first dates like `17.12.2026`. And a ledger of euro items totalled in dollars. All five are fixed in 1.3.1, with made-up look-alike emails in the tests. My real ones stay on my laptop.

**Privacy and limits:**
- Your ledger, the policies you teach it and any imported emails stay in `~/.clawback` on your machine.
- The model provider you choose sees the excerpts from a sweep and what you send the agent. Reminders and the digest run without the model, so they send it nothing.
- It drafts and reminds. It never emails a store, logs in anywhere or cancels anything.
- There's no live Gmail connection: you export, forward or send a photo. Spotting money-back emails relies on English wording.

## Agent Session

This is the real OpenClaw session behind the video: the `clawback` agent on Telegram, running `gemini-flash-lite-latest` in Code Mode on OpenClaw 2026.12.16. It's exported from OpenClaw's own transcript. I removed my Telegram ID, my home-folder paths, the raw image data and OpenClaw's internal bookkeeping. The messages, tool calls and tool results are exactly as they happened.

{% agent_session clawback-on-telegram-an-openclaw-agent-sweeps-an-inbox-reads-a-receipt-and-claws-back-1599-lhfvtp %}

Things to look for:
- **The first turn:** it loads its skill, runs `scan`, then adds every item in one CLI call. The CLI's answer ends with `NEEDS INPUT [POLICY_UNKNOWN]` for Quillfeather, so the reply asks instead of guessing.
- **After "Quillfeather gives 45 days":** `policy-set --source user --user-said "…"` saves my exact words as the source.
- **The photo:** `view_image` on the receipt, then `add` with the merchant's holiday-return wording as evidence.
- **The `[clawback cb-7df763 T-0]` message:** that's the reminder automation's own output, posted into the chat with no model turn. That's why "Yes, draft…" right after it works.

## Disclosure

- I built Clawback with help from an AI coding assistant (Claude Code). I tested it on my own OpenClaw gateway, and I recorded the demo and the voiceover myself.
- The model I used to test it: Google Gemini (Flash-Lite), through OpenClaw's bundled google provider.
- No third-party code: the CLI has no dependencies. You only need whichever model you choose.
- All merchants, orders and emails in the demo are fictional. The free-trial story at the top is mine.
