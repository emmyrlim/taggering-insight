import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { downloadFile, fetchJson } from './http'

/**
 * Scryfall's official bulk exports, one JSON object per line. Both the list of
 * exports and the files are cached under data/.
 */
export async function readBulk<T>(type: string): Promise<T[]> {
  const index = await fetchJson<{
    data: { type: string; jsonl_download_uri?: string }[]
  }>('https://api.scryfall.com/bulk-data', { maxAgeMs: 12 * 60 * 60 * 1000 })
  const uri = index!.data.find((e) => e.type === type)?.jsonl_download_uri
  if (!uri) throw new Error(`Scryfall has no JSONL bulk export "${type}"`)
  const path = await downloadFile(uri, `${type.replace('_', '-')}.jsonl.gz`)
  const rows: T[] = []
  const lines = createInterface({
    input: createReadStream(path).pipe(createGunzip()),
    crlfDelay: Infinity,
  })
  for await (const line of lines)
    if (line.trim()) rows.push(JSON.parse(line) as T)
  return rows
}
