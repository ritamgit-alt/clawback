#!/usr/bin/env bash
# Runs the Clawback engine by hand on the fictional demo inbox: no OpenClaw, no model.
# In real use the agent produces items.json itself from the emails; this file is what it extracts.
set -u
cd "$(dirname "$0")/.."
export CLAWBACK_HOME="${CLAWBACK_HOME:-$(mktemp -d)}" CLAWBACK_TODAY="${CLAWBACK_TODAY:-2026-12-27}"
cb() { node skills/clawback/scripts/clawback.mjs "$@"; }
step() { printf '\n\033[1m▶ %s\033[0m\n' "$*"; }

step "scan demo/inbox (pre-filter)"; cb scan demo/inbox | node -e 'const d=JSON.parse(require("fs").readFileSync(0));console.log(`${d.scanned} emails, ${d.candidates} candidates, ${d.ignored_as_noise} noise`);for(const r of d.results)console.log(" ",r.file.padEnd(28),r.looks_like.join(","),r.amounts.join(" "))'
step "add what the agent extracted"; cb add --file demo/items.json; echo "exit code: $?"
step "teach the unknown policy, add again"; cb policy-set "Quillfeather Outfitters" --days 45 --source user --user-said "Quillfeather gives you 45 days"
cb add --data '{"kind":"return","merchant":"Quillfeather Outfitters","item":"Harbor Wool Overcoat","amount":240,"order_id":"QF-5560","purchase_date":"2026-12-20","source":"06-quillfeather-order.eml"}'
step "digest"; cb digest
step "reminders (dry run)"; cb schedule --all --dry-run | head -3; cb setup --dry-run --tz America/Los_Angeles
ID=$(cb list --json | node -e 'console.log(JSON.parse(require("fs").readFileSync(0)).find(i=>i.merchant==="Glimmerstream").id)')
step "remind $ID"; cb remind "$ID"
step "draft $ID"; cb draft "$ID"
step "done $ID"; cb done "$ID"; echo "remind again: $(cb remind "$ID")"
step "stats"; cb stats
step "dashboard"; cb dashboard
