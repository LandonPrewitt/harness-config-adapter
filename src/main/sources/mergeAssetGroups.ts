import { isDeepStrictEqual as equal } from 'node:util'
import type { AppSettings, AssetGroup, AssetGroupSection, SectionGroupsConfig } from '../../shared/ipc'
import { serializeAssetGroups } from '../assetGroupsStore'

type Sections = NonNullable<AppSettings['assetGroups']>

// The store drops invalid assignments and unknown fields. A merge must never
// silently lose either, including when two valid edits create a dangling link.
function serialize(sections: Sections): string | null {
  const content = serializeAssetGroups({ assetGroups: sections } as AppSettings)
  return content && equal(JSON.parse(content).assetGroups, sections) ? content : null
}

export function parseAssetGroups(content: string): Sections | null {
  const file = JSON.parse(content)
  if (file?.version !== 1 || Object.keys(file).length !== 2 || !serialize(file.assetGroups)) return null
  return file.assetGroups
}

function mergeItems<T>(base: Map<string, T>, local: Map<string, T>, remote: Map<string, T>) {
  const result = new Map<string, T>()
  for (const id of new Set([...local.keys(), ...remote.keys()])) {
    const before = base.get(id)
    const left = local.get(id)
    const right = remote.get(id)
    if (!equal(left, right) && !equal(left, before) && !equal(right, before)) return null
    const value = equal(left, before) ? right : left
    if (value !== undefined) result.set(id, value)
  }
  return result
}

function byId(groups: AssetGroup[]) {
  return new Map(groups.map(group => [group.id, group]))
}

function mergeSection(base: SectionGroupsConfig, local: SectionGroupsConfig, remote: SectionGroupsConfig) {
  const original = byId(base.groups)
  const left = byId(local.groups)
  const right = byId(remote.groups)
  const groups = mergeItems(original, left, right)
  const assignments = mergeItems(
    new Map(Object.entries(base.assignments)),
    new Map(Object.entries(local.assignments)),
    new Map(Object.entries(remote.assignments))
  )
  if (!groups || !assignments) return null

  // Keep the agreed order of shared folders, accepting a one-sided reorder.
  const shared = (id: string) => left.has(id) && right.has(id)
  const before = [...original.keys()].filter(shared)
  const a = [...left.keys()].filter(shared)
  const b = [...right.keys()].filter(shared)
  if (!equal(a, b) && !equal(a, before) && !equal(b, before)) return null
  const order = equal(a, before) ? b : a

  // Place additions after their preceding shared folder, local first on ties.
  const additions = new Map<string | null, AssetGroup[]>()
  for (const side of [left, right]) {
    let previous: string | null = null
    for (const [id, group] of side) {
      if (shared(id)) previous = id
      else if (groups.has(id)) {
        const bucket = additions.get(previous) ?? []
        bucket.push(group)
        additions.set(previous, bucket)
      }
    }
  }
  const ordered = additions.get(null) ?? []
  for (const id of order) ordered.push(groups.get(id)!, ...(additions.get(id) ?? []))
  return { groups: ordered, assignments: Object.fromEntries(assignments) }
}

export function mergeAssetGroups(base: string | null, local: string, remote: string): string | null {
  try {
    const original = base === null ? {} : parseAssetGroups(base)
    const left = parseAssetGroups(local)
    const right = parseAssetGroups(remote)
    if (!original || !left || !right) return null

    const result: Sections = {}
    for (const key of Object.keys({ ...left, ...right }) as AssetGroupSection[]) {
      const before = original[key]
      const a = left[key]
      const b = right[key]
      if (!a || !b) {
        const remaining = a ?? b
        if (!before) result[key] = remaining
        else if (!equal(before, remaining)) return null
      } else {
        const merged = mergeSection(before ?? { groups: [], assignments: {} }, a, b)
        if (!merged) return null
        result[key] = merged
      }
    }
    return serialize(result)
  } catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
}
