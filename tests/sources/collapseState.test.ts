import { describe, expect, it } from 'vitest'
import { buildGroupTree, createGroup, deleteGroup } from '../../src/renderer/src/utils/assetGroups'
import {
  buildCollapsedAllByKeyMap,
  buildCollapsedAllGroupsMap,
  buildCollapsedAllInCollapsedMap,
  buildExpandedAllByKeyMap,
  buildExpandedAllGroupsMap,
  buildExpandedAllInCollapsedMap,
  computeCollapseAllSummary,
  hasAnyCollapsible,
  hasAnyExpandedByKey,
  hasAnyExpandedGroup,
  hasAnyExpandedInCollapsedMap
} from '../../src/renderer/src/utils/collapseState'
import type { SectionGroupsConfig } from '../../src/shared/ipc'

describe('collapseState utilities', () => {
  it('tracks visibly expanded state across flat and nested group trees', () => {
    const config: SectionGroupsConfig = {
      groups: [
        { id: 'root-a', name: 'Root A', parentId: null },
        { id: 'child-a1', name: 'Child A1', parentId: 'root-a' },
        { id: 'grandchild-a1', name: 'Grandchild A1', parentId: 'child-a1' },
        { id: 'root-b', name: 'Root B', parentId: null }
      ],
      assignments: {}
    }
    const tree = buildGroupTree(config)

    // Default state: all expanded
    expect(hasAnyExpandedGroup(tree, {})).toBe(true)

    // Collapsing only one root leaves the other root expanded
    expect(hasAnyExpandedGroup(tree, { 'root-a': true })).toBe(true)

    // Collapsing all roots means nothing is visibly expanded even if nested flags are unset
    expect(hasAnyExpandedGroup(tree, { 'root-a': true, 'root-b': true })).toBe(false)

    // Collapsing all groups marks root and every nested subgroup as collapsed
    const allCollapsed = buildCollapsedAllGroupsMap(config.groups)
    expect(allCollapsed).toEqual({
      'root-a': true,
      'child-a1': true,
      'grandchild-a1': true,
      'root-b': true
    })
    expect(hasAnyExpandedGroup(tree, allCollapsed)).toBe(false)

    // Expanding a single root immediately reports an expanded group
    const oneExpanded = { ...allCollapsed, 'root-a': false }
    expect(hasAnyExpandedGroup(tree, oneExpanded)).toBe(true)

    // Expanding all clears all collapsed flags (including nested subgroups)
    const allExpanded = buildExpandedAllGroupsMap()
    expect(allExpanded).toEqual({})
    expect(hasAnyExpandedGroup(tree, allExpanded)).toBe(true)
  })

  it('stays in sync when groups are created or deleted', () => {
    const base: SectionGroupsConfig = {
      groups: [
        { id: 'g1', name: 'Group 1', parentId: null },
        { id: 'g2', name: 'Group 2', parentId: null }
      ],
      assignments: {}
    }
    const collapsed = buildCollapsedAllGroupsMap(base.groups)
    expect(hasAnyExpandedGroup(buildGroupTree(base), collapsed)).toBe(false)

    // Creating a new root group starts expanded
    const afterCreate = createGroup(base, 'Group 3', null)
    expect(hasAnyExpandedGroup(buildGroupTree(afterCreate), collapsed)).toBe(true)

    // Deleting the only expanded group returns to all-collapsed
    const newGroup = afterCreate.groups.find((g) => g.name === 'Group 3')!
    const afterDelete = deleteGroup(afterCreate, newGroup.id)
    expect(hasAnyExpandedGroup(buildGroupTree(afterDelete), collapsed)).toBe(false)

    // Empty group list has no expanded groups
    expect(hasAnyExpandedGroup(buildGroupTree({ groups: [], assignments: {} }), {})).toBe(false)
  })

  it('handles expansion-by-key maps for individual item drawers (skills/plugins)', () => {
    const ids = ['skill-a', 'skill-b', 'skill-c']

    expect(hasAnyExpandedByKey(ids, {})).toBe(false)
    expect(hasAnyExpandedByKey(ids, { 'skill-b': true })).toBe(true)
    // Stale keys for removed items do not count as expanded
    expect(hasAnyExpandedByKey(ids, { 'deleted-skill': true })).toBe(false)

    const allExpanded = buildExpandedAllByKeyMap(ids)
    expect(allExpanded).toEqual({
      'skill-a': true,
      'skill-b': true,
      'skill-c': true
    })
    expect(hasAnyExpandedByKey(ids, allExpanded)).toBe(true)

    const allCollapsed = buildCollapsedAllByKeyMap()
    expect(allCollapsed).toEqual({})
    expect(hasAnyExpandedByKey(ids, allCollapsed)).toBe(false)
  })

  it('handles collapse-by-key maps for cloned repo cards', () => {
    const slugs = ['owner-repo-1', 'owner-repo-2']

    // Default state: repo cards start expanded
    expect(hasAnyExpandedInCollapsedMap(slugs, {})).toBe(true)
    expect(hasAnyExpandedInCollapsedMap(slugs, { 'owner-repo-1': true })).toBe(true)

    const allCollapsed = buildCollapsedAllInCollapsedMap(slugs)
    expect(allCollapsed).toEqual({
      'owner-repo-1': true,
      'owner-repo-2': true
    })
    expect(hasAnyExpandedInCollapsedMap(slugs, allCollapsed)).toBe(false)

    const allExpanded = buildExpandedAllInCollapsedMap()
    expect(allExpanded).toEqual({})
    expect(hasAnyExpandedInCollapsedMap(slugs, allExpanded)).toBe(true)
  })

  it('aggregates multiple collapsible sources into a single summary', () => {
    // Nothing collapsible -> hide button
    expect(
      computeCollapseAllSummary([
        { count: 0, anyExpanded: false },
        { count: 0, anyExpanded: true }
      ])
    ).toEqual({ hasCollapsible: false, anyExpanded: false })

    // Groups collapsed, but one skill/plugin drawer open -> show "Collapse All"
    expect(
      computeCollapseAllSummary([
        { count: 2, anyExpanded: false },
        { count: 4, anyExpanded: true }
      ])
    ).toEqual({ hasCollapsible: true, anyExpanded: true })

    // Groups expanded, all drawers closed -> show "Collapse All"
    expect(
      computeCollapseAllSummary([
        { count: 2, anyExpanded: true },
        { count: 4, anyExpanded: false }
      ])
    ).toEqual({ hasCollapsible: true, anyExpanded: true })

    // Everything collapsed -> show "Expand All"
    expect(
      computeCollapseAllSummary([
        { count: 2, anyExpanded: false },
        { count: 4, anyExpanded: false }
      ])
    ).toEqual({ hasCollapsible: true, anyExpanded: false })

    // No groups, but items with drawers all closed -> show "Expand All"
    expect(
      computeCollapseAllSummary([
        { count: 0, anyExpanded: false },
        { count: 3, anyExpanded: false }
      ])
    ).toEqual({ hasCollapsible: true, anyExpanded: false })
  })

  it('determines whether any collapsible items exist across one or more sources', () => {
    expect(hasAnyCollapsible([])).toBe(false)
    expect(hasAnyCollapsible([0])).toBe(false)
    expect(hasAnyCollapsible([0, 0])).toBe(false)
    expect(hasAnyCollapsible([1])).toBe(true)
    expect(hasAnyCollapsible([0, 3])).toBe(true)
    expect(hasAnyCollapsible([2, 0])).toBe(true)
  })

  it('supports independent Expand All and Collapse All from partially expanded states', () => {
    const config: SectionGroupsConfig = {
      groups: [
        { id: 'root-a', name: 'Root A', parentId: null },
        { id: 'child-a1', name: 'Child A1', parentId: 'root-a' },
        { id: 'root-b', name: 'Root B', parentId: null }
      ],
      assignments: {}
    }
    const tree = buildGroupTree(config)

    // Partially expanded groups: root-a open with child-a1 closed, root-b closed
    const partiallyCollapsedGroups = { 'child-a1': true, 'root-b': true }
    expect(hasAnyExpandedGroup(tree, partiallyCollapsedGroups)).toBe(true)

    // Expand All expands every group including nested subgroups
    const expandedGroups = buildExpandedAllGroupsMap()
    expect(expandedGroups).toEqual({})
    expect(hasAnyExpandedGroup(tree, expandedGroups)).toBe(true)

    // Collapse All collapses every group including nested subgroups
    const collapsedGroups = buildCollapsedAllGroupsMap(config.groups)
    expect(collapsedGroups).toEqual({
      'root-a': true,
      'child-a1': true,
      'root-b': true
    })
    expect(hasAnyExpandedGroup(tree, collapsedGroups)).toBe(false)

    // Partially expanded drawers: one open, two closed
    const itemIds = ['item-1', 'item-2', 'item-3']
    expect(hasAnyExpandedByKey(itemIds, { 'item-1': true })).toBe(true)
    expect(buildExpandedAllByKeyMap(itemIds)).toEqual({
      'item-1': true,
      'item-2': true,
      'item-3': true
    })
    expect(buildCollapsedAllByKeyMap()).toEqual({})

    // Partially collapsed repos: one collapsed, one open
    const repoSlugs = ['repo-a', 'repo-b']
    expect(hasAnyExpandedInCollapsedMap(repoSlugs, { 'repo-a': true })).toBe(true)
    expect(buildExpandedAllInCollapsedMap()).toEqual({})
    expect(buildCollapsedAllInCollapsedMap(repoSlugs)).toEqual({
      'repo-a': true,
      'repo-b': true
    })
  })
})
