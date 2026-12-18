import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

export function digest(value: unknown): string {
  const text = JSON.stringify([value], (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]]))
      : v
  )
  return createHash('sha256').update(text).digest('hex')
}

export async function readText(file: string): Promise<string | undefined> {
  const stat = await fs.lstat(file).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err
  })
  if (!stat) return undefined
  if (!stat.isFile() || stat.nlink > 1) throw new Error('Expected a regular, unlinked config file')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await fs.readFile(file))
}

// Stage alongside the destination. A new file must never replace a concurrent creation.
export async function writeChecked(
  file: string, original: string | undefined, next: string, beforeReplace?: () => Promise<unknown>
) {
  if (original === next) return
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    await fs.writeFile(tmp, next, { flag: 'wx', mode: 0o600 })
    await beforeReplace?.()
    if (await readText(file) !== original) throw new Error('File changed. Preview again.')
    if (original === undefined) await fs.link(tmp, file)
    else await fs.rename(tmp, file)
  } finally {
    await fs.unlink(tmp).catch(() => {})
  }
}

interface Ownership {
  managed?: string
  ignored?: string
}

export async function openState(root: string) {
  const file = path.join(root, '.adapter-state.json')
  let raw = await readText(file)
  const data = raw === undefined ? { version: 1, entries: {} } : JSON.parse(raw)
  if (data?.version !== 1 || !data.entries || typeof data.entries !== 'object' ||
      Array.isArray(data.entries) || Object.entries(data.entries).some(([id, entry]) =>
        !/^[a-f0-9]{64}$/.test(id) || !entry || typeof entry !== 'object' ||
        Object.keys(entry).length !== 1 ||
        !('managed' in entry && typeof entry.managed === 'string' ||
          'ignored' in entry && typeof entry.ignored === 'string'))) {
    throw new Error('Invalid or unsupported adapter state. Sync stopped.')
  }
  const entries: Record<string, Ownership> = data.entries
  return {
    entries,
    async save() {
      const next = JSON.stringify(data, null, 2) + '\n'
      await writeChecked(file, raw, next)
      raw = next
    }
  }
}

