#!/bin/bash
set -euo pipefail

HOST="${1:-http://127.0.0.1:8795}"
BOARD="${2:-smoke$RANDOM}"
BASE="$HOST/mcp?board=$BOARD"
API="$HOST/api"

json_field() {
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s);console.log(process.argv[1].split(".").reduce((o,k)=>o?.[k],v)??"")})' "$1"
}

status_of() {
  curl -s -o /dev/null -w "%{http_code}" "$@"
}

mcp() {
  local key="$1"
  local tool="$2"
  local args="$3"
  curl -s -X POST "$BASE" \
    -H "content-type: application/json" \
    -H "authorization: Bearer $key" \
    --data "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$tool\",\"arguments\":$args}}"
}

expect_eq() {
  if [ "$1" != "$2" ]; then
    echo "FAIL: $3 (got $1, want $2)" >&2
    exit 1
  fi
  echo "ok: $3"
}

OWNER=$(curl -s -X POST "$API/keys/claim?board=$BOARD" -H "content-type: application/json" --data '{"name":"jordan"}' | json_field key)
test -n "$OWNER"
echo "ok: claimed board $BOARD"

expect_eq "$(status_of "$API/snapshot?board=$BOARD")" "401" "anonymous snapshot rejected"
expect_eq "$(status_of -X POST "$BASE" -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')" "401" "anonymous mcp rejected"
expect_eq "$(status_of -X POST "$API/keys/claim?board=$BOARD" -H 'content-type: application/json' --data '{"name":"x"}')" "401" "second claim rejected"

W1=$(curl -s -X POST "$API/keys?board=$BOARD" -H "authorization: Bearer $OWNER" -H "content-type: application/json" --data '{"name":"ds-1","role":"worker"}' | json_field key)
W2=$(curl -s -X POST "$API/keys?board=$BOARD" -H "authorization: Bearer $OWNER" -H "content-type: application/json" --data '{"name":"ds-2","role":"worker"}' | json_field key)
W2_ID=$(echo "$W2" | cut -d. -f3)

expect_eq "$(status_of "$API/snapshot?board=other" -H "authorization: Bearer $W1")" "401" "key rejected on another board"
expect_eq "$(status_of -X POST "$API/demo/clear?board=$BOARD" -H "authorization: Bearer $W1")" "403" "worker cannot clear board"
expect_eq "$(status_of "$API/keys?board=$BOARD" -H "authorization: Bearer $W1")" "403" "worker cannot list keys"

CREATE=$(mcp "$W1" blank_task_create '{"channel":"x","title":"t","body":"b"}')
expect_eq "$(echo "$CREATE" | json_field error.code)" "-32003" "worker cannot create tasks"

TASK=$(mcp "$OWNER" blank_task_create '{"channel":"swarm","title":"smoke","body":"do it"}' | json_field result.structuredContent.thread.id)
test -n "$TASK"

CLAIM=$(mcp "$W1" blank_task_claim '{"actor":{"name":"jordan","via":"human","kind":"human"}}')
expect_eq "$(echo "$CLAIM" | json_field result.structuredContent.thread.assignee.name)" "ds-1" "claim actor bound to key, spoof ignored"

STEAL=$(mcp "$W2" blank_task_complete "{\"threadId\":\"$TASK\",\"actor\":{\"name\":\"ds-1\",\"via\":\"blank-key\",\"kind\":\"agent\"},\"receipt\":{\"commit\":\"x\",\"command\":\"x\",\"passed\":true,\"summary\":\"x\"}}")
expect_eq "$(echo "$STEAL" | json_field error.code)" "-32003" "other worker cannot complete claimed task"

DONE=$(mcp "$W1" blank_task_complete "{\"threadId\":\"$TASK\",\"actor\":{},\"receipt\":{\"commit\":\"abc\",\"command\":\"true\",\"passed\":true,\"summary\":\"ok\"}}")
expect_eq "$(echo "$DONE" | json_field result.structuredContent.thread.state)" "done" "owning worker completes with receipt"

curl -s -X POST "$API/keys/$W2_ID/revoke?board=$BOARD" -H "authorization: Bearer $OWNER" > /dev/null
expect_eq "$(status_of "$API/snapshot?board=$BOARD" -H "authorization: Bearer $W2")" "401" "revoked key rejected"

echo "smoke passed: $BOARD"
