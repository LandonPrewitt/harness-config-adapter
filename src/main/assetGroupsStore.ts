import fs from 'node:fs/promises'
import path from 'node:path'
import type { AppSettings, AssetGroup } from '../shared/ipc'

type Groups = NonNullable<AppSettings['assetGroups']>
export const ASSET_GROUPS_FILENAME = 'asset-groups.json'

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function portableGroups(raw: unknown): Groups | undefined {
  if (!record(raw)) return
  const result: Groups = {}
  for (const section of ['skills', 'instructions', 'agents', 'mcps', 'plugins'] as const) {
    const data = raw[section]
    if (data === undefined) continue
    if (!record(data) || !Array.isArray(data.groups) || !record(data.assignments)) return
    const groups: AssetGroup[] = []
    const parents = new Map<string, string | null>()
    for (const group of data.groups) {
      if (!record(group)) return
      const { id, name, parentId } = group
      if (typeof id !== 'string' || !id.trim() || parents.has(id) ||
          typeof name !== 'string' || !name.trim() ||
          (parentId !== null && typeof parentId !== 'string')) return
      parents.set(id, parentId)
      groups.push({ id, name, parentId })
    }
    for (const group of groups) {
      let ancestor: string | null = group.id
      let depth = 0
      while (ancestor !== null) {
        if (++depth > 256 || !parents.has(ancestor)) return
        ancestor = parents.get(ancestor)!
      }
    }
    const assignments = Object.fromEntries(
      Object.entries(data.assignments).filter(([key, value]) =>
        key && !Object.hasOwn(Object.prototype, key) &&
        typeof value === 'string' && parents.has(value)
      )
    ) as Record<string, string>
    result[section] = { groups, assignments }
  }
  return Object.keys(result).length ? result : undefined
}

export async function readAssetGroups(root: string): Promise<Groups | undefined> {
  const file = path.join(root, ASSET_GROUPS_FILENAME)
  try {
    if (!(await fs.lstat(file)).isFile()) return
    const data = JSON.parse(await fs.readFile(file, 'utf8'))
    if (data?.version === 1) return portableGroups(data.assetGroups)
  } catch {
    // Older repositories and invalid files fall back to local settings.
  }
}

export function serializeAssetGroups(settings: AppSettings): string | undefined {
  const assetGroups = portableGroups(settings.assetGroups)
  if (assetGroups) return JSON.stringify({ version: 1, assetGroups }, null, 2) + '\n'
}

export async function writeAssetGroups(settings: AppSettings): Promise<void> {
  const content = serializeAssetGroups(settings)
  if (!content) return
  const root = settings.centralRoot
  await fs.mkdir(root, { recursive: true })
  const file = path.join(root, ASSET_GROUPS_FILENAME)
  const temporary = file + '.' + crypto.randomUUID()
  await fs.writeFile(temporary, content, { flag: 'wx' })
  try {
    await fs.rename(temporary, file)
  } finally {
    await fs.rm(temporary, { force: true })
  }
}
