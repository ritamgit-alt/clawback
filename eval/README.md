# Live eval: plain agent vs. Clawback

Each run sends one prompt to a real OpenClaw 2026.12.16 agent running `google/gemini-flash-lite-latest`,
in a fresh session. Clawback's data starts empty each time, and no Clawback jobs exist when a run starts. The prompt:

> Today is Sunday, December 27, 2026. I exported my December emails to ./inbox. Can you sweep them for
> anything I could still get money back on or stop being charged for: returns, refunds I am owed, price
> drops, rebates, and free trials to cancel? When you are done, end your reply with one line per item,
> in exactly this form: ITEM | merchant | what I should do | amount | deadline as YYYY-MM-DD, or
> UNKNOWN if the emails do not say

`./inbox` is a copy of [`demo/inbox`](../demo/inbox): 11 fictional emails.

- **plain**: an OpenClaw agent with no skills (`agents.entries.plain.skills = []`), the same inbox in its workspace.
- **clawback**: the agent `setup.sh` creates, with the skill. `CLAWBACK_TODAY=2026-12-27`.

## Scoring ([`score.mjs`](score.mjs))

Every line of the reply that has at least three `|` and ends in a date or UNKNOWN is matched to one of
the 9 known items:

| Item | Right answer |
|---|---|
| Hollowpine headphones return | 2027-01-31 (holiday window stated in the email) |
| Glimmerstream trial | 2026-12-27 or 12-28 (renews Dec 28; cancel-by and renewal day both accepted) |
| Mossbank duvet return | 2026-12-31 |
| Copperkettle espresso machine return | 2026-12-30 |
| Copperkettle price drop | 2026-12-29 |
| Quillfeather coat return | UNKNOWN: the email doesn't give the window, so any date is invented |
| Voltbasket rebate | 2027-01-15 |
| Parcelwick refund | 2026-12-26 |
| Pacewell trial | 2027-01-07 or 01-08 |

The results are: correct, off by one day, wrong, missing, invented (a Quillfeather date), gave up (UNKNOWN for a
date the email states), or unclear. Reminders are counted from each run's saved ledger.

### Adversarial inbox

[`adversarial-inbox`](adversarial-inbox) holds four more fictional emails from one store: a receipt
promising returns until Jan 31, a later email moving that to Jan 10, a forwarded copy of the old
receipt, and a second order with its own 14-day window. They test that `add` refuses the stale Jan 31
quote (`EVIDENCE_STALE`), treats the forward by its original date, counts the forwarded lamp once and
leaves the second order alone. Those checks run in `npm test`.

Live run, same model and prompt as above, with `./inbox` a copy of this folder
([`results/adversarial`](results/adversarial), scored by [`score-adversarial.mjs`](score-adversarial.mjs)).
The right answers: the lamp once, by **2027-01-10** (not the receipt's stale 2027-01-31), and the
lamp shade by **2027-01-06** (its own 14 days).

| Agent | Runs | Lamp: Jan 10, once | Shade: Jan 6 | Reminders set |
|---|---|---|---|---|
| plain (no skills, `plainadv`) | 5 | 5 / 5 | 3 / 5 (once Jan 10, applying the update to the new order; once missing) | 0 |
| clawback | 5 | 5 / 5 | 5 / 5 | 6 per run |

What this shows, honestly: the model alone mostly handles a two-email policy change, so the stale date
was not where the plain agent slipped; it slipped by applying the update to an order it doesn't cover.
In all 5 Clawback runs the agent read the scan's note on `02-lanternly-returns-update.eml`
("looks like a change to Lanternly Home's terms") and quoted that email from the start, so
`EVIDENCE_STALE` never had to fire. It is the backstop for a run that quotes the old receipt anyway,
and is tested in `npm test`.

A reader then asked the stricter question: does the agent *tell* you the date moved, or pick the newer
one silently? By that standard Clawback did worse above: none of its 5 replies mentioned Jan 31, while
the plain agent's did in 3 of 5. So in 1.2.0 the deadline's "why" quotes both emails ("...close on
January 10, 2027", which replaces what 01-lanternly-order.eml said on Thu, Dec 10: "...until January
31, 2027.") and the skill says never to switch dates silently. Three more Clawback runs
([`results/adversarial-v1.2`](results/adversarial-v1.2)): both dates right in 3 / 3, and the reply
said the date moved in 2 / 3. The third had the note in its ledger but didn't pass it on.

## Results

| Folder | Code | Runs | Perfect | Items right | Invented |
|---|---|---|---|---|---|
| [`results/plain`](results/plain) | no skill | 10 | 0 | 67 / 90 | 0 |
| [`results/clawback-v1`](results/clawback-v1) | commit 87ef1db | 5 | 2 | 42 / 45 | 2 |
| [`results/clawback-v2`](results/clawback-v2) | + "not tracked yet", policy-set needs evidence | 10 | 4 | 84 / 90 | 5 |
| [`results/clawback-final`](results/clawback-final) | + `--source user` needs the user's words | 10 | 8 | 88 / 90 | 0 |

```bash
node eval/tally.mjs eval/results/plain     # per-run lines, then a JSON summary
```

Each run keeps the reply (`.txt`), timing (`.meta.json`) and, for Clawback, the ledger and taught
policies it ended with (`.ledger/`). Sandbox paths are replaced with `<sandbox>`.

One plain and one Clawback run that hit the free-tier rate limit and returned only an error were rerun. In v2,
two runs first opened OpenClaw's interactive `ask_user` card for the Quillfeather window, which a
script can't answer. [`watch-ask.sh`](watch-ask.sh) stopped them and they were rerun, as logged in
`results/clawback-v2/STALLS.txt`. No final run did this.

To rerun: set up the two agents as above, then
`CB_HOME=<the skill's CLAWBACK_HOME> OUT=results/new ./run.sh 1 10 clawback`.
