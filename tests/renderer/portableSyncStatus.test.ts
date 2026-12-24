import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ConfigRepoStatus, PortableSyncState, SyncPlanPreview } from '../../src/shared/ipc'
import {
  countMissingConfigSources,
  getPortableSyncIndicator,
  isPortableConnected,
  isPortableOutOfSync
} from '../../src/renderer/src/utils/portableSyncStatus'
import { SyncPreviewModal } from '../../src/renderer/src/components/SyncPreviewModal'
import type { PortableSync } from '../../src/renderer/src/usePortableSync'

vi.mock('../../src/renderer/src/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/renderer/src/components/ui')>()),
  AnimatedModal: ({ open, children }: React.PropsWithChildren<{ open: boolean }>) =>
    open ? children : null
}))

function makePortableState(
  status: PortableSyncState['status'],
  overrides: Partial<PortableSyncState> = {}
): PortableSyncState {
  return {
    status,
    token: 'tok-1',
    lastSync: 12345,
    message: '',
    local: [],
    remote: [],
    localChanges: [],
    remoteChanges: [],
    conflicts: [],
    ...overrides
  }
}

function makePortableSync(
  state?: PortableSyncState,
  busy: PortableSync['busy'] = null
): PortableSync {
  return {
    state,
    busy,
    feedback: undefined,
    lastChecked: undefined,
    preview: false,
    run: vi.fn(),
    clearPreview: vi.fn()
  }
}

function makePlan(actionableCount = 0): SyncPlanPreview {
  const items = Array.from({ length: actionableCount }, (_, i) => ({
    id: `item-${i}`,
    harnessId: 'claude-code',
    harnessName: 'Claude Code',
    kind: 'skill' as const,
    assetId: `skill-${i}`,
    action: 'create' as const,
    reason: 'Link skill',
    targetPath: `/tmp/skill-${i}`
  }))
  return {
    planId: 'plan-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    items,
    conflicts: [],
    summary: {
      toCreate: actionableCount,
      toUpdate: 0,
      unchanged: 0,
      conflicts: 0
    }
  }
}

describe('portableSyncStatus helpers', () => {
  it('detects connected status from state or remoteUrl', () => {
    expect(isPortableConnected(undefined, null)).toBe(false)
    expect(
      isPortableConnected(undefined, { remoteUrl: 'https://example.org/cfg.git' } as ConfigRepoStatus)
    ).toBe(true)
    expect(isPortableConnected(makePortableState('disconnected'), null)).toBe(false)
    expect(isPortableConnected(makePortableState('current'), null)).toBe(true)
    expect(isPortableConnected(makePortableState('push'), null)).toBe(true)
  })

  it('classifies out-of-sync statuses accurately', () => {
    expect(isPortableOutOfSync(undefined)).toBe(false)
    expect(isPortableOutOfSync(makePortableState('disconnected'))).toBe(false)
    expect(isPortableOutOfSync(makePortableState('current'))).toBe(false)
    for (const status of ['push', 'pull', 'restore', 'review', 'conflict', 'error'] as const) {
      expect(isPortableOutOfSync(makePortableState(status))).toBe(true)
    }
  })

  it('produces clear badge, tone, tooltip, and preview action for each status', () => {
    const pushSingle = getPortableSyncIndicator(
      makePortableState('push', {
        localChanges: [{ path: 'mcps.json', status: 'modified' }]
      })
    )
    expect(pushSingle.outOfSync).toBe(true)
    expect(pushSingle.tone).toBe('amber')
    expect(pushSingle.navBadge).toBe('Upload')
    expect(pushSingle.headline).toBe('1 local change to upload')
    expect(pushSingle.tooltip).toContain('1 local change ready to upload')
    expect(pushSingle.previewAction).toBe('push-toggle')

    const pullMulti = getPortableSyncIndicator(
      makePortableState('pull', {
        remoteChanges: [
          { path: 'skills/a/SKILL.md', status: 'added' },
          { path: 'skills/b/SKILL.md', status: 'modified' }
        ]
      })
    )
    expect(pullMulti.navBadge).toBe('Update')
    expect(pullMulti.headline).toBe('2 remote updates available')
    expect(pullMulti.previewAction).toBe('pull')
    expect(pullMulti.previewActionLabel).toBe('Get updates')

    const restore = getPortableSyncIndicator(makePortableState('restore'))
    expect(restore.navBadge).toBe('Restore')
    expect(restore.previewAction).toBe('restore')
    expect(restore.previewActionLabel).toBe('Restore sources')

    const review = getPortableSyncIndicator(makePortableState('review'))
    expect(review.navBadge).toBe('Review')
    expect(review.previewAction).toBe('open-portable')
    expect(review.previewActionLabel).toBe('Review changes')

    const conflict = getPortableSyncIndicator(
      makePortableState('conflict', {
        conflicts: [{ path: 'mcps.json', local: '{}', remote: '{}', editable: true }]
      })
    )
    expect(conflict.navBadge).toBe('Conflict')
    expect(conflict.headline).toBe('1 conflict needs attention')
    expect(conflict.previewAction).toBe('open-portable')
    expect(conflict.previewActionLabel).toBe('Resolve conflicts')

    const error = getPortableSyncIndicator(
      makePortableState('error', { message: 'Remote unreachable' })
    )
    expect(error.tone).toBe('rose')
    expect(error.navBadge).toBe('Error')
    expect(error.tooltip).toContain('Remote unreachable')
    expect(error.previewAction).toBe('retry')
    expect(error.previewActionLabel).toBe('Retry')

    const current = getPortableSyncIndicator(makePortableState('current'))
    expect(current.outOfSync).toBe(false)
    expect(current.tone).toBe('emerald')
    expect(current.navBadge).toBeUndefined()
  })

  it('counts missing config sources across all categories', () => {
    expect(countMissingConfigSources(null)).toBe(0)
    expect(
      countMissingConfigSources({
        missingSkillRepos: ['a'],
        missingPluginRepos: ['b', 'c'],
        missingSkillLinks: ['d'],
        missingPluginLinks: []
      } as unknown as ConfigRepoStatus)
    ).toBe(4)
  })
})

