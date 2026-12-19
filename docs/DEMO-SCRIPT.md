# Demo video script (about 2 minutes)

Judges want a short video on mock data. Record the terminal (or Telegram on your phone) at a large font size.

**Before recording**
```bash
./setup.sh --bind telegram          # or skip --bind and use the CLI
cp -R demo/inbox ~/.openclaw/workspace-clawback/inbox
openclaw config set skills.entries.clawback.env.CLAWBACK_TODAY 2026-12-27
openclaw config set skills.entries.clawback.env.CLAWBACK_HOME ~/.clawback-demo
openclaw gateway start
```
Use a reliable tool-calling model for the recording. Free-tier Gemini hit its rate limits during
testing, so set `agents.entries.clawback.model` to whatever you have quota for.

| Time | Show | Say |
|---|---|---|
| 0:00 | The `demo/inbox` folder, 11 emails | "Every January I lose money to deadlines buried in emails. This is a fake December inbox." |
| 0:10 | Send: *"I exported my December emails to ./inbox — sweep them for anything I could still get money back on."* | "Clawback is an OpenClaw agent with one skill." |
| 0:20 | The agent's reply: digest + the Quillfeather question | "$876 recoverable. A trial renews tomorrow, a refund is overdue, and it spotted a $50 price drop from a sale email. It *didn't* guess Quillfeather's return policy. It asked." |
| 0:45 | Reply: *"Quillfeather gives 45 days."* → item added, $1,116.98 | "It remembers that policy from now on." |
| 1:00 | `openclaw automations list` showing the clawback jobs | "It scheduled its own reminders as OpenClaw automations: 7 days, 2 days, and the morning of." |
| 1:10 | `openclaw automations run <glimmerstream T-0 job>`, then the message arriving | "This is what the morning of a deadline looks like. No model runs for this: OpenClaw runs the script and posts the result." |
| 1:20 | Reply *"yes, draft it"* → cancellation email | "It drafts, I send. It never touches my accounts." |
| 1:35 | *"Done, cancelled it"* → "✅ $15.99 clawed back… (reminders cancelled)" | "Closing an item cancels its pending reminders." |
| 1:45 | The dashboard HTML | "And it keeps score." |
| 1:55 | Repo URL | "Repo and setup in the post." |
