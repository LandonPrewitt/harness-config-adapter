import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { SyncPlanPreview } from '../../src/shared/ipc'
import {
  resolveInitialPreviewFilter,
  SyncPreviewModal
} from '../../src/renderer/src/components/SyncPreviewModal'

vi.mock('../../src/renderer/src/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/renderer/src/components/ui')>()),
  AnimatedModal: ({ open, children }: React.PropsWithChildren<{ open: boolean }>) =>
    open ? children : null
}))

function makeMixedPlan(includeConflicts: boolean): SyncPlanPreview {
  const createItem = {
    id: 'create-1',
    harnessId: 'claude-code',
    harnessName: 'Claude Code',
    kind: 'skill' as const,
    assetId: 'fresh-skill',
    action: 'create' as const,
    reason: 'Link skill',
    targetPath: '/tmp/.claude/skills/fresh-skill'
  }
  const conflictItems = includeConflicts
    ? [
        {
          id: 'conflict-1',
          harnessId: 'cursor',
          harnessName: 'Cursor',
          kind: 'skill' as const,
          assetId: 'dup-skill',
          action: 'conflict' as const,
          reason: 'Local duplicate',
          targetPath: '/tmp/.cursor/skills/dup-skill'
        }
      ]
    : []
  const items = [createItem, ...conflictItems]
  return {
    planId: 'plan-mixed',
    createdAt: '2026-01-01T00:00:00.000Z',
    items,
    conflicts: conflictItems.map(({ id, harnessId, harnessName, kind, assetId, targetPath, reason }) => ({
      id,
      harnessId,
      harnessName,
      kind,
      assetId,
      targetPath,
      reason
    })),
    summary: {
      toCreate: 1,
      toUpdate: 0,
      unchanged: 0,
      conflicts: conflictItems.length
    }
  }
}

describe('resolveInitialPreviewFilter', () => {
  it('defaults to all when plan is null or filter is omitted', () => {
    expect(resolveInitialPreviewFilter(null, 'conflict')).toBe('all')
    expect(resolveInitialPreviewFilter(makeMixedPlan(true))).toBe('all')
    expect(resolveInitialPreviewFilter(makeMixedPlan(true), 'all')).toBe('all')
  })

  it('uses conflict filter only when conflicts exist in the plan', () => {
    expect(resolveInitialPreviewFilter(makeMixedPlan(true), 'conflict')).toBe('conflict')
    expect(resolveInitialPreviewFilter(makeMixedPlan(false), 'conflict')).toBe('all')
  })
})

describe('SyncPreviewModal conflict focus', () => {
  it('opens focused on conflicts when initialFilter is conflict and conflicts exist', () => {
    const html = renderToStaticMarkup(
      createElement(SyncPreviewModal, {
        plan: makeMixedPlan(true),
        initialFilter: 'conflict',
        applying: false,
        onConfirm: vi.fn(),
        onResolveConflict: vi.fn(),
        onClose: vi.fn()
      })
    )
    expect(html).toContain('dup-skill')
    expect(html).not.toContain('fresh-skill')
    expect(html).toContain('aria-pressed="true"')
  })

  it('falls back to showing all changes when initialFilter is conflict but none remain', () => {
    const html = renderToStaticMarkup(
      createElement(SyncPreviewModal, {
        plan: makeMixedPlan(false),
        initialFilter: 'conflict',
        applying: false,
        onConfirm: vi.fn(),
        onResolveConflict: vi.fn(),
        onClose: vi.fn()
      })
    )
    expect(html).toContain('fresh-skill')
    expect(html).not.toContain('No matching items.')
  })
})
