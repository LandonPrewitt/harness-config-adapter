import type { AssetGroup, SectionGroupsConfig } from '@shared/ipc'

export const EMPTY_SECTION_GROUPS: SectionGroupsConfig = {
  groups: [],
  assignments: {}
}

export interface GroupTreeNode {
  group: AssetGroup
  depth: number
  children: GroupTreeNode[]
}

export interface GroupOption {
  id: string
  name: string
  depth: number
  pathLabel: string
}

function generateGroupId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  return `grp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function compareGroups(a: AssetGroup, b: AssetGroup): number {
  return (
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) ||
    a.id.localeCompare(b.id)
  )
}

export function createGroup(
  config: SectionGroupsConfig,
  name: string,
  parentId: string | null = null
): SectionGroupsConfig {
  const trimmed = name.trim()
  if (!trimmed) return config

  const validParentId =
    parentId !== null && config.groups.some((g) => g.id === parentId) ? parentId : null

  const newGroup: AssetGroup = {
    id: generateGroupId(),
    name: trimmed,
    parentId: validParentId
  }

  return {
    groups: [...config.groups, newGroup],
    assignments: { ...config.assignments }
  }
}

export function renameGroup(
  config: SectionGroupsConfig,
  groupId: string,
  name: string
): SectionGroupsConfig {
  const trimmed = name.trim()
  if (!trimmed) return config
  if (!config.groups.some((g) => g.id === groupId)) return config

  return {
    groups: config.groups.map((g) => (g.id === groupId ? { ...g, name: trimmed } : g)),
    assignments: { ...config.assignments }
  }
}

export function deleteGroup(
  config: SectionGroupsConfig,
  groupId: string
): SectionGroupsConfig {
  const target = config.groups.find((g) => g.id === groupId)
  if (!target) return config

  const remainingGroups = config.groups.filter((g) => g.id !== groupId)
  const promotedParentId =
    target.parentId !== null && remainingGroups.some((g) => g.id === target.parentId)
      ? target.parentId
      : null

  const nextGroups = remainingGroups.map((g) =>
    g.parentId === groupId ? { ...g, parentId: promotedParentId } : g
  )

  const nextAssignments: Record<string, string> = {}
  for (const [assetId, assignedGroupId] of Object.entries(config.assignments)) {
    if (assignedGroupId === groupId) {
      if (promotedParentId !== null) {
        nextAssignments[assetId] = promotedParentId
      }
    } else {
      nextAssignments[assetId] = assignedGroupId
    }
  }

  return {
    groups: nextGroups,
    assignments: nextAssignments
  }
}

export function canMoveGroup(
  config: SectionGroupsConfig,
  groupId: string,
  newParentId: string | null
): boolean {
  const byId = new Map(config.groups.map((g) => [g.id, g]))
  if (!byId.has(groupId)) return false
  if (newParentId === null) return true
  if (newParentId === groupId) return false
  if (!byId.has(newParentId)) return false

  const visited = new Set<string>()
  let cursor: string | null = newParentId
  while (cursor !== null) {
    if (cursor === groupId) return false
    if (visited.has(cursor)) break
    visited.add(cursor)
    cursor = byId.get(cursor)?.parentId ?? null
  }

  return true
}

export function moveGroup(
  config: SectionGroupsConfig,
  groupId: string,
  newParentId: string | null
): SectionGroupsConfig {
  if (!canMoveGroup(config, groupId, newParentId)) return config

  const target = config.groups.find((g) => g.id === groupId)
  if (!target || target.parentId === newParentId) return config

  return {
    groups: config.groups.map((g) =>
      g.id === groupId ? { ...g, parentId: newParentId } : g
    ),
    assignments: { ...config.assignments }
  }
}

export function assignAssetToGroup(
  config: SectionGroupsConfig,
  assetId: string,
  groupId: string | null
): SectionGroupsConfig {
  return assignAssetsToGroup(config, [assetId], groupId)
}

export function assignAssetsToGroup(
  config: SectionGroupsConfig,
  assetIds: readonly string[],
  groupId: string | null
): SectionGroupsConfig {
  if (assetIds.length === 0) return config

  if (groupId !== null && !config.groups.some((g) => g.id === groupId)) {
    return config
  }

  let changed = false
  const nextAssignments = { ...config.assignments }

  for (const assetId of assetIds) {
    if (groupId === null) {
      if (assetId in nextAssignments) {
        delete nextAssignments[assetId]
        changed = true
      }
    } else if (nextAssignments[assetId] !== groupId) {
      nextAssignments[assetId] = groupId
      changed = true
    }
  }

  if (!changed) return config

  return {
    groups: [...config.groups],
    assignments: nextAssignments
  }
}

export function buildGroupTree(config: SectionGroupsConfig): GroupTreeNode[] {
  const byId = new Map<string, AssetGroup>()
  for (const g of config.groups) {
    byId.set(g.id, g)
  }

  const childrenByParent = new Map<string | null, AssetGroup[]>()
  for (const g of config.groups) {
    const effectiveParentId =
      g.parentId !== null && g.parentId !== g.id && byId.has(g.parentId) ? g.parentId : null
    const list = childrenByParent.get(effectiveParentId) ?? []
    list.push(g)
    childrenByParent.set(effectiveParentId, list)
  }

  for (const list of childrenByParent.values()) {
    list.sort(compareGroups)
  }

  const visited = new Set<string>()

  const buildNode = (group: AssetGroup, depth: number): GroupTreeNode => {
    visited.add(group.id)
    const rawChildren = childrenByParent.get(group.id) ?? []
    const children: GroupTreeNode[] = []
    for (const child of rawChildren) {
      if (!visited.has(child.id)) {
        children.push(buildNode(child, depth + 1))
      }
    }
    return { group, depth, children }
  }

  const roots: GroupTreeNode[] = []
  for (const rootGroup of childrenByParent.get(null) ?? []) {
    if (!visited.has(rootGroup.id)) {
      roots.push(buildNode(rootGroup, 0))
    }
  }

  // Fallback for any groups trapped in an invalid persisted cycle
  const remaining = config.groups.filter((g) => !visited.has(g.id)).sort(compareGroups)
  for (const g of remaining) {
    if (!visited.has(g.id)) {
      roots.push(buildNode(g, 0))
    }
  }

  return roots
}

export function flattenGroupOptions(config: SectionGroupsConfig): GroupOption[] {
  const tree = buildGroupTree(config)
  const options: GroupOption[] = []

  const walk = (nodes: GroupTreeNode[], prefix: string[]): void => {
    for (const node of nodes) {
      const nextPath = [...prefix, node.group.name]
      options.push({
        id: node.group.id,
        name: node.group.name,
        depth: node.depth,
        pathLabel: nextPath.join(' / ')
      })
      walk(node.children, nextPath)
    }
  }

  walk(tree, [])
  return options
}

export function countSubtreeAssets(
  node: GroupTreeNode,
  itemsByGroup: Map<string, readonly unknown[]> | Record<string, readonly unknown[]>
): number {
  const direct =
    itemsByGroup instanceof Map
      ? (itemsByGroup.get(node.group.id)?.length ?? 0)
      : (itemsByGroup[node.group.id]?.length ?? 0)

  let total = direct
  for (const child of node.children) {
    total += countSubtreeAssets(child, itemsByGroup)
  }
  return total
}