describe('SyncPreviewModal Portable Config integration', () => {
  it('hides the Portable Config section when disconnected', () => {
    const html = renderToStaticMarkup(
      createElement(SyncPreviewModal, {
        plan: makePlan(0),
        applying: false,
        onConfirm: vi.fn(),
        onResolveConflict: vi.fn(),
        onClose: vi.fn(),
        portable: makePortableSync(makePortableState('disconnected')),
        configRepoStatus: null
      })
    )
    expect(html).not.toContain('Portable Config sync status')
    expect(html).toContain('Everything is up to date')
  })

  it('shows Portable Config status and upload toggle for push when connected', () => {
    const html = renderToStaticMarkup(
      createElement(SyncPreviewModal, {
        plan: makePlan(0),
        applying: false,
        onConfirm: vi.fn(),
        onResolveConflict: vi.fn(),
        onClose: vi.fn(),
        portable: makePortableSync(
          makePortableState('push', {
            localChanges: [{ path: 'mcps.json', status: 'modified' }]
          })
        ),
        configRepoStatus: { remoteUrl: 'https://example.org/cfg.git' } as ConfigRepoStatus,
        onPortableAction: vi.fn(),
        onOpenPortableConfig: vi.fn()
      })
    )
    expect(html).toContain('Portable Config sync status')
    expect(html).toContain('1 local change to upload')
    expect(html).toContain('Also upload')
    expect(html).toContain('Harnesses are up to date')
  })

  it('shows Get updates for pull and manual jump-to-review for review/conflict', () => {
    const pullHtml = renderToStaticMarkup(
      createElement(SyncPreviewModal, {
        plan: makePlan(1),
        applying: false,
        onConfirm: vi.fn(),
        onResolveConflict: vi.fn(),
        onClose: vi.fn(),
        portable: makePortableSync(
          makePortableState('pull', {
            remoteChanges: [{ path: 'skills/a/SKILL.md', status: 'added' }]
          })
        ),
        configRepoStatus: { remoteUrl: 'https://example.org/cfg.git' } as ConfigRepoStatus,
        onPortableAction: vi.fn(),
        onOpenPortableConfig: vi.fn()
      })
    )
    expect(pullHtml).toContain('Get updates')

    const reviewHtml = renderToStaticMarkup(
      createElement(SyncPreviewModal, {
        plan: makePlan(0),
        applying: false,
        onConfirm: vi.fn(),
        onResolveConflict: vi.fn(),
        onClose: vi.fn(),
        portable: makePortableSync(makePortableState('review')),
        configRepoStatus: { remoteUrl: 'https://example.org/cfg.git' } as ConfigRepoStatus,
        onPortableAction: vi.fn(),
        onOpenPortableConfig: vi.fn()
      })
    )
    expect(reviewHtml).toContain('Review changes')
    expect(reviewHtml).not.toContain('Also upload')

    const conflictHtml = renderToStaticMarkup(
      createElement(SyncPreviewModal, {
        plan: makePlan(0),
        applying: false,
        onConfirm: vi.fn(),
        onResolveConflict: vi.fn(),
        onClose: vi.fn(),
        portable: makePortableSync(
          makePortableState('conflict', {
            conflicts: [{ path: 'mcps.json', local: '{}', remote: '{}', editable: true }]
          })
        ),
        configRepoStatus: { remoteUrl: 'https://example.org/cfg.git' } as ConfigRepoStatus,
        onPortableAction: vi.fn(),
        onOpenPortableConfig: vi.fn()
      })
    )
    expect(conflictHtml).toContain('Resolve conflicts')
    expect(conflictHtml).not.toContain('Also upload')
  })
})
