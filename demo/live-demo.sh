#!/usr/bin/env bash
# The whole Clawback story in one command, with the real OpenClaw agent and fictional data, paced for
# a screen recording. Press Enter between scenes (or pass --auto).
#
#   demo/live-demo.sh            run it (start recording when it says Ready)
#   demo/live-demo.sh --auto     run without pauses
#   demo/live-demo.sh --phone    do the receipt and the replies from Telegram on your phone instead
#   demo/live-demo.sh --cleanup  remove the demo data, its reminder jobs and the pinned demo date
#
# Needs: ./setup.sh done, the gateway running, and a model with quota for the clawback agent.
# The demo uses its own ledger (~/.clawback-demo) and pins "today" to Dec 27, 2026, so your real
# ledger is untouched. --cleanup puts the config back.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
OC="${OPENCLAW_BIN:-openclaw}"
WS="${CLAWBACK_WORKSPACE:-$HOME/.openclaw/workspace-clawback}"
DEMO_HOME="${CLAWBACK_DEMO_HOME:-$HOME/.clawback-demo}"
TODAY=2026-12-27
SESSION="clawback-demo-$(date +%s)"
AUTO=0
PHONE=0
case "${1:-}" in
  --auto) AUTO=1 ;;
  --phone) PHONE=1 ;;
  --cleanup) CLEANUP=1 ;;
  "") ;;
  *) echo "Usage: $0 [--auto|--phone|--cleanup]"; exit 2 ;;
esac

cb() { CLAWBACK_HOME="$DEMO_HOME" CLAWBACK_TODAY="$TODAY" node "$REPO/skills/clawback/scripts/clawback.mjs" "$@"; }
B=$'\033[1m'; D=$'\033[2m'; C=$'\033[36m'; Y=$'\033[33m'; R=$'\033[0m'

# Reminder jobs that belong to the demo ledger, as "id<TAB>name" lines.
demo_jobs() {
  "$OC" automations list --json 2>/dev/null | DEMO_HOME="$DEMO_HOME" node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const j = JSON.parse(s.slice(s.indexOf("{")));
      for (const x of j.jobs ?? j)
        if (/^clawback /.test(x.name) && x.payload?.env?.CLAWBACK_HOME === process.env.DEMO_HOME) console.log(`${x.id}\t${x.name}\t${x.schedule?.at ?? x.schedule?.expr ?? ""}`);
    });'
}

if [ "${CLEANUP:-0}" = 1 ]; then
  demo_jobs | cut -f1 | while read -r id; do "$OC" automations remove "$id" >/dev/null && echo "removed job $id"; done
  "$OC" config unset skills.entries.clawback.env.CLAWBACK_TODAY >/dev/null 2>&1 || true
  "$OC" config set skills.entries.clawback.env.CLAWBACK_HOME "$HOME/.clawback" >/dev/null
  rm -rf "$DEMO_HOME" "$WS/inbox" "$WS/receipt.png"
  echo "Demo cleaned up. Clawback is back on your real ledger (~/.clawback)."
  exit 0
fi

