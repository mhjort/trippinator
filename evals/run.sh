#!/bin/bash
# Plays live sessions side by side, one per character. Uses tmux, Chrome and your Claude quota.
# TRIP_MODE=long plays three-minute sessions, TRIP_MODE=ask makes plain requests,
# TRIP_MODE=ideas answers proposals. TRIP_MODEL picks another model.
# Usage: evals/run.sh <output folder inside a trusted project> [character ...]
set -u
root=$(cd "$(dirname "$0")/.." && pwd); mkdir -p "$1"; out=$(cd "$1" && pwd); shift
[ $# -gt 0 ] || set -- cat robot octopus snowman longNeck
# claude-personal is a shell function on the author's machine; others get plain claude.
claude=${TRIP_CLAUDE:-$(zsh -ic 'whence claude-personal >/dev/null && echo claude-personal || echo claude' 2>/dev/null | tail -1)}
socket="trip-eval-$$"
trap 'tmux -L $socket kill-server 2>/dev/null' EXIT
one() {
  local who=$1 dir="$out/$1"
  [ -e "$dir" ] && { echo "$dir exists already"; return 1; }
  mkdir -p "$dir"
  tmux -L $socket new-session -d -s "$who" -x 150 -y 50 -c "$dir" \
    "env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CODE_SESSION_ID -u HERDR_PANE_ID zsh -ic \"$claude --model ${TRIP_MODEL:-claude-sonnet-5-6} --plugin-dir '$root' --allowedTools 'mcp__plugin_trip_canvas__*'\""
  for _ in $(seq 40); do sleep 1; tmux -L $socket capture-pane -p -t "$who" | grep -q 'shift+tab' && break; done
  sleep 3
  tmux -L $socket send-keys -t "$who" -l "/trip:start monitor"; sleep 1.5; tmux -L $socket send-keys -t "$who" Enter
  for _ in $(seq 40); do [ -f "$dir/.trip/current.json" ] && break; sleep 1; done
  sleep 4
  node "$root/evals/play.ts" "$dir" "$who" ${TRIP_MODE:-} > "$dir/play.log" 2>&1
  tmux -L $socket capture-pane -p -S -200 -t "$who" | sed -E 's/token=[0-9a-f]+/token=…/' > "$dir/terminal.txt"
}
tmux -L $socket new-session -d -s hold "sleep 3000"
for who in "$@"; do one "$who" & done
wait $(jobs -p)
for who in "$@"; do cat "$out/$who/play.log"; echo; done
