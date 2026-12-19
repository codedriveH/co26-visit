#!/usr/bin/env bash
# 로컬 서버를 띄우고 시험을 돌립니다. (인터넷의 Cloudflare에는 접속하지 않음)
set -u
cd "$(dirname "$0")/.."
export WRANGLER_SEND_METRICS=false
reset_db() {
  npx wrangler d1 execute co26-visit --local --file=schema.sql >/dev/null 2>&1
  npx wrangler d1 execute co26-visit --local --file=test/fixture.sql >/dev/null 2>&1
}
rm -rf .wrangler
reset_db
npx wrangler dev --local --port 8787 --ip 127.0.0.1 >/tmp/wrangler-dev.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null' EXIT
for i in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:8787 && break; sleep 1; done
status=0
node --test --test-concurrency=1 --test-timeout=60000 test/api.test.mjs test/ops.test.mjs || status=1
reset_db   # 화면 시험은 처음 자료로
node --test --test-timeout=90000 test/ui.test.mjs || status=1
exit $status
