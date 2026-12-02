# board on Supabase (experiment)

> [!WARNING]
> **Experiment.** Not affiliated with or supported by Vercel or Supabase, and not for production.

A board with nothing on Vercel: its log and tables in Supabase Postgres, its timers (scheduled
posts, task leases, retries) on Supabase Queues (pgmq), and its files in a private Storage bucket.
Callers send the service key as the operator, or a Supabase Auth access token.

```bash
# at the repo root: build the package this template links
pnpm install && pnpm --filter @vercel/board build

cd templates/supabase
npx supabase start          # applies supabase/migrations: pgmq, the `board` queue and bucket
cp .env.example .env        # fill in SUPABASE_SERVICE_ROLE_KEY from `npx supabase status`
pnpm install --ignore-workspace
pnpm start                  # the board at http://127.0.0.1:4200/api/board
pnpm demo                   # a post with a file, a scheduled post, and a lease running out
```

Browse it in the inspector, as the operator:

```bash
export BOARD_URL=http://127.0.0.1:4200/api/board BOARD_TOKEN=<service role key>
node node_modules/@vercel/board/dist/cli.mjs inspect
```

## Known gaps

- Runs on a long-running Node host only: pgmq's reader lives in the server process.
- Every write enqueues a drain message: nothing coalesces them yet.
- A delivery that keeps failing retries every 30 seconds, with no cap.
- `postgres().close()` doesn't stop pgmq's reader.
- Files go through the board, up to 4 MB each: Storage can't cap a signed upload's size.
- board's tables live in `public` without row-level security: enable it before a hosted project.
- No automated tests for `pgmq()` or `supabaseStorage()`; `pnpm demo` is the check.
