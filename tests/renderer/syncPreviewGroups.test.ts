import { describe, expect, it } from 'vitest'
import type { SyncPlanItem } from '../../src/shared/ipc'
import {
  getSyncGroupActionLabel,
  groupSyncPlanItems
} from '../../src/renderer/src/utils/syncPreviewGroups'

function makeItem(overrides: Partial<SyncPlanItem> = {}): SyncPlanItem {
  const harnessId = overrides.harnessId ?? 'claude-code'
  const kind = overrides.kind ?? 'skill'
  const assetId = overrides.assetId ?? 'my-skill'
  const action = overrides.action ?? 'create'
  return {
    id: `${harnessId}:${kind}:${assetId}:${action}`,
    harnessId,
    harnessName: overrides.harnessName ?? 'Claude Code',
    kind,
    assetId,
    action,
    reason: overrides.reason ?? 'Link skill.',
    targetPath: overrides.targetPath ?? `/home/user/.${harnessId}/${kind}s/${assetId}`,
    ...overrides
  }
}

describe('groupSyncPlanItems', () => {
  it('groups identical config items across harnesses into one row and preserves harness order', () => {
    const items: SyncPlanItem[] = [
      makeItem({ harnessId: 'claude-code', harnessName: 'Claude Code', assetId: 'design-skill' }),
      makeItem({ harnessId: 'codex-cli', harnessName: 'OpenAI Codex CLI', assetId: 'design-skill' }),
      makeItem({ harnessId: 'cursor', harnessName: 'Cursor', assetId: 'design-skill' })
    ]

    const groups = groupSyncPlanItems(items)
    expect(groups).toHaveLength(1)
    expect(groups[0].kind).toBe('skill')
    expect(groups[0].action).toBe('create')
    expect(groups[0].displayName).toBe('design-skill')
    expect(groups[0].items).toHaveLength(3)
    expect(groups[0].harnesses.map((h) => h.harnessId)).toEqual([
      'claude-code',
      'codex-cli',
      'cursor'
    ])
  })

  it('keeps different actions for the same config in distinct rows', () => {
    const items: SyncPlanItem[] = [
      makeItem({ harnessId: 'claude-code', harnessName: 'Claude Code', action: 'create' }),
      makeItem({ harnessId: 'codex-cli', harnessName: 'OpenAI Codex CLI', action: 'create' }),
      makeItem({ harnessId: 'cursor', harnessName: 'Cursor', action: 'update' }),
      makeItem({ harnessId: 'gemini-cli', harnessName: 'Gemini CLI', action: 'conflict' })
    ]

    const groups = groupSyncPlanItems(items)
    expect(groups).toHaveLength(3)
    expect(groups.map((g) => [g.action, g.harnesses.map((h) => h.harnessId)])).toEqual([
      ['create', ['claude-code', 'codex-cli']],
      ['update', ['cursor']],
      ['conflict', ['gemini-cli']]
    ])
  })

  it('groups global instructions across different native filenames under Global instructions', () => {
    const items: SyncPlanItem[] = [
      makeItem({
        kind: 'instruction',
        assetId: 'CLAUDE.md',
        action: 'update',
        harnessId: 'claude-code',
        harnessName: 'Claude Code',
        targetPath: '/home/user/.claude/CLAUDE.md'
      }),
      makeItem({
        kind: 'instruction',
        assetId: 'AGENTS.md',
        action: 'update',
        harnessId: 'codex-cli',
        harnessName: 'OpenAI Codex CLI',
        targetPath: '/home/user/.codex/AGENTS.md'
      }),
      makeItem({
        kind: 'instruction',
        assetId: 'GEMINI.md',
        action: 'update',
        harnessId: 'gemini-cli',
        harnessName: 'Gemini CLI',
        targetPath: '/home/user/.gemini/GEMINI.md'
      })
    ]

    const groups = groupSyncPlanItems(items)
    expect(groups).toHaveLength(1)
    expect(groups[0].displayName).toBe('Global instructions')
    expect(groups[0].harnesses.map((h) => h.harnessId)).toEqual([
      'claude-code',
      'codex-cli',
      'gemini-cli'
    ])
    expect(groups[0].items.map((item) => item.targetPath)).toEqual([
      '/home/user/.claude/CLAUDE.md',
      '/home/user/.codex/AGENTS.md',
      '/home/user/.gemini/GEMINI.md'
    ])
  })

  it('keeps the native instruction filename when all grouped items share the same filename', () => {
    const items: SyncPlanItem[] = [
      makeItem({
        kind: 'instruction',
        assetId: 'AGENTS.md',
        action: 'create',
        harnessId: 'codex-cli',
        harnessName: 'OpenAI Codex CLI',
        targetPath: '/home/user/.codex/AGENTS.md'
      }),
      makeItem({
        kind: 'instruction',
        assetId: 'AGENTS.md',
        action: 'create',
        harnessId: 'opencode',
        harnessName: 'OpenCode',
        targetPath: '/home/user/.config/opencode/AGENTS.md'
      })
    ]

    const groups = groupSyncPlanItems(items)
    expect(groups).toHaveLength(1)
    expect(groups[0].displayName).toBe('AGENTS.md')
    expect(groups[0].harnesses).toHaveLength(2)
  })

  it('groups skip items only when they share the same reason', () => {
    const items: SyncPlanItem[] = [
      makeItem({
        kind: 'mcp',
        assetId: 'broken-server',
        action: 'skip',
        reason: 'Invalid MCP URL',
        harnessId: 'claude-code',
        harnessName: 'Claude Code'
      }),
      makeItem({
        kind: 'mcp',
        assetId: 'broken-server',
        action: 'skip',
        reason: 'Invalid MCP URL',
        harnessId: 'cursor',
        harnessName: 'Cursor'
      }),
      makeItem({
        kind: 'mcp',
        assetId: 'broken-server',
        action: 'skip',
        reason: 'Cannot safely parse or read the harness configuration.',
        harnessId: 'windsurf',
        harnessName: 'Windsurf'
      })
    ]

    const groups = groupSyncPlanItems(items)
    expect(groups).toHaveLength(2)
    expect(groups[0].sharedReason).toBe('Invalid MCP URL')
    expect(groups[0].harnesses.map((h) => h.harnessId)).toEqual(['claude-code', 'cursor'])
    expect(groups[1].sharedReason).toBe('Cannot safely parse or read the harness configuration.')
    expect(groups[1].harnesses.map((h) => h.harnessId)).toEqual(['windsurf'])
  })

  it('deduplicates repeated harness entries in a group while preserving all target items', () => {
    const items: SyncPlanItem[] = [
      makeItem({
        id: 'opencode-legacy',
        kind: 'plugin',
        assetId: 'caveman',
        action: 'remove',
        harnessId: 'opencode',
        harnessName: 'OpenCode',
        targetPath: '/home/user/.config/opencode/opencode.json'
      }),
      makeItem({
        id: 'opencode-dir',
        kind: 'plugin',
        assetId: 'caveman',
        action: 'remove',
        harnessId: 'opencode',
        harnessName: 'OpenCode',
        targetPath: '/home/user/.config/opencode/plugins/caveman'
      }),
      makeItem({
        id: 'claude-dir',
        kind: 'plugin',
        assetId: 'caveman',
        action: 'remove',
        harnessId: 'claude-code',
        harnessName: 'Claude Code',
        targetPath: '/home/user/.claude/skills/caveman'
      })
    ]

    const groups = groupSyncPlanItems(items)
    expect(groups).toHaveLength(1)
    expect(groups[0].items).toHaveLength(3)
    expect(groups[0].harnesses.map((h) => h.harnessId)).toEqual(['opencode', 'claude-code'])
    expect(groups[0].harnesses[0].items.map((item) => item.targetPath)).toEqual([
      '/home/user/.config/opencode/opencode.json',
      '/home/user/.config/opencode/plugins/caveman'
    ])
  })

  it('groups multi-harness conflicts into one group while retaining individual conflict items', () => {
    const items: SyncPlanItem[] = [
      makeItem({
        id: 'conflict-claude',
        kind: 'skill',
        assetId: 'shared-skill',
        action: 'conflict',
        harnessId: 'claude-code',
        harnessName: 'Claude Code'
      }),
      makeItem({
        id: 'conflict-cursor',
        kind: 'skill',
        assetId: 'shared-skill',
        action: 'conflict',
        harnessId: 'cursor',
        harnessName: 'Cursor'
      })
    ]

    const groups = groupSyncPlanItems(items)
    expect(groups).toHaveLength(1)
    expect(groups[0].action).toBe('conflict')
    expect(groups[0].items.map((item) => item.id)).toEqual(['conflict-claude', 'conflict-cursor'])
    expect(groups[0].harnesses.map((h) => h.harnessId)).toEqual(['claude-code', 'cursor'])
  })

  it('orders groups by canonical kind while preserving first-seen order within each kind', () => {
    const items: SyncPlanItem[] = [
      makeItem({ kind: 'mcp', assetId: 'github', harnessId: 'cline', harnessName: 'Cline' }),
      makeItem({ kind: 'instruction', assetId: 'CLAUDE.md', harnessId: 'claude-code', harnessName: 'Claude Code' }),
      makeItem({ kind: 'plugin', assetId: 'ctx', harnessId: 'claude-code', harnessName: 'Claude Code' }),
      makeItem({ kind: 'agent', assetId: 'reviewer.md', harnessId: 'claude-code', harnessName: 'Claude Code' }),
      makeItem({ kind: 'skill', assetId: 'zeta', harnessId: 'claude-code', harnessName: 'Claude Code' }),
      makeItem({ kind: 'skill', assetId: 'alpha', harnessId: 'claude-code', harnessName: 'Claude Code' })
    ]

    const groups = groupSyncPlanItems(items)
    expect(groups.map((g) => `${g.kind}:${g.displayName}`)).toEqual([
      'skill:zeta',
      'skill:alpha',
      'agent:reviewer.md',
      'plugin:ctx',
      'instruction:CLAUDE.md',
      'mcp:github'
    ])
  })
})

describe('getSyncGroupActionLabel', () => {
  it('pluralizes skill and agent link labels when multiple harnesses are grouped', () => {
    expect(getSyncGroupActionLabel('skill', 'create', 1)).toBe('Link to harness')
    expect(getSyncGroupActionLabel('skill', 'create', 3)).toBe('Link to harnesses')
    expect(getSyncGroupActionLabel('agent', 'update', 1)).toBe('Refresh link')
    expect(getSyncGroupActionLabel('agent', 'update', 2)).toBe('Refresh links')
    expect(getSyncGroupActionLabel('mcp', 'create', 4)).toBe('Add server')
    expect(getSyncGroupActionLabel('plugin', 'remove', 2)).toBe('Remove plugin')
    expect(getSyncGroupActionLabel('instruction', 'update', 3)).toBe('Update block')
    expect(getSyncGroupActionLabel('skill', 'conflict', 2)).toBe('Conflict (skipped)')
    expect(getSyncGroupActionLabel('mcp', 'skip', 2)).toBe('Skipped')
    expect(getSyncGroupActionLabel('skill', 'unchanged', 5)).toBe('Up to date')
  })
})
