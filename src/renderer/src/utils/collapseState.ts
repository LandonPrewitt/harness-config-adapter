import type { AssetGroup } from '@shared/ipc'
import type { GroupTreeNode } from './assetGroups'

export interface CollapseAllPart {
  count: number
  anyExpanded: boolean
}

export interface CollapseAllSummary {
  hasCollapsible: boolean
  anyExpanded: boolean
}

/**
 * A group tree has at least one visibly expanded group iff at least one root
 * node is not collapsed. If every root node is collapsed, all nested subgroups
 * are hidden inside collapsed ancestors as well.
 */
export function hasAnyExpandedGroup(
  tree: readonly GroupTreeNode[],
  collapsed: Record<string, boolean>
): boolean {
  return tree.some((root) => !collapsed[root.group.id])
}

/**
 * Returns a collapsed-state map marking every group (including nested subgroups)
 * as collapsed.
 */
export function buildCollapsedAllGroupsMap(
  groups: readonly AssetGroup[]
): Record<string, boolean> {
  const next: Record<string, boolean> = {}
  for (const group of groups) {
    next[group.id] = true
  }
  return next
}

/**
 * Returns a collapsed-state map with all groups expanded.
 */
export function buildExpandedAllGroupsMap(): Record<string, boolean> {
  return {}
}

/**
 * For expansion maps where `true` means expanded and falsy means collapsed
 * (e.g. `expandedSkills`, `expandedPlugins`).
 */
export function hasAnyExpandedByKey(
  ids: readonly string[],
  expandedMap: Record<string, boolean>
): boolean {
  return ids.some((id) => Boolean(expandedMap[id]))
}

export function buildExpandedAllByKeyMap(ids: readonly string[]): Record<string, boolean> {
  const next: Record<string, boolean> = {}
  for (const id of ids) {
    next[id] = true
  }
  return next
}

export function buildCollapsedAllByKeyMap(): Record<string, boolean> {
  return {}
}

/**
 * For collapse maps where `true` means collapsed and falsy means expanded
 * (e.g. `collapsedRepos`).
 */
export function hasAnyExpandedInCollapsedMap(
  ids: readonly string[],
  collapsedMap: Record<string, boolean>
): boolean {
  return ids.some((id) => !collapsedMap[id])
}

export function buildCollapsedAllInCollapsedMap(ids: readonly string[]): Record<string, boolean> {
  const next: Record<string, boolean> = {}
  for (const id of ids) {
    next[id] = true
  }
  return next
}

export function buildExpandedAllInCollapsedMap(): Record<string, boolean> {
  return {}
}

/**
 * Returns true if at least one collapsible source in the current view/sub-tab
 * has one or more items.
 */
export function hasAnyCollapsible(counts: readonly number[]): boolean {
  return counts.some((count) => count > 0)
}

/**
 * Aggregates one or more collapsible sources in the current view/sub-tab into
 * a single visibility + auto-toggle state.
 */
export function computeCollapseAllSummary(
  parts: readonly CollapseAllPart[]
): CollapseAllSummary {
  let hasCollapsible = false
  let anyExpanded = false

  for (const part of parts) {
    if (part.count > 0) {
      hasCollapsible = true
      if (part.anyExpanded) {
        anyExpanded = true
      }
    }
  }

  return { hasCollapsible, anyExpanded }
}
