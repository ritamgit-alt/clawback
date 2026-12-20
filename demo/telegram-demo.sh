#!/usr/bin/env bash
# The demo on Telegram: you chat with your Clawback bot (docs/VIDEO.md has the 5 messages), and this terminal
# shows what happens behind the scenes: OpenClaw's trace of the agent, each Clawback CLI call and its
# answer, then the reminder jobs, today's reminder firing into Telegram, and the scoreboard.
#
#   demo/telegram-demo.sh [timeline.txt]   set up the demo data and start the live view
#   demo/telegram-demo.sh --cleanup        put everything back
#
# Needs: ./setup.sh done, the Telegram channel connected and bound to the clawback agent, the gateway
# running. Uses its own ledger (~/.clawback-demo) and pins "today" to Dec 27, 2026, like live-demo.sh.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
OC="${OPENCLAW_BIN:-openclaw}"
WS="${CLAWBACK_WORKSPACE:-$HOME/.openclaw/workspace-clawback}"
DEMO_HOME="${CLAWBACK_DEMO_HOME:-$HOME/.clawback-demo}"
REAL_CLI="$WS/skills/clawback/scripts/clawback.mjs"

if [ "${1:-}" = --cleanup ]; then
  "$REPO/demo/live-demo.sh" --cleanup
  "$OC" config set skills.entries.clawback.env.CLAWBACK_CLI "$REAL_CLI" >/dev/null
  "$OC" config unset skills.entries.clawback.env.CLAWBACK_REAL_CLI >/dev/null 2>&1 || true
  "$OC" config unset skills.entries.clawback.env.CLAWBACK_TRACE >/dev/null 2>&1 || true
  echo "The bot uses the real Clawback CLI again."
  exit 0
fi

echo "Preparing the demo…"
"$REPO/demo/live-demo.sh" --cleanup >/dev/null   # old demo data and reminder jobs
rm -rf "$DEMO_HOME"; mkdir -p "$DEMO_HOME"
cp "$REPO/demo/trace-cli.mjs" "$DEMO_HOME/trace-cli.mjs"
"$OC" config set skills.entries.clawback.env.CLAWBACK_HOME "$DEMO_HOME" >/dev/null
"$OC" config set skills.entries.clawback.env.CLAWBACK_TODAY 2026-12-27 >/dev/null
"$OC" config set skills.entries.clawback.env.CLAWBACK_REAL_CLI "$REAL_CLI" >/dev/null
"$OC" config set skills.entries.clawback.env.CLAWBACK_TRACE "$DEMO_HOME/trace.jsonl" >/dev/null
"$OC" config set skills.entries.clawback.env.CLAWBACK_CLI "$DEMO_HOME/trace-cli.mjs" >/dev/null
rm -rf "$WS/inbox"; cp -R "$REPO/demo/inbox" "$WS/inbox"
sleep 4   # let the gateway pick up the new settings

DEMO_HOME="$DEMO_HOME" WS="$WS" CLAWBACK_REAL_CLI="$REAL_CLI" CLAWBACK_HOME="$DEMO_HOME" CLAWBACK_TODAY=2026-12-27 \
  CB_TIMELINE="${1:-}" OPENCLAW_BIN="$OC" exec node "$REPO/demo/behind-the-scenes.mjs"