pause() { [ "$AUTO" = 1 ] && sleep 1 || read -r -p "${D}(Enter for the next scene)${R}" _; }
# In --phone mode a scene happens on Telegram: show what to send, wait until it's done.
phone() { printf '%s📱 On your phone, send the Clawback bot:%s %s\n' "$C" "$R" "$1"; read -r -p "${D}(Enter when it has replied)${R}" _; }
scene() { printf '\n%s━━ %s%s\n' "$B" "$*" "$R"; }
# Types the user's message out, sends it to the clawback agent, prints the reply.
say() {
  printf '%sYou ›%s ' "$C" "$R"
  local i; for ((i = 0; i < ${#1}; i++)); do printf '%s' "${1:i:1}"; sleep 0.012; done; printf '\n'
  printf '%s🦞 thinking…%s' "$D" "$R"
  local out; out="$("$OC" agent --agent clawback --session-id "$SESSION" --message "$1" 2>&1)" || true
  printf '\r\033[K%s🦞 Clawback ›%s\n%s\n' "$Y" "$R" "$out"
}

echo "${B}Preparing the demo…${R}"
rm -rf "$DEMO_HOME"; mkdir -p "$DEMO_HOME"
"$OC" config set skills.entries.clawback.env.CLAWBACK_HOME "$DEMO_HOME" >/dev/null
"$OC" config set skills.entries.clawback.env.CLAWBACK_TODAY "$TODAY" >/dev/null
rm -rf "$WS/inbox"; cp -R "$REPO/demo/inbox" "$WS/inbox"
cp "$REPO/demo/receipts/parcelwick-receipt.png" "$WS/receipt.png"
echo "Ready. Start recording, then press Enter."; pause

scene "A fictional December inbox: $(ls "$WS/inbox" | wc -l | tr -d ' ') emails"
ls "$WS/inbox"; pause

scene "1. Sweep it"
say "I exported my December emails to ./inbox. Can you sweep them for anything I could still get money back on?"; pause

scene "2. It asked instead of guessing a store policy, so answer"
say "Quillfeather gives 45 days for returns."; pause

scene "3. Snap a receipt"
[ "$(uname)" = Darwin ] && open "$REPO/demo/receipts/parcelwick-receipt.png" || true
if [ "$PHONE" = 1 ]; then phone "a photo of demo/receipts/parcelwick-receipt.png, with \"Just bought this\""
else say "Just bought this, photo of the receipt: receipt.png"; pause; fi

scene "4. The reminders it scheduled for itself (OpenClaw automations)"
demo_jobs | sort -t$'\t' -k3 | awk -F'\t' '{ printf "  %-28s %s\n", $2, $3 }'
echo "${D}Each one is a command job: OpenClaw runs the Clawback CLI on time and posts the result. No model, no tokens.${R}"; pause

scene "5. Fast-forward to the morning of Dec 27: fire today's reminder"
GID="$(cb list --json | node -e 'const a = JSON.parse(require("fs").readFileSync(0)); console.log((a.find((i) => i.merchant === "Glimmerstream") ?? {}).id ?? "")')"
JOB="$(demo_jobs | awk -F'\t' -v n="clawback $GID T-0" '$2 == n { print $1; exit }')"
if [ -n "$JOB" ]; then
  # A run whose chat delivery fails exits non-zero; the output still shows what it would have sent.
  { "$OC" automations run "$JOB" --wait 2>/dev/null || true; } | node -e '
    let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const r = JSON.parse(s.slice(s.indexOf("{"))).run ?? {};
      console.log(`📱 ${r.summary ?? "(no output)"}`);
      console.log(`\x1b[2m   ran in ${r.durationMs} ms · ${r.deliveryStatus === "delivered" ? "delivered to your chat" : "not delivered: no chat channel connected"}\x1b[0m`);
    });'
else
  echo "(No T-0 reminder found for Glimmerstream: did the sweep schedule reminders?)"
fi
pause

scene "6. Reply to the reminder"
if [ "$PHONE" = 1 ]; then phone "Yes, draft the Glimmerstream cancellation."; else say "Yes, draft the Glimmerstream cancellation."; pause; fi

scene "7. Close the loop"
if [ "$PHONE" = 1 ]; then phone "Done, I cancelled Glimmerstream."; else say "Done, I cancelled Glimmerstream."; pause; fi

scene "8. The scoreboard"
cb stats
cb dashboard --out "$DEMO_HOME/dashboard.html" >/dev/null && [ "$(uname)" = Darwin ] && open "$DEMO_HOME/dashboard.html" || true
pause

printf '\n%s🦞 Clawback: github.com/ritamgit-alt/clawback%s\n' "$B" "$R"
echo "${D}When you're done: $0 --cleanup${R}"
