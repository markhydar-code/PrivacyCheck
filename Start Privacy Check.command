#!/bin/bash
# Starts Privacy Check on this Mac at http://localhost:8787 and opens it in
# Edge, Chrome and DuckDuckGo. Leave this window open while testing;
# close it (or press Ctrl+C) to stop.
cd "$(dirname "$0")" || exit 1
PORT=8787
URL="http://localhost:$PORT/"
if ! lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  python3 -m http.server $PORT --bind 127.0.0.1 >/dev/null 2>&1 &
  SERVER=$!
  trap 'kill $SERVER 2>/dev/null' EXIT
  sleep 1
fi
for app in "Microsoft Edge" "Google Chrome" "DuckDuckGo"; do
  open -a "$app" "$URL" 2>/dev/null || echo "Skipped $app (not installed)"
done
echo "Privacy Check is running at $URL"
echo "Leave this window open while you test. Close it to stop."
wait
