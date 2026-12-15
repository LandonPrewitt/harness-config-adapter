import fs from 'node:fs/promises'
import path from 'node:path'
import type { SyncItemAction } from '../../shared/ipc'
import { digest, readText, writeChecked } from '../state/store'

const begin = '<!-- BEGIN: harness-config-adapter managed instructions -->'
const end = '<!-- END: harness-config-adapter managed instructions -->'
const marker = /<!--\s*(?:BEGIN|END):\s*harness-config-adapter managed instructions/gi

// An incomplete read must never be interpreted as disabling all modules.
export async function compileInstructions(root: string) {
  const dir = path.join(root, 'instructions')
  const names = (await fs.readdir(dir)).filter(n => !n.startsWith('.') && /\.md$/i.test(n)).sort()
  const modules = await Promise.all(names.map(async name => {
    const text = await readText(path.join(dir, name))
    if (text === undefined || text.match(marker)) throw new Error('Invalid instruction module')
    return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  }))
  return modules.length ? [begin, ...modules, end].join('\n') : ''
}

export interface BlockEdit {
  action: SyncItemAction
  reason: string
  fingerprint: string
  original?: string
  next?: string
  managed?: string
  sourceDigest?: string
}

export async function inspectBlock(file: string, compiled: string, managed?: string): Promise<BlockEdit | undefined> {
  const original = await readText(file)
  const text = original ?? ''
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const wanted = compiled.replace(/\n/g, eol)
  const markers = text.match(marker) ?? []
  const start = text.indexOf(begin)
  const stop = text.indexOf(end)
  if (markers.length && (markers.length !== 2 || start < 0 || stop <= start ||
      (start && !/[\n\uFEFF]/.test(text[start - 1])) ||
      !/^(?:\r?\n|$)/.test(text.slice(stop + end.length)))) {
    return { action: 'conflict', reason: 'Repair ambiguous instruction markers before syncing.',
      fingerprint: digest(text) }
  }
  if (!markers.length && !wanted) return
  const existing = markers.length ? text.slice(start, stop + end.length) : ''
  const fingerprint = digest(existing)
  // Remember whether we supplied the line break so disabling restores the original bytes.
  const before = text.slice(0, start)
  const inserted = managed === 'newline:' + fingerprint && before.endsWith(eol)
  const changed = existing ? managed !== fingerprint && !inserted : !!managed && original !== undefined
  const separator = text && !text.endsWith('\n') && text !== '\uFEFF' ? eol : ''
  const next = existing
    ? (inserted && !wanted ? before.slice(0, -eol.length) : before) + wanted + text.slice(stop + end.length)
    : text + separator + wanted
  const prefix = (existing ? inserted : separator) ? 'newline:' : ''
  const edit = { original, next, fingerprint, sourceDigest: digest(compiled),
    managed: wanted ? prefix + digest(wanted) : undefined }
  if (changed) return { ...edit, action: 'conflict', reason: 'Instruction block is unowned or locally edited.' }
  if (!wanted) return { ...edit, action: 'remove', reason: 'Remove the managed instruction block.' }
  if (!existing) return { ...edit, action: 'create', reason: 'Append global instructions.' }
  if (existing === wanted) return { ...edit, action: 'unchanged', reason: 'Instructions are current.' }
  return { ...edit, action: 'update', reason: 'Refresh the managed instruction block.' }
}

export async function commitBlock(root: string, file: string, edit: BlockEdit, backup?: string) {
  if (edit.next === undefined) throw new Error('Repair the instruction markers manually before syncing.')
  if (digest(await compileInstructions(root)) !== edit.sourceDigest) {
    throw new Error('Instruction modules changed. Preview again.')
  }
  if (backup) {
    await fs.mkdir(path.dirname(backup), { recursive: true })
    await fs.writeFile(backup, edit.original!, { flag: 'wx', mode: 0o600 })
  }
  await writeChecked(file, edit.original, edit.next)
  return { fingerprint: edit.managed ?? 'missing' }
}
