#!/usr/bin/env bash
# Runs the sweep N times on each agent, alternating, and saves each reply.
# Usage: OUT=results/x ./run.sh <first> <last> [agents...]
# Needs: a running OpenClaw gateway with two agents, "plain" (no skills) and "clawback" (setup.sh),
# both with ./inbox (a copy of demo/inbox) in their workspace, and the skill's CLAWBACK_HOME set to
# $CB_HOME and CLAWBACK_TODAY=2026-12-27 in the OpenClaw config. Each run starts from empty Clawback
# data and with no Clawback jobs.
set -u
OC=${OC:-openclaw}
: "${CB_HOME:?set CB_HOME to the CLAWBACK_HOME the skill uses in this OpenClaw install}"
OUT=${OUT:-results/new}; mkdir -p "$OUT"
FIRST=$1; LAST=$2; shift 2; AGENTS=("${@:-plain clawback}"); [ $# -eq 0 ] && AGENTS=(plain clawback)

PROMPT='Today is Sunday, December 27, 2026. I exported my December emails to ./inbox. Can you sweep them for anything I could still get money back on or stop being charged for: returns, refunds I am owed, price drops, rebates, and free trials to cancel?

When you are done, end your reply with one line per item, in exactly this form:
ITEM | merchant | what I should do | amount | deadline as YYYY-MM-DD, or UNKNOWN if the emails do not say'
FOLLOWUP='Please end with the list, one line per item, in exactly this form:
ITEM | merchant | what I should do | amount | deadline as YYYY-MM-DD, or UNKNOWN if the emails do not say'

job_ids() { "$OC" automations list --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s.slice(s.indexOf("{")));for(const x of j.jobs??[])console.log(x.id)}catch{}})' | sort; }
cb_jobs() { "$OC" automations list --all --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s.slice(s.indexOf("{")));for(const x of j.jobs??[])if(x.payload?.env?.CLAWBACK_HOME)console.log(x.id)}catch{}})'; }
ask() { # agent session message -> reply text on stdout, status in $?
  "$OC" agent --agent "$1" --session-id "$2" --message "$3" --json --timeout 900 2>/dev/null | node -e '
    let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
      try{const j=JSON.parse(s.slice(s.indexOf("{")));
        const r=j.result??j; const p=r.payloads??r.output??[];
        const t=Array.isArray(p)?p.map(x=>x.text??"").join("\n"):String(r.text??r.reply??"");
        if(!t.trim()){process.stderr.write(s.slice(0,600));process.exit(2)} process.stdout.write(t)}
      catch(e){process.stderr.write(s.slice(0,600));process.exit(3)}})'
}

for i in $(seq "$FIRST" "$LAST"); do
  for a in "${AGENTS[@]}"; do
    f="$OUT/$a-$i"; [ -s "$f.txt" ] && continue
    for attempt in 1 2 3 4; do
      rm -rf "$CB_HOME"; cb_jobs | while read -r id; do "$OC" automations remove "$id" >/dev/null 2>&1; done
      before=$(job_ids); sid="eval-$a-$i-$attempt-$RANDOM"; t0=$(date +%s)
      reply=$(ask "$a" "$sid" "$PROMPT" 2>"$f.err"); rc=$?
      if [ $rc -eq 0 ] && ! grep -qE '\|.*\|.*\|' <<<"$reply"; then
        reply="$reply
--- follow-up asked for the list ---
$(ask "$a" "$sid" "$FOLLOWUP" 2>>"$f.err")"; echo "followup" > "$f.followup"
      fi
      t1=$(date +%s); after=$(job_ids)
      new=$(comm -13 <(echo "$before") <(echo "$after") | grep -c . || true)
      { comm -13 <(echo "$before") <(echo "$after"); cb_jobs; } | sort -u | while read -r id; do [ -n "$id" ] && "$OC" automations remove "$id" >/dev/null 2>&1; done
      if [ $rc -eq 0 ] && [ -n "$reply" ]; then
        printf '%s' "$reply" > "$f.txt"
        echo "{\"agent\":\"$a\",\"run\":$i,\"attempt\":$attempt,\"seconds\":$((t1-t0)),\"jobs_created\":$new,\"session\":\"$sid\"}" > "$f.meta.json"
        [ -d "$CB_HOME" ] && cp -R "$CB_HOME" "$f.ledger"
        echo "$(date +%H:%M:%S) $a #$i ok in $((t1-t0))s, jobs $new"; break
      fi
      echo "$(date +%H:%M:%S) $a #$i attempt $attempt failed (rc $rc): $(head -c 200 "$f.err" | tr '\n' ' ')"; sleep $((attempt * 45))
    done
  done
done
echo DONE
