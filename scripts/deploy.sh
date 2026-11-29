#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
CONF="${1:-deploy/prod.conf}"
if [ ! -f "$CONF" ]; then
  echo "missing config: $CONF (copy deploy/example.conf)" >&2
  exit 1
fi
set -a
source "$CONF"
set +a

npm run typecheck
npm test
npm run build:client

VARS_JSON=$(node -e '
  const vars = { BLANK_AUTOSEED: process.env.BLANK_AUTOSEED ?? "false" };
  if (process.env.ACCESS_TEAM_DOMAIN && process.env.ACCESS_AUD) {
    vars.ACCESS_TEAM_DOMAIN = process.env.ACCESS_TEAM_DOMAIN;
    vars.ACCESS_AUD = process.env.ACCESS_AUD;
  }
  if (process.env.NEEDS_YOU_WEBHOOK_URL) {
    vars.NEEDS_YOU_WEBHOOK_URL = process.env.NEEDS_YOU_WEBHOOK_URL;
  }
  console.log(JSON.stringify(vars, null, 2));
')

cat > wrangler.deploy.local.jsonc <<JSON
{
  "name": "blank",
  "account_id": "${CLOUDFLARE_ACCOUNT_ID}",
  "main": "worker/index.ts",
  "compatibility_date": "2026-10-01",
  "compatibility_flags": ["nodejs_compat"],
  "workers_dev": false,
  "preview_urls": false,
  "routes": [
    {
      "pattern": "${BLANK_HOSTNAME}",
      "custom_domain": true
    }
  ],
  "vars": ${VARS_JSON},
  "assets": {
    "directory": "./client/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/health", "/llms.txt", "/docs", "/docs/*", "/brand", "/api/*", "/mcp"]
  },
  "durable_objects": {
    "bindings": [
      {
        "name": "BOARDS",
        "class_name": "BoardDO"
      }
    ]
  },
  "migrations": [
    {
      "tag": "v1",
      "new_sqlite_classes": ["BoardDO"]
    }
  ]
}
JSON

WRANGLER="${WRANGLER_BIN:-./node_modules/.bin/wrangler}"
"$WRANGLER" deploy --config wrangler.deploy.local.jsonc
