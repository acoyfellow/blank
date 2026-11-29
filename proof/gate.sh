#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== typecheck =="
npm run typecheck

echo "== unit tests =="
npm test

echo "== build client =="
npm run build:client

echo "== worker model-call invariant =="
if grep -rnE "api\.anthropic\.com|/ai/run|env\.AI" worker/; then
  echo "FAIL: model call found in worker/" >&2
  exit 1
fi
echo "OK: zero model calls in worker/"

echo "== gitleaks =="
if command -v gitleaks >/dev/null 2>&1; then
  if [ -d .git ]; then
    gitleaks git --redact .
  else
    gitleaks detect --no-git --source . --redact
  fi
else
  echo "WARN: gitleaks not installed"
fi

if [ -n "${1:-}" ]; then
  HOST="${1%/}"
  MODE="${2:-public}"
  echo "== live edge check ($MODE): $HOST =="
  HEALTH_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$HOST/health")
  LLMS_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$HOST/llms.txt")
  DOCS_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$HOST/docs/mcp.md")
  echo "/health -> $HEALTH_CODE"
  echo "/llms.txt -> $LLMS_CODE"
  echo "/docs/mcp.md -> $DOCS_CODE"
  test "$HEALTH_CODE" = "200"
  test "$LLMS_CODE" = "200"
  test "$DOCS_CODE" = "200"
  if [ "$MODE" = "private" ]; then
    API_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$HOST/api/snapshot")
    MCP_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "$HOST/mcp" -H "content-type: application/json" --data '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
    echo "/api/snapshot (unauth) -> $API_CODE"
    echo "/mcp (unauth) -> $MCP_CODE"
    test "$API_CODE" = "401" -o "$API_CODE" = "302" -o "$API_CODE" = "403"
    test "$MCP_CODE" = "401" -o "$MCP_CODE" = "302" -o "$MCP_CODE" = "403"
  fi
fi

echo "== gate passed =="
