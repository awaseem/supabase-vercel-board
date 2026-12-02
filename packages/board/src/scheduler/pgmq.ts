import pg from 'pg'
import { deliverSchedulerAppend, deliverSchedulerClear, type A2Scheduler, type DrainableServer, type SchedulerTask } from 'experimental-a2/server'
import { boardScheduler, type Scheduler } from './vercel.ts'

export type PgmqOptions = {
  /** The queue its timers go on, `[a-z0-9_]+`, which `pgmq.create()` made. Default `board`. */
  queue?: string
  /** The database with the `pgmq` extension: `DATABASE_URL`, or else `POSTGRES_URL`, by default. */
  connectionString?: string
  /** How long it waits between reads of an empty queue. Default 500 ms. */
  pollMs?: number
}

/** How long a message read stays hidden from other instances before it's tried again. */
const VISIBILITY_SECONDS = 30

/**
 * Postgres queues (pgmq, Supabase Queues) as a board's scheduler: each timer is a message, sent with
 * its delay, so what's due survives a restart and goes out on time. Every instance reads the queue
 * and delivers what it reads to the board in its own process, so it needs a long-running server,
 * and nothing to mount. A message whose delivery fails comes back after 30 seconds.
 */
export function pgmq(options: PgmqOptions = {}): Scheduler {
  const queue = options.queue ?? 'board'
  if (!/^[a-z0-9_]+$/.test(queue)) throw new TypeError('pgmq() queue must match [a-z0-9_]+')
  const pollMs = options.pollMs ?? 500
  let pool: pg.Pool | null = null
  const db = () => {
    if (pool) return pool
    const connectionString = options.connectionString ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL
    if (!connectionString) throw new Error('pgmq: no database: pass connectionString, or set DATABASE_URL')
    pool = new pg.Pool({ connectionString, max: 2 })
    pool.on('error', () => {})
    return pool
  }

  let servers: readonly DrainableServer[] = []
  async function run(task: SchedulerTask) {
    const server = servers.find((candidate) => candidate.contract.name === task.contract)
    if (!server) throw new Error(`no server for contract ${task.contract}`)
    if (task.kind === 'drain') await server.drain(task.sessionId)
    else if (task.kind === 'append') await deliverSchedulerAppend(server, task)
    else await deliverSchedulerClear(server, task)
  }

  // Each message goes through the board's own scheduler route, as a queue's callback would.
  async function poll() {
    let read = 0
    try {
      const { rows } = await db().query<{ msg_id: string; message: SchedulerTask }>('select msg_id, message from pgmq.read($1::text, $2::integer, 10)', [queue, VISIBILITY_SECONDS])
      read = rows.length
      for (const row of rows) {
        const response = await route(new Request('http://pgmq.invalid/', { method: 'POST', body: JSON.stringify(row.message) }))
        if (response.ok) await db().query('select pgmq.delete($1::text, $2::bigint)', [queue, row.msg_id])
        else console.error('[board] a scheduled task failed:', response.status, await response.text())
      }
    } catch (error) {
      console.error('[board] pgmq:', (error as Error).message)
    }
    // A full read means more may be waiting.
    setTimeout(poll, read > 0 ? 0 : pollMs).unref()
  }

  const engine: A2Scheduler = {
    async schedule(task) {
      const delay = Math.max(0, Math.ceil((task.dueAt - Date.now()) / 1000))
      await db().query('select pgmq.send($1::text, $2::jsonb, $3::integer)', [queue, JSON.stringify(task), delay])
    },
    handler(...mounted) {
      if (servers.length === 0) setTimeout(poll, 0).unref()
      servers = mounted
      return async (request) => {
        await run((await request.json()) as SchedulerTask)
        return new Response(null, { status: 204 })
      }
    },
  }
  const route = boardScheduler(engine)
  return route
}
