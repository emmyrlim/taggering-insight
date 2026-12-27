import { createHash } from 'node:crypto'
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'

/**
 * Polite HTTP for the data pipelines: every response is cached on disk, requests
 * to one host are spaced out, and transient failures are retried with backoff.
 * Re-running a pipeline therefore costs the upstream sites nothing.
 */
export const DATA_DIR = new URL('../../data/', import.meta.url).pathname
const CACHE_DIR = join(DATA_DIR, 'cache')
const USER_AGENT = 'taggering-insight/0.1 (hobby graph experiments)'
const DAY = 24 * 60 * 60 * 1000

export interface FetchOptions {
  /** Minimum gap between two requests to the same host, in ms. Default 150. */
  minIntervalMs?: number
  /** Re-fetch when the cached copy is older than this. Default 7 days. */
  maxAgeMs?: number
  headers?: Record<string, string>
  /** Return null instead of throwing on a 404. */
  allow404?: boolean
}

export const stats = { network: 0, cached: 0 }
const lastRequest = new Map<string, number>()
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function throttle(url: string, minIntervalMs: number): Promise<void> {
  const host = new URL(url).host
  const wait = (lastRequest.get(host) ?? 0) + minIntervalMs - Date.now()
  if (wait > 0) await sleep(wait)
  lastRequest.set(host, Date.now())
}

async function request(
  url: string,
  opts: FetchOptions,
): Promise<Response | null> {
  let lastError: unknown
  for (let attempt = 0; attempt < 5; attempt++) {
    await throttle(url, opts.minIntervalMs ?? 150)
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json;q=0.9,*/*;q=0.8',
          ...opts.headers,
        },
      })
      if (res.ok) {
        stats.network++
        return res
      }
      if (res.status === 404 && opts.allow404) return null
      if (res.status !== 429 && res.status < 500)
        throw new HttpError(url, res.status)
      const retryAfter = Number(res.headers.get('retry-after'))
      lastError = new HttpError(url, res.status)
      await sleep(retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt)
    } catch (err) {
      if (err instanceof HttpError) throw err
      lastError = err
      await sleep(1000 * 2 ** attempt)
    }
  }
  throw lastError
}

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`HTTP ${status} for ${url}`)
  }
}

function cachePath(url: string): string {
  const { host } = new URL(url)
  return join(CACHE_DIR, host, createHash('sha1').update(url).digest('hex'))
}

const fresh = (path: string, maxAgeMs: number) =>
  existsSync(path) && Date.now() - statSync(path).mtimeMs < maxAgeMs

/** GET a URL as text, from the disk cache when possible. A cached 404 is remembered as null. */
export async function fetchText(
  url: string,
  opts: FetchOptions = {},
): Promise<string | null> {
  const path = cachePath(url)
  if (fresh(path, opts.maxAgeMs ?? 7 * DAY)) {
    stats.cached++
    return readFileSync(path, 'utf8')
  }
  if (opts.allow404 && fresh(`${path}.404`, opts.maxAgeMs ?? 7 * DAY)) {
    stats.cached++
    return null
  }
  const res = await request(url, opts)
  mkdirSync(dirname(path), { recursive: true })
  if (!res) {
    writeFileSync(`${path}.404`, '')
    return null
  }
  const text = await res.text()
  writeFileSync(path, text)
  return text
}

export async function fetchJson<T>(
  url: string,
  opts: FetchOptions = {},
): Promise<T | null> {
  const text = await fetchText(url, opts)
  return text === null ? null : (JSON.parse(text) as T)
}

/** Stream a large file to disk (bulk exports are too big to buffer comfortably). Returns the local path. */
export async function downloadFile(
  url: string,
  name: string,
  opts: FetchOptions = {},
): Promise<string> {
  const path = join(DATA_DIR, 'bulk', name)
  if (fresh(path, opts.maxAgeMs ?? 7 * DAY)) {
    stats.cached++
    return path
  }
  const res = await request(url, opts)
  if (!res?.body) throw new Error(`no response body for ${url}`)
  mkdirSync(dirname(path), { recursive: true })
  await pipeline(
    Readable.fromWeb(res.body as unknown as ReadableStream),
    createWriteStream(`${path}.part`),
  )
  renameSync(`${path}.part`, path)
  return path
}

/** Minimal `--flag value` / `--flag` parser for the pipeline scripts. */
export function parseArgs(argv: string[]): {
  flags: Partial<Record<string, string | true>>
  rest: string[]
} {
  const flags: Partial<Record<string, string | true>> = {}
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg.startsWith('--')) {
      const next = argv.at(i + 1)
      if (next !== undefined && !next.startsWith('--')) {
        flags[arg.slice(2)] = next
        i++
      } else flags[arg.slice(2)] = true
    } else rest.push(arg)
  }
  return { flags, rest }
}
