#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${PULSE_SECRET_FILE:?Specify a private access configuration}"
: "${PULSE_ADMIN:?Specify admin deployment ID}"
node stats/google/build.mjs
base="${ZH_CLASP_DIR:-$HOME/.local/zhihuman-cloud/apps}"
cli="${CLASP:-$base/node_modules/.bin/clasp}"
auth="${CLASP_AUTH:-$base/auth.json}"
test -s "$auth" || { echo "Login with clasp first"; exit 1; }
for role in admin collector; do
  (
    cd "release/google/$role"
    if [[ ! -s .clasp.json ]]; then
      "$cli" --auth "$auth" create-script --type standalone --title "ZhiHuman Pulse $role"
    fi
  )
done
# create-script writes a default manifest. Restore the separate access scopes before push.
node stats/google/build.mjs
for role in admin collector; do
  (
    cd "release/google/$role"
    node --input-type=module -e 'import fs from "node:fs";const m=JSON.parse(fs.readFileSync("appsscript.json"));if(m.webapp.access!=="ANYONE_ANONYMOUS" || (process.argv[1]==="admin" && m.oauthScopes.length))throw Error("Unsafe deployment")' "$role"
    "$cli" --auth "$auth" push --force
    echo "$role editor (only collector needs setup)"
    node -p '"https://script.google.com/home/projects/"+require("./.clasp.json").scriptId+"/edit"'
  )
done
