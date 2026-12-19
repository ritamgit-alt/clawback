# Demo video script (about 2 minutes)

Judges want a short video on mock data. Record the terminal (or Telegram on your phone) at a large font size.

**Before recording**
```bash
./setup.sh --bind telegram          # or skip --bind and use the terminal only
openclaw gateway start
```
Use a strong tool-calling model for the recording: set `agents.entries.clawback.model` to one you
have quota for. Gemini Flash-Lite works but is the least steady. Do a full dry run first:
`demo/live-demo.sh --auto`, then `demo/live-demo.sh --cleanup`.

**Recording:** run `demo/live-demo.sh`, start the screen recording (macOS: Cmd+Shift+5) when it says
Ready, and press Enter for each scene. It opens the receipt photo and the dashboard by itself. Use a
large terminal font. If you connected Telegram, keep your phone in shot for scene 5.

| Time | Show | Say |
|---|---|---|
| 0:00 | The `demo/inbox` folder, 11 emails | "Every January, money leaks out through deadlines buried in emails. This is a fake December inbox." (Better: say what actually happened to you.) |
| 0:10 | Send: *"I exported my December emails to ./inbox — sweep them for anything I could still get money back on."* | "Clawback is an OpenClaw agent with one skill." |
| 0:20 | The agent's reply: digest + the Quillfeather question | "$876 recoverable. A trial renews tomorrow, a refund is overdue, and it spotted a $50 price drop from a sale email. It *didn't* guess Quillfeather's return policy. It asked." |
| 0:45 | Reply: *"Quillfeather gives 45 days for returns."* → item added, $1,116.98 | "It remembers that policy from now on." |
| 0:55 | The receipt photo opens; send it | "Or just snap a receipt. It reads the photo and uses the store's holiday return window." |
| 1:00 | Scene 4: the reminder jobs it scheduled | "It scheduled its own reminders as OpenClaw automations: 7 days, 2 days, and the morning of." |
| 1:10 | Scene 5: today's reminder fires (and lands on your phone if Telegram is connected) | "This is what the morning of a deadline looks like. No model runs for this: OpenClaw runs the script and posts the result." |
| 1:20 | Reply *"yes, draft it"* → cancellation email | "It drafts, I send. It never touches my accounts." |
| 1:35 | *"Done, I cancelled Glimmerstream."* → "$15.99 clawed back" | "Closing an item cancels its pending reminders." |
| 1:45 | The dashboard HTML | "And it keeps score." |
| 1:55 | Repo URL | "Repo and setup in the post." |
