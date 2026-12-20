#!/usr/bin/env bash
# Runs beside run.sh. A scripted run can't answer OpenClaw's interactive ask_user card, so a run that
# opens one would sit until the 15-minute timeout. This logs it to $OUT/STALLS.txt and stops that
# call, so run.sh retries the run. Usage: OUT=results/x AGENT_DB=<clawback agent's openclaw-agent.sqlite> ./watch-ask.sh
: "${AGENT_DB:?}"; OUT=${OUT:-results/new}
while pgrep -f 'run.sh' >/dev/null; do
  row=$(sqlite3 "$AGENT_DB" "select session_id, created_at, event_json from transcript_events where session_id like 'eval-clawback-%' order by created_at desc limit 1;" 2>/dev/null)
  sid=${row%%|*}; rest=${row#*|}; ts=${rest%%|*}
  if grep -q '"name":"ask_user"' <<<"$row" && grep -q '"stopReason":"toolUse"' <<<"$row"; then
    age=$(( $(date +%s) - ts/1000 ))
    if [ $age -gt 60 ]; then
      q=$(grep -o '"question":"[^"]*"' <<<"$row" | head -1)
      echo "$sid: blocked on ask_user ($q) for ${age}s; stopped at $(date +%H:%M:%S) so the runner retries" >> "$OUT/STALLS.txt"
      ps -axo pid=,args= | awk '$2=="openclaw" && NF==2 {print $1}' | xargs kill; sleep 20
    fi
  fi
  sleep 10
done
