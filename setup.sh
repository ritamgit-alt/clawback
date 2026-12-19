#!/usr/bin/env bash
# Installs Clawback into your OpenClaw:
#   1. a dedicated "clawback" agent with its own workspace and persona (AGENTS.md, SOUL.md, IDENTITY.md)
#   2. the clawback skill, installed into that agent's workspace and allowlisted as its only skill
#   3. optionally, a channel binding (e.g. Telegram) so you can forward receipts from your phone
#
# Usage: ./setup.sh [--bind telegram] [--model provider/model]
set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
OC="${OPENCLAW_BIN:-openclaw}"
WS="${CLAWBACK_WORKSPACE:-$HOME/.openclaw/workspace-clawback}"
BIND=()
MODEL=()
while [ $# -gt 0 ]; do
  case "$1" in
    --bind) BIND=(--bind "$2"); shift 2 ;;
    --model) MODEL=(--model "$2"); shift 2 ;;
    *) echo "Unknown option: $1"; exit 2 ;;
  esac
done

command -v "$OC" >/dev/null || { echo "OpenClaw isn't installed. See https://docs.openclaw.ai/install"; exit 1; }
command -v node >/dev/null || { echo "Node is required."; exit 1; }

echo "🦞 Creating the clawback agent in $WS"
mkdir -p "$WS"
if "$OC" agents list 2>/dev/null | grep -qw clawback; then
  echo "   (agent already exists, keeping it)"
else
  "$OC" agents add clawback --workspace "$WS" --non-interactive ${BIND[@]+"${BIND[@]}"} ${MODEL[@]+"${MODEL[@]}"}
fi
cp "$REPO/agent/AGENTS.md" "$REPO/agent/SOUL.md" "$REPO/agent/IDENTITY.md" "$WS/"
rm -f "$WS/BOOTSTRAP.md" # Clawback needs no first-run interview

echo "🦞 Installing the skill"
"$OC" skills install "$REPO/skills/clawback" --as clawback --agent clawback --force
"$OC" config set agents.entries.clawback.skills '["clawback"]'
# Reminder jobs the skill schedules belong to this agent.
"$OC" config set skills.entries.clawback.env.CLAWBACK_AGENT clawback
# The script's absolute path, so the model never has to work it out.
CLI="$WS/skills/clawback/scripts/clawback.mjs"
[ -f "$CLI" ] || CLI="$REPO/skills/clawback/scripts/clawback.mjs"
"$OC" config set skills.entries.clawback.env.CLAWBACK_CLI "$CLI"

echo
echo "Done. Try it:"
echo "  $OC agent --agent clawback --message \"What's due this week?\""
echo
echo "Turn on the daily 9am digest (needs the gateway running):"
echo "  $OC agent --agent clawback --message \"Set up my daily digest for 9am\""
echo
echo "Try the demo inbox:"
echo "  cp -R \"$REPO/demo/inbox\" \"$WS/inbox\""
echo "  $OC agent --agent clawback --message \"Sweep ./inbox for anything I can still get money back on\""
