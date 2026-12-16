import crypto from 'node:crypto'
import type { AssetGroup, SectionGroupsConfig } from '../../shared/ipc'

export function autoAssignRepoAssetToGroup(
  config: SectionGroupsConfig | undefined,
  repoSlug: string,
  assetId: string,
  siblingAssetIds: readonly string[] = []
): SectionGroupsConfig {
  const current: SectionGroupsConfig = {
    groups: Array.isArray(config?.groups) ? [...config.groups] : [],
    assignments:
      config?.assignments && typeof config.assignments === 'object'
        ? { ...config.assignments }
        : {}
  }

  const trimmedSlug = repoSlug.trim()
  const trimmedAssetId = assetId.trim()
  if (!trimmedSlug || !trimmedAssetId) return current

  const validGroupIds = new Set(current.groups.map((g) => g.id))

  // Respect an existing valid group assignment for this asset
  const existingAssignment = current.assignments[trimmedAssetId]
  if (existingAssignment && validGroupIds.has(existingAssignment)) {
    return current
  }

  // 1. Reuse the group any sibling item from the same repo is already assigned to
  //    (e.g. if the user renamed "microsoft-playwright-cli" to "playwright")
  let targetGroupId: string | null = null
  for (const siblingId of siblingAssetIds) {
    if (siblingId === trimmedAssetId) continue
    const siblingGroupId = current.assignments[siblingId]
    if (siblingGroupId && validGroupIds.has(siblingGroupId)) {
      targetGroupId = siblingGroupId
      break
    }
  }

  // 2. Otherwise reuse an existing group whose name matches the repo slug (case-insensitive)
  if (!targetGroupId) {
    const lowerSlug = trimmedSlug.toLowerCase()
    const match = current.groups.find((g) => g.name.trim().toLowerCase() === lowerSlug)
    if (match) {
      targetGroupId = match.id
    }
  }

  // 3. Otherwise create a new top-level group named after the repo slug
  if (!targetGroupId) {
    const newGroup: AssetGroup = {
      id:
        typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `grp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      name: trimmedSlug,
      parentId: null
    }
    current.groups.push(newGroup)
    targetGroupId = newGroup.id
  }

  current.assignments[trimmedAssetId] = targetGroupId
  return current
}

export function unassignAssetFromGroups(
  config: SectionGroupsConfig | undefined,
  assetId: string
): SectionGroupsConfig {
  const current: SectionGroupsConfig = {
    groups: Array.isArray(config?.groups) ? [...config.groups] : [],
    assignments:
      config?.assignments && typeof config.assignments === 'object'
        ? { ...config.assignments }
        : {}
  }
  delete current.assignments[assetId]
  return current
}
