# Recording the demo video (about 2½ minutes)

## Before you record (10 minutes)

1. **Screen layout:** the terminal on the left two thirds, **Telegram Desktop** (or web.telegram.org)
   on the right third, with your chat with the Clawback bot open. Drag
   `demo/receipts/parcelwick-receipt.png` onto your desktop so you can drop it into the chat.
2. **Terminal:** font size 18 or larger, a dark theme, and a clean window (`clear`).
3. **Quiet the Mac:** turn on Do Not Disturb, and hide any bookmarks, tabs or notifications that show
   anything personal.
4. **Gateway running:** `openclaw gateway status` should say it's running.
5. **Save the free quota for the take:** the free Gemini plan allows a limited number of requests a
   day, and one take uses about 40 of them. Don't chat with the bot much beforehand, and if a reply
   says "rate limiting", wait until the time it gives.
6. **Recorder:** press ⌘⇧5, choose "Record Entire Screen", then under Options pick your microphone.
7. Run `demo/live-demo.sh --phone` and wait for **"Ready. Start recording, then press Enter."**

Each scene waits for Enter, so pause and talk as long as you like. The lines below are a guide:
say them in your own words.

## Scenes

| # | On screen | Say (roughly) | ~sec |
|---|---|---|---|
| 0 | Start recording, terminal shows "Ready" | "Last month I forgot to cancel two free trials, Bolt Food and Revolut, and lost 12 euros before I noticed. Deadlines like that are buried in emails, and nobody tracks them. So I built Clawback, an OpenClaw agent that does." | 15 |
| 1 | Press Enter: the 11-email inbox | "This is a fictional December inbox: orders, trials, a rebate, a refund, plus newsletters that don't matter." | 8 |
| 2 | Enter: **sweep** | "I ask it to sweep the inbox. The model reads the emails, but the dates come from a small deterministic CLI: it works out each deadline from the store's policy, and it rejects any window the email doesn't actually state." *(Wait for the reply, then point at the total and the question at the end.)* "$876.98 recoverable, and look at the end: it doesn't know Quillfeather's return policy, so it asks me instead of guessing." | 35 |
| 3 | Enter: answer **"Quillfeather gives 45 days"** | "I tell it, and it remembers that policy, quoting my words." | 10 |
| 4 | Terminal says 📱: drop the receipt photo into the Telegram chat with "Just bought this" | "On my phone I just send a photo of a receipt. It reads it and adds the deadline." | 20 |
| 5 | Enter: **the reminders** list | "It scheduled its own reminders as OpenClaw command automations: 7 days before, 2 days before, and the morning of. They run the CLI directly: no model, no tokens." | 12 |
| 6 | Enter: **fire today's reminder** | "Fast-forward to the morning of the 27th. The reminder fires in milliseconds, and here it is on my phone." *(Point at the Telegram window: the Glimmerstream reminder arrives there.)* | 10 |
| 7 | 📱: **reply to that reminder** with **"Yes, draft the Glimmerstream cancellation."** | "I reply, and the cancellation email is already written." | 12 |
| 8 | 📱: send **"Done, I cancelled Glimmerstream."** | "Done. It cancels the remaining reminders and moves the money to *clawed back*." | 8 |
| 9 | Enter: **scoreboard**; the dashboard opens | "Clawed back, still recoverable, lost." | 8 |
| 10 | Switch to the README's **Live eval** table on GitHub | "I tested it against a plain OpenClaw agent: same model, same inbox, 10 runs each. The plain agent missed the $349 return every time and set no reminders. Clawback got 8 of 10 runs perfect, and invented zero deadlines." | 15 |
| 11 | The repo URL | "It's open source: github.com/ritamgit-alt/clawback." Stop recording. | 5 |

## After recording

1. Trim the start and end in QuickTime (⌘T), then save.
2. Upload it to YouTube as **Unlisted**, titled "Clawback: an OpenClaw agent that gets your money back
   before the deadline".
3. Paste the link where `docs/POST.md` says `{% embed https://youtu.be/... %}`.
4. Run `demo/live-demo.sh --cleanup` to remove the demo data and its reminders.

If a reply comes out wrong or slow, press Ctrl-C, run `demo/live-demo.sh --cleanup`, and start again.
Nothing from a failed take carries over.
