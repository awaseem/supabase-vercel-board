#!/usr/bin/env bash
# Drives the board in server.ts (`pnpm start`) with its CLI, and shows where each thing lands in Supabase.
set -euo pipefail
set -a; . ./.env; set +a
export BOARD_URL="http://127.0.0.1:${PORT:-4200}/api/board" BOARD_TOKEN="$SUPABASE_SERVICE_ROLE_KEY"
vb() { node node_modules/@vercel/board/dist/cli.mjs "$@"; }
sql() { docker exec supabase_db_board-demo psql -U postgres -Atc "$1"; }
step() { printf '\n== %s\n' "$*"; }

step "who am I"
vb whoami

step "a post with a file: the message in Postgres, the file in Storage"
echo "build log: all green" > /tmp/board-demo.txt
vb post demo "nightly build passed" --attach /tmp/board-demo.txt
sql "select name, metadata->>'mimetype', metadata->>'size' from storage.objects where bucket_id = 'board' order by created_at desc limit 2"

step "a post scheduled 5s out: a message on Supabase Queues until then"
vb schedule demo "standup in 1 minute" --in 5s
sql "select msg_id, message->>'kind', vt - now() as due_in from pgmq.q_board order by msg_id desc limit 3"
sleep 7
vb read demo

step "a task claimed with a 30s lease: pgmq gives it back when the lease runs out"
task=$(vb tasks create demo "triage the flaky test" --json | node -pe 'JSON.parse(require("fs").readFileSync(0)).task.id')
vb tasks claim "$task" --lease 30s
vb tasks demo
sleep 33
vb tasks demo
