#!/usr/bin/env bash
# 로컬 서버를 띄우고 API 시험을 돌립니다. (인터넷의 Cloudflare에는 접속하지 않음)
set -u
cd "$(dirname "$0")/.."
export WRANGLER_SEND_METRICS=false
npx wrangler d1 execute co26-visit --local --file=schema.sql >/dev/null 2>&1
npx wrangler d1 execute co26-visit --local --file=test/fixture.sql >/dev/null 2>&1
npx wrangler dev --local --port 8787 --ip 127.0.0.1 >/tmp/wrangler-dev.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null' EXIT
for i in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:8787 && break; sleep 1; done
node --test --test-concurrency=1 test/api.test.mjs test/ui.test.mjs
