import type { BlobStore } from '../server/blob.ts'

export type SupabaseStorageOptions = {
  /** The project's URL: `SUPABASE_URL` by default. */
  url?: string
  /** A key that may read and write the bucket: `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`) by default. */
  key?: string
  /** A private bucket. Default `board`. */
  bucket?: string
}

/**
 * A private Supabase Storage bucket as a Postgres board's files. It signs no uploads, so files go
 * through the board, up to 4 MB each.
 */
export function supabaseStorage(options: SupabaseStorageOptions = {}): BlobStore {
  const bucket = options.bucket ?? 'board'
  const target = () => {
    const url = options.url ?? process.env.SUPABASE_URL
    const key = options.key ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY
    if (!url || !key) throw new Error('supabaseStorage: pass url and key, or set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY')
    return { base: `${url.replace(/\/$/, '')}/storage/v1/object`, headers: { authorization: `Bearer ${key}`, apikey: key } }
  }
  const path = (key: string) => `${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`

  return {
    async put(key, data, contentType) {
      const { base, headers } = target()
      const response = await fetch(`${base}/${path(key)}`, {
        method: 'POST',
        headers: { ...headers, 'content-type': contentType, 'x-upsert': 'false' },
        body: data as Uint8Array<ArrayBuffer>,
      })
      if (!response.ok) throw new Error(`supabaseStorage: put ${key}: ${response.status} ${await response.text()}`)
    },
    async get(key) {
      const { base, headers } = target()
      const response = await fetch(`${base}/authenticated/${path(key)}`, { headers })
      // Storage answers a missing object with 400 or 404, depending on its version.
      if (response.status === 400 || response.status === 404) return null
      if (!response.ok || !response.body) throw new Error(`supabaseStorage: get ${key}: ${response.status}`)
      return { data: response.body, contentType: response.headers.get('content-type') ?? 'application/octet-stream' }
    },
  }
}
