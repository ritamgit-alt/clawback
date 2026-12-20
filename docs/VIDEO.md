# The demo video

The video ([YouTube](https://youtu.be/tjyK5agm8tM)) is one real take, about 2¾ minutes. On the left, I chat with my Clawback bot in Telegram. On the
right, `demo/telegram-demo.sh` shows what happens behind the scenes while it answers:
- every call the agent makes to the Clawback CLI, and what the CLI said back
- the reminder jobs the agent scheduled
- the reminder for today, fired and delivered to Telegram
- the scoreboard

Nothing in the chat is scripted or mocked. The data is fictional (`demo/inbox`, `demo/receipts`).
"Today" is pinned to Dec 27, 2026. Slow stretches, where the model is thinking, are sped up and
labelled "» sped up" on screen. The voiceover was recorded separately and laid over the screen recording.

## What happened in that take

| Telegram message | What the agent did (from the right-hand pane) |
|---|---|
| "I exported my December emails to ./inbox. Can you sweep them…?" | `scan`: 11 emails, 9 candidates, 2 ignored as noise. `add`: each deadline with its `why:`. Quillfeather was refused with `POLICY_UNKNOWN`. `schedule --all`, then `digest`: **$876.98** recoverable, ending with a question about Quillfeather |
| "Quillfeather gives 45 days for returns." | `policy-set … --source user --user-said "…"`, then `add`: the coat, by Wed, Feb 3. **$1,116.98** |
| A photo of `demo/receipts/parcelwick-receipt.png`, captioned "Just bought this" | Read the photo, added the jacket and the socks with Parcelwick's holiday window (Jan 15). **$1,259.98** |
| *(no message)* | The view lists the reminder automations, then runs the Dec 27 one with `openclaw automations run`. It ran in 401 ms and the reminder arrived in Telegram |
| "Yes, draft the Glimmerstream cancellation." | `draft`: the cancellation email, ready to send |
| "Done, I cancelled Glimmerstream." | `done`: **$15.99 clawed back**, 1 pending reminder cancelled. `stats`: $1,243.99 still recoverable |

The video ends with the dashboard (`clawback dashboard`) and the eval results from the README.

## Record it yourself

Needs `./setup.sh --bind telegram`, the gateway running, and a model with quota. One take uses
roughly 40 model requests.

```bash
demo/telegram-demo.sh            # sets up the demo ledger and opens the live view
# …send the 5 messages below to your bot, waiting for each reply…
demo/telegram-demo.sh --cleanup  # back to your real ledger; removes every demo reminder job
```

1. `I exported my December emails to ./inbox. Can you sweep them for anything I could still get money back on?`
2. `Quillfeather gives 45 days for returns.`
3. A photo of `demo/receipts/parcelwick-receipt.png` with the caption `Just bought this`
4. Once the reminder has landed: `Yes, draft the Glimmerstream cancellation.`
5. `Done, I cancelled Glimmerstream.`

Always run `--cleanup` afterwards. The demo schedules real OpenClaw jobs for real dates, and they
would message you later.

How it works: while the demo runs, the skill's `CLAWBACK_CLI` points at `demo/trace-cli.mjs`. This
wrapper runs the real CLI and appends each call to a trace file. `demo/behind-the-scenes.mjs` follows
that file and OpenClaw's session trace (`openclaw sessions tail`). Set `CB_MODEL="…"` to print the
model's name on each new message.

No Telegram? `demo/live-demo.sh` runs the same story in the terminal alone, against the real agent.
`demo/cli-walkthrough.sh` runs it with no model at all.
