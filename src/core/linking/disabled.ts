import fs from 'node:fs/promises'
import { join } from 'node:path'
import { entry, fingerprint, move, temporaryPath } from './index'

function validId(id: string) {
  return !!id && !id.startsWith('.') && !/[\\/\0:]/.test(id)
}

async function repoUnlinks(path: string, field: 'skills' | 'plugins' = 'skills'): Promise<string[]> {
  if (!(await entry(path))?.isFile()) return []
  const raw = await fs.readFile(path, 'utf8')
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    return []
  }
  const map = data?.[field]
  if (data?.version !== 1 || !map || typeof map !== 'object' || Array.isArray(map)) return []
  for (const [id, value] of Object.entries(map)) {
    if (!validId(id) || typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return []
    if (new Date(value).toISOString() !== value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z')) return []
  }
  return Object.keys(map)
}

export async function disabledIds(
  root: string,
  category: 'skills' | 'agents' | 'plugins' = 'skills'
): Promise<Set<string>> {
  const base = join(root, '.disabled')
  const local = join(base, category)
  const unlinked =
    category === 'skills'
      ? await repoUnlinks(join(base, 'repo-unlinks.json'), 'skills')
      : category === 'plugins'
        ? await repoUnlinks(join(base, 'plugin-repo-unlinks.json'), 'plugins')
        : []
  const ids = new Set(unlinked)
  if ((await entry(local))?.isDirectory()) {
    for (const item of await fs.readdir(local, { withFileTypes: true })) {
      if (validId(item.name) && (item.isDirectory() || item.isFile() || item.isSymbolicLink())) {
        ids.add(item.name)
      }
    }
  }
  for (const id of ids) {
    if (await entry(join(root, category, id))) ids.delete(id)
  }
  return ids
}

type Removal = { action: 'remove' | 'skip'; reason: string; fingerprint: string }

export async function inspectRemoval(
  target: string,
  managed: string,
  allowManagedDir = false
): Promise<Removal | undefined> {
  const current = await fingerprint(target)
  if (current === 'missing') return
  if (
    current === managed &&
    (current.startsWith('link:') ||
      current.startsWith('file:') ||
      (allowManagedDir && current.startsWith('dir:')))
  ) {
    return { action: 'remove', reason: 'Skill is disabled centrally.', fingerprint: current }
  }
  return { action: 'skip', reason: 'Keeping an unmanaged or locally modified skill.', fingerprint: current }
}

export async function removeManagedEntry(
  target: string,
  managed: string,
  allowManagedDir = false
): Promise<void> {
  const check = await inspectRemoval(target, managed, allowManagedDir)
  if (!check) return
  if (check.action === 'skip') throw new Error(check.reason)

  // Verify the displaced entry so a concurrent replacement cannot be unlinked by name.
  const saved = temporaryPath(target)
  await move(target, saved)
  try {
    if (await fingerprint(saved) !== managed) throw new Error('Skill changed during removal.')
    if (managed.startsWith('link:')) await fs.unlink(saved)
    else await fs.rm(saved, { recursive: true, force: true })
  } catch (failure) {
    try {
      await move(saved, target)
    } catch (rollback) {
      throw new AggregateError([failure, rollback], 'Could not restore skill. Check ' + saved)
    }
    throw failure
  }
}

export async function removeDisabled(
  root: string,
  id: string,
  target: string,
  managed: string,
  category: 'skills' | 'agents' | 'plugins' = 'skills',
  allowManagedDir = false
): Promise<void> {
  if (!(await disabledIds(root, category)).has(id)) {
    const label = category === 'agents' ? 'Agent' : category === 'plugins' ? 'Plugin' : 'Skill'
    throw new Error(`${label} is no longer disabled.`)
  }
  await removeManagedEntry(target, managed, allowManagedDir)
}
