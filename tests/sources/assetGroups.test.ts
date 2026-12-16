import { describe, expect, it } from 'vitest'
import {
  EMPTY_SECTION_GROUPS,
  assignAssetToGroup,
  assignAssetsToGroup,
  buildGroupTree,
  canMoveGroup,
  countSubtreeAssets,
  createGroup,
  deleteGroup,
  flattenGroupOptions,
  moveGroup,
  renameGroup
} from '../../src/renderer/src/utils/assetGroups'
import type { SectionGroupsConfig } from '../../src/shared/ipc'
import {
  autoAssignRepoAssetToGroup,
  unassignAssetFromGroups
} from '../../src/core/groups/autoGroup'

describe('assetGroups utilities', () => {
  it('creates root and nested groups immutably and ignores blank names', () => {
    const unchanged = createGroup(EMPTY_SECTION_GROUPS, '   ')
    expect(unchanged).toBe(EMPTY_SECTION_GROUPS)
    expect(unchanged.groups).toHaveLength(0)

    const withRoot = createGroup(EMPTY_SECTION_GROUPS, '  Frontend  ')
    expect(EMPTY_SECTION_GROUPS.groups).toHaveLength(0)
    expect(withRoot.groups).toHaveLength(1)
    expect(withRoot.groups[0].name).toBe('Frontend')
    expect(withRoot.groups[0].parentId).toBeNull()

    const rootId = withRoot.groups[0].id
    const withChild = createGroup(withRoot, 'React', rootId)
    expect(withChild.groups).toHaveLength(2)
    expect(withChild.groups[1].name).toBe('React')
    expect(withChild.groups[1].parentId).toBe(rootId)

    // Unknown parentId falls back to root
    const withUnknownParent = createGroup(withChild, 'Orphaned Create', 'does-not-exist')
    expect(withUnknownParent.groups[2].parentId).toBeNull()
  })

  it('renames a group and ignores empty names or missing ids', () => {
    const base: SectionGroupsConfig = {
      groups: [{ id: 'g1', name: 'Old', parentId: null }],
      assignments: {}
    }

    expect(renameGroup(base, 'g1', '  ')).toBe(base)
    expect(renameGroup(base, 'missing', 'New')).toBe(base)

    const renamed = renameGroup(base, 'g1', '  New Name  ')
    expect(renamed.groups[0].name).toBe('New Name')
    expect(base.groups[0].name).toBe('Old')
  })

  it('deletes a root group and promotes children to root while ungrouping direct items', () => {
    const base: SectionGroupsConfig = {
      groups: [
        { id: 'root', name: 'Root', parentId: null },
        { id: 'child', name: 'Child', parentId: 'root' }
      ],
      assignments: {
        'skill-a': 'root',
        'skill-b': 'child'
      }
    }

    const after = deleteGroup(base, 'root')
    expect(after.groups).toEqual([{ id: 'child', name: 'Child', parentId: null }])
    expect(after.assignments).toEqual({ 'skill-b': 'child' })
  })

  it('deletes a nested group and promotes its direct children and items to its parent', () => {
    const base: SectionGroupsConfig = {
      groups: [
        { id: 'root', name: 'Root', parentId: null },
        { id: 'mid', name: 'Mid', parentId: 'root' },
        { id: 'leaf', name: 'Leaf', parentId: 'mid' }
      ],
      assignments: {
        'item-mid': 'mid',
        'item-leaf': 'leaf',
        'item-root': 'root'
      }
    }

    const after = deleteGroup(base, 'mid')
    expect(after.groups).toEqual([
      { id: 'root', name: 'Root', parentId: null },
      { id: 'leaf', name: 'Leaf', parentId: 'root' }
    ])
    expect(after.assignments).toEqual({
      'item-mid': 'root',
      'item-leaf': 'leaf',
      'item-root': 'root'
    })
  })

  it('validates moves and prevents cycles (self or descendant)', () => {
    const base: SectionGroupsConfig = {
      groups: [
        { id: 'a', name: 'A', parentId: null },
        { id: 'b', name: 'B', parentId: 'a' },
        { id: 'c', name: 'C', parentId: 'b' },
        { id: 'd', name: 'D', parentId: null }
      ],
      assignments: {}
    }

    expect(canMoveGroup(base, 'a', 'a')).toBe(false)
    expect(canMoveGroup(base, 'a', 'b')).toBe(false)
    expect(canMoveGroup(base, 'a', 'c')).toBe(false)
    expect(canMoveGroup(base, 'a', 'd')).toBe(true)
    expect(canMoveGroup(base, 'c', null)).toBe(true)
    expect(canMoveGroup(base, 'missing', 'd')).toBe(false)
    expect(canMoveGroup(base, 'a', 'missing')).toBe(false)

    // Disallowed move returns same config
    expect(moveGroup(base, 'a', 'c')).toBe(base)

    // Allowed move updates parentId
    const moved = moveGroup(base, 'b', 'd')
    expect(moved.groups.find((g) => g.id === 'b')?.parentId).toBe('d')

    // Move to root
    const toRoot = moveGroup(moved, 'b', null)
    expect(toRoot.groups.find((g) => g.id === 'b')?.parentId).toBeNull()
  })

  it('assigns and unassigns assets cleanly', () => {
    const base: SectionGroupsConfig = {
      groups: [
        { id: 'g1', name: 'G1', parentId: null },
        { id: 'g2', name: 'G2', parentId: null }
      ],
      assignments: {}
    }

    const assigned = assignAssetToGroup(base, 'skill-1', 'g1')
    expect(assigned.assignments['skill-1']).toBe('g1')

    const reassigned = assignAssetToGroup(assigned, 'skill-1', 'g2')
    expect(reassigned.assignments['skill-1']).toBe('g2')

    const unassigned = assignAssetToGroup(reassigned, 'skill-1', null)
    expect(unassigned.assignments['skill-1']).toBeUndefined()

    // Invalid group id is a no-op
    expect(assignAssetToGroup(base, 'skill-1', 'nonexistent')).toBe(base)
  })

  it('builds an alphabetically sorted tree with orphan fallback and flattens options', () => {
    const base: SectionGroupsConfig = {
      groups: [
        { id: 'g-zeta', name: 'Zeta', parentId: null },
        { id: 'g-alpha', name: 'alpha', parentId: null },
        { id: 'g-child-b', name: 'Beta', parentId: 'g-alpha' },
        { id: 'g-child-a', name: 'aardvark', parentId: 'g-alpha' },
        { id: 'g-grandchild', name: 'Sub', parentId: 'g-child-a' },
        { id: 'g-orphan', name: 'Middle Orphan', parentId: 'deleted-parent' }
      ],
      assignments: {}
    }

    const tree = buildGroupTree(base)
    expect(tree.map((n) => n.group.name)).toEqual(['alpha', 'Middle Orphan', 'Zeta'])
    expect(tree[0].depth).toBe(0)
    expect(tree[0].children.map((n) => n.group.name)).toEqual(['aardvark', 'Beta'])
    expect(tree[0].children[0].depth).toBe(1)
    expect(tree[0].children[0].children.map((n) => n.group.name)).toEqual(['Sub'])
    expect(tree[0].children[0].children[0].depth).toBe(2)

    const options = flattenGroupOptions(base)
    expect(options).toEqual([
      { id: 'g-alpha', name: 'alpha', depth: 0, pathLabel: 'alpha' },
      { id: 'g-child-a', name: 'aardvark', depth: 1, pathLabel: 'alpha / aardvark' },
      { id: 'g-grandchild', name: 'Sub', depth: 2, pathLabel: 'alpha / aardvark / Sub' },
      { id: 'g-child-b', name: 'Beta', depth: 1, pathLabel: 'alpha / Beta' },
      { id: 'g-orphan', name: 'Middle Orphan', depth: 0, pathLabel: 'Middle Orphan' },
      { id: 'g-zeta', name: 'Zeta', depth: 0, pathLabel: 'Zeta' }
    ])
  })

  it('counts total assets across a group and all nested subgroups', () => {
    const base: SectionGroupsConfig = {
      groups: [
        { id: 'root', name: 'Root', parentId: null },
        { id: 'child-1', name: 'Child 1', parentId: 'root' },
        { id: 'child-2', name: 'Child 2', parentId: 'root' },
        { id: 'grandchild', name: 'Grandchild', parentId: 'child-1' }
      ],
      assignments: {}
    }

    const tree = buildGroupTree(base)
    const itemsByGroup = new Map<string, string[]>([
      ['root', ['a']],
      ['child-1', ['b', 'c']],
      ['grandchild', ['d', 'e', 'f']],
      ['child-2', []]
    ])

    expect(countSubtreeAssets(tree[0], itemsByGroup)).toBe(6)
    expect(countSubtreeAssets(tree[0].children[0], itemsByGroup)).toBe(5)
    expect(countSubtreeAssets(tree[0].children[1], itemsByGroup)).toBe(0)
  })

  it('batch-assigns and batch-unassigns multiple assets in a single update', () => {
    const base: SectionGroupsConfig = {
      groups: [
        { id: 'g1', name: 'Slack', parentId: null },
        { id: 'g2', name: 'OpenCLI', parentId: null }
      ],
      assignments: { 'skill-a': 'g1' }
    }

    const moved = assignAssetsToGroup(base, ['skill-a', 'skill-b', 'skill-c'], 'g2')
    expect(moved.assignments).toEqual({
      'skill-a': 'g2',
      'skill-b': 'g2',
      'skill-c': 'g2'
    })

    const ungrouped = assignAssetsToGroup(moved, ['skill-a', 'skill-c'], null)
    expect(ungrouped.assignments).toEqual({ 'skill-b': 'g2' })

    // No-op when all items are already in target group
    expect(assignAssetsToGroup(moved, ['skill-a', 'skill-b'], 'g2')).toBe(moved)
  })

  it('auto-groups repo assets under a repo group and reuses renamed sibling groups', () => {
    // 1. First item from a cloned repo creates a group named after the repo slug
    const afterFirst = autoAssignRepoAssetToGroup(
      undefined,
      'microsoft-playwright-cli',
      'playwright-cli',
      ['playwright-cli', 'dev']
    )
    expect(afterFirst.groups).toHaveLength(1)
    expect(afterFirst.groups[0].name).toBe('microsoft-playwright-cli')
    const repoGroupId = afterFirst.groups[0].id
    expect(afterFirst.assignments['playwright-cli']).toBe(repoGroupId)

    // 2. Second item from the same repo joins the existing group
    const afterSecond = autoAssignRepoAssetToGroup(
      afterFirst,
      'microsoft-playwright-cli',
      'dev',
      ['playwright-cli', 'dev']
    )
    expect(afterSecond.groups).toHaveLength(1)
    expect(afterSecond.assignments['dev']).toBe(repoGroupId)

    // 3. If user renames the group, a new sibling item from the same repo still joins it
    const renamed = renameGroup(afterSecond, repoGroupId, 'playwright')
    const afterThird = autoAssignRepoAssetToGroup(
      renamed,
      'microsoft-playwright-cli',
      'trace-viewer',
      ['playwright-cli', 'dev', 'trace-viewer']
    )
    expect(afterThird.groups).toHaveLength(1)
    expect(afterThird.groups[0].name).toBe('playwright')
    expect(afterThird.assignments['trace-viewer']).toBe(repoGroupId)

    // 4. Unassigning removes only the asset's assignment while keeping the group
    const afterRemove = unassignAssetFromGroups(afterThird, 'dev')
    expect(afterRemove.groups).toHaveLength(1)
    expect(afterRemove.assignments['dev']).toBeUndefined()
    expect(afterRemove.assignments['playwright-cli']).toBe(repoGroupId)
  })
})
