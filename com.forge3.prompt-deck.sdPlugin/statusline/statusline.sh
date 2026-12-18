#!/bin/sh
# Prompt Deck status line for Claude Code on Linux / WSL.
# Claude Code passes session JSON on stdin. Only the "rate_limits" object is saved,
# to the file named in ./output-path, where the Stream Deck plugin reads it.
dir=$(dirname "$0")
input=$(cat)
limits=$(printf '%s' "$input" | tr -d '\r\n' | LC_ALL=C sed -n \
  's/.*"rate_limits"[[:space:]]*:[[:space:]]*\({\([^{}]*{[^{}]*}\)*[^{}]*}\).*/\1/p')
if [ -n "$limits" ]; then
  { printf '%s' "$limits" > "$(cat "$dir/output-path")"; } 2>/dev/null
fi

# Keep the status line that was configured before Prompt Deck.
if [ -f "$dir/previous.sh" ]; then
  shell=$(command -v bash || command -v sh)
  printf '%s' "$input" | "$shell" "$dir/previous.sh"
  exit
fi

percent() {
  printf '%s' "$limits" | sed -n "s/.*\"$1\"[^}]*\"used_percentage\"[^0-9}]*\([0-9][0-9]*\).*/\1/p"
}
five=$(percent five_hour)
week=$(percent seven_day)
[ -z "$five" ] || printf '5h %s%%  ' "$five"
[ -z "$week" ] || printf '7d %s%%' "$week"
