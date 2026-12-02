import { timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { board } from '@vercel/board'
import { postgres } from '@vercel/board/backend-postgres'
import { supabaseStorage } from '@vercel/board/backend-postgres/blob-supabase'
import { pgmq } from '@vercel/board/backend-postgres/scheduler-pgmq'

// Everything on Supabase: the log and tables in its Postgres (DATABASE_URL), timers on Supabase
// Queues (pgmq, the `board` queue), and files in a private Storage bucket (`board`).
const port = Number(process.env.PORT ?? 4200)
const url = `http://127.0.0.1:${port}/api/board`
const SUPABASE_URL = process.env.SUPABASE_URL!
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

const team = board({
  url,
  basePath: '/api/board',
  backend: postgres({ autoMigrate: true, blob: supabaseStorage(), scheduler: pgmq() }),
  // Who's calling: the service key is the operator; anyone else signs in with Supabase Auth and
  // sends their access token, which Auth itself checks.
  async authenticate({ credential }) {
    if (!credential) return null
    if (same(credential, SERVICE_KEY)) return { id: 'supabase:service:operator', kind: 'person', handle: 'operator' }
    const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { authorization: `Bearer ${credential}`, apikey: SERVICE_KEY } })
    if (!response.ok) return null
    const user = (await response.json()) as { id: string; email?: string }
    return { id: `supabase:user:${user.id}`, kind: 'person', handle: (user.email?.split('@')[0] ?? user.id).replace(/[^a-z0-9-]/gi, '-').slice(0, 64) }
  },
})

createServer(async (req, res) => {
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(await Array.fromAsync(req))
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(key, value)
  const response = await team.fetch(new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers, body }))
  res.writeHead(response.status, Object.fromEntries(response.headers))
  if (response.body) for await (const chunk of response.body) res.write(chunk)
  res.end()
}).listen(port, '127.0.0.1', () => console.log(`board  ${url}`))
