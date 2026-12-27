#!/bin/sh
# Tests use generated fixtures only. The Harness image must already exist locally.
set -eu
cd "$(dirname "$0")"
image=1panel/deepseek-harness:0.3.0-rc.5
for f in router/*.sh router/send status/sample status/worker status/router-status.init; do
    sh -n "$f"
done
run_test() {
    docker run --rm --pull never --network none --user 1000:1000 \
      --cap-drop ALL --security-opt no-new-privileges:true --read-only \
      --tmpfs /tmp:rw,nosuid,exec,size=32m --entrypoint /usr/local/bin/node "$@"
}
run_test \
  -v "$PWD/status/broker.mjs:/app/broker.mjs:ro" \
  -v "$PWD/status/broker.test.mjs:/app/broker.test.mjs:ro" \
  -v "$PWD/outbox.mjs:/app/outbox.mjs:ro" \
  -v "$PWD/outbox.test.mjs:/app/outbox.test.mjs:ro" \
  "$image" --test /app/outbox.test.mjs /app/broker.test.mjs
run_test \
  --tmpfs /data/dsh:rw,nosuid,exec,uid=1000,gid=1000,mode=700,size=64m \
  -e HOME=/data/dsh/home -e DSH_HOME=/data/dsh \
  -v "$PWD/status/router-status/SKILL.md:/fixtures/SKILL.md:ro" \
  -v "$PWD/status/router-status/scripts/query.mjs:/fixtures/query.mjs:ro" \
  -v "$PWD/status/offline-check.mjs:/fixtures/check.mjs:ro" \
  "$image" /fixtures/check.mjs
