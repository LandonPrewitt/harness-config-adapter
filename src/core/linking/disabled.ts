import fs from 'node:fs/promises'
import { join } from 'node:path'
import { entry, fingerprint, move, temporaryPath } from './index'

function validId(id: string) {
  return !!id && !id.startsWith('.') && !/[\\/\0:]/.test(id)
}

async function repoUnlinks(path: string): Promise<string[]> {
  if (!(await entry(path))?.isFile()) return []
  const raw = await fs.readFile(path, 'utf8')
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    return []
  }
  const skills = data?.skills
  if (data?.version !== 1 || !skills || typeof skills !== 'object' || Array.isArray(skills)) return []
  for (const [id, value] of Object.entries(skills)) {
    if (!validId(id) || typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return []
    if (new Date(value).toISOString() !== value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z')) return []
  }
  return Object.keys(skills)
}

export async function disabledIds(
  root: string,
  category: 'skills' | 'agents' = 'skills'
): Promise<Set<string>> {
  const base = join(root, '.disabled')
  const local = join(base, category)
  const ids = new Set(category === 'skills' ? await repoUnlinks(join(base, 'repo-unlinks.json')) : [])
  if ((await entry(local))?.isDirectory()) {
    for (const item of await fs.readdir(local, { withFileTypes: true })) {
      if (validId(item.name) && (item.isDirectory() || item.isFile())) ids.add(item.name)
    }
  }
  for (const id of ids) {
    if (await entry(join(root, category, id))) ids.delete(id)
  }
  return ids
}

type Removal = { action: 'remove' | 'skip'; reason: string; fingerprint: string }

export async function inspectRemoval(target: string, managed: string): Promise<Removal | undefined> {
  const current = await fingerprint(target)
  if (current === 'missing') return
  if (current === managed && (current.startsWith('link:') || current.startsWith('file:'))) {
    return { action: 'remove', reason: 'Skill is disabled centrally.', fingerprint: current }
  }
  return { action: 'skip', reason: 'Keeping an unmanaged or locally modified skill.', fingerprint: current }
}

export async function removeDisabled(
  root: string,
  id: string,
  target: string,
  managed: string,
  category: 'skills' | 'agents' = 'skills'
): Promise<void> {
  if (!(await disabledIds(root, category)).has(id)) {
    throw new Error(`${category === 'agents' ? 'Agent' : 'Skill'} is no longer disabled.`)
  }
  const check = await inspectRemoval(target, managed)
  if (!check) return
  if (check.action === 'skip') throw new Error(check.reason)

  // Verify the displaced entry so a concurrent replacement cannot be unlinked by name.
  const saved = temporaryPath(target)
  await move(target, saved)
  try {
    if (await fingerprint(saved) !== managed) throw new Error('Skill changed during removal.')
    await fs.unlink(saved)
  } catch (failure) {
    try {
      await move(saved, target)
    } catch (rollback) {
      throw new AggregateError([failure, rollback], 'Could not restore skill. Check ' + saved)
    }
    throw failure
  }
}
