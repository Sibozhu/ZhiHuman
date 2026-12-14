#!/usr/bin/env bash
# Keep the emulator and services in this terminal. No cloud credentials.
set -eu
cd "$(dirname "$0")/.."
: "${FIRESTORE_JAR:?Set FIRESTORE_JAR to the local Firestore emulator jar}"
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8755
children=()
cleanup() {
  for pid in "${children[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM
"${JAVA:-java}" -jar "$FIRESTORE_JAR" --host 127.0.0.1 --port 8755 --websocket_port 8756 --project_id demo-zhihuman --rules stats/local.rules &
children+=("$!")
for i in {1..40}; do
  kill -0 "${children[0]}"
  if curl --noproxy '*' -s -o /dev/null http://127.0.0.1:8755/; then break; fi
  sleep .5
done
kill -0 "${children[0]}"
if [[ "${1:-}" == test ]]; then
  node test/community.mjs
  node stats/google/build.mjs
  node test/google-pulse.mjs
  node test/community-browser.mjs
else
  : "${STATS_ORIGIN:?Set STATS_ORIGIN to chrome-extension:// followed by the test extension ID}"
  export PULSE_SECRET="$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')"
  node stats/gateway.mjs &
  children+=("$!")
  node stats/local-site.mjs &
  children+=("$!")
  echo "Local preview at http://127.0.0.1:8788/ · Ctrl+C to stop"
  wait -n
fi
