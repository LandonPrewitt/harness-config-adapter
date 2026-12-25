import { describe, expect, it } from 'vitest'
import type { SyncPlanItem, SyncPlanPreview } from '../../src/shared/ipc'
import { getPortableSyncIndicator } from '../../src/renderer/src/utils/portableSyncStatus'
import {
  getSyncCtaIndicator,
  summarizeSyncPlanPending
} from '../../src/renderer/src/utils/proactiveSyncPreview'

function makeItem(action: SyncPlanItem['action'], id: string): SyncPlanItem {
  return {
    id,
    harnessId: 'claude-code',
    harnessName: 'Claude Code',
    kind: 'skill',
    assetId: id,
    action,
    reason: action,
    targetPath: `/tmp/${id}`
  }
}

function makePlan(items: SyncPlanItem[], summaryOverride?: Partial<SyncPlanPreview['summary']>): SyncPlanPreview {
  const conflicts = items
    .filter((i) => i.action === 'conflict')
    .map(({ id, harnessId, harnessName, kind, assetId, targetPath, reason }) => ({
      id,
      harnessId,
      harnessName,
      kind,
      assetId,
      targetPath,
      reason
    }))
  return {
    planId: 'plan-test',
    createdAt: '2026-01-01T00:00:00.000Z',
    items,
    conflicts,
    summary: {
      toCreate: items.filter((i) => i.action === 'create').length,
      toUpdate: items.filter((i) => i.action === 'update' || i.action === 'remove').length,
      unchanged: items.filter((i) => i.action === 'unchanged').length,
      conflicts: conflicts.length,
      ...summaryOverride
    }
  }
}

describe('summarizeSyncPlanPending', () => {
  it('returns empty summary for null or fully up-to-date plans', () => {
    expect(summarizeSyncPlanPending(null)).toEqual({
      actionableChanges: 0,
      conflicts: 0,
      totalPending: 0,
      hasPendingSync: false
    })

    const upToDate = makePlan([makeItem('unchanged', 'a'), makeItem('skip', 'b')])
    expect(summarizeSyncPlanPending(upToDate)).toEqual({
      actionableChanges: 0,
      conflicts: 0,
      totalPending: 0,
      hasPendingSync: false
    })
  })

  it('counts create, update, and remove items without double-counting removals in summary.toUpdate', () => {
    const plan = makePlan([
      makeItem('create', 's1'),
      makeItem('update', 's2'),
      makeItem('remove', 's3'),
      makeItem('unchanged', 's4')
    ])
    expect(summarizeSyncPlanPending(plan)).toEqual({
      actionableChanges: 3,
      conflicts: 0,
      totalPending: 3,
      hasPendingSync: true
    })
  })

  it('accounts for conflicts alongside actionable changes or on their own', () => {
    const conflictsOnly = makePlan([makeItem('conflict', 'c1'), makeItem('conflict', 'c2')])
    expect(summarizeSyncPlanPending(conflictsOnly)).toEqual({
      actionableChanges: 0,
      conflicts: 2,
      totalPending: 2,
      hasPendingSync: true
    })

    const mixed = makePlan([
      makeItem('create', 's1'),
      makeItem('conflict', 'c1')
    ])
    expect(summarizeSyncPlanPending(mixed)).toEqual({
      actionableChanges: 1,
      conflicts: 1,
      totalPending: 2,
      hasPendingSync: true
    })
  })

  it('respects summary counts when items array is sparse', () => {
    const summaryOnly = makePlan([], { toCreate: 2, toUpdate: 1, conflicts: 1 })
    expect(summarizeSyncPlanPending(summaryOnly)).toEqual({
      actionableChanges: 3,
      conflicts: 1,
      totalPending: 4,
      hasPendingSync: true
    })
  })
})

describe('getSyncCtaIndicator', () => {
  it('returns idle state when no proactive run has happened and nothing is out of sync', () => {
    const indicator = getSyncCtaIndicator({
      manualPlanning: false,
      proactivePlanning: false,
      cachedPlan: null,
      scanConflictCount: 0,
      portableIndicator: getPortableSyncIndicator({
        status: 'current',
        token: 't',
        lastSync: 1,
        message: '',
        local: [],
        remote: [],
        localChanges: [],
        remoteChanges: [],
        conflicts: []
      })
    })
    expect(indicator).toEqual({
      state: 'idle',
      disabled: false,
      busy: false,
      label: 'Preview & Sync',
      pendingChangesCount: 0,
      conflictCount: 0,
      showPortableDot: false,
      tooltip: null
    })
  })

  it('disables the button with running state while proactive background preview is active', () => {
    const indicator = getSyncCtaIndicator({
      manualPlanning: false,
      proactivePlanning: true,
      cachedPlan: makePlan([makeItem('create', 's1')]),
      scanConflictCount: 2
    })
    expect(indicator).toEqual({
      state: 'running',
      disabled: true,
      busy: true,
      label: 'Checking sync…',
      pendingChangesCount: 0,
      conflictCount: 0,
      showPortableDot: false,
      tooltip: 'Checking local harnesses for changes…'
    })
  })

  it('surfaces pending sync changes and combines them cleanly with conflicts and portable status', () => {
    const pushIndicator = getPortableSyncIndicator({
      status: 'push',
      token: 't',
      lastSync: 1,
      message: '',
      local: ['mcps.json'],
      remote: [],
      localChanges: [{ path: 'mcps.json', status: 'modified' }],
      remoteChanges: [],
      conflicts: []
    })

    const single = getSyncCtaIndicator({
      manualPlanning: false,
      proactivePlanning: false,
      cachedPlan: makePlan([makeItem('create', 's1')]),
      scanConflictCount: 0
    })
    expect(single.state).toBe('changes-pending')
    expect(single.disabled).toBe(false)
    expect(single.pendingChangesCount).toBe(1)
    expect(single.tooltip).toBe('1 sync change ready — click to review')

    const combined = getSyncCtaIndicator({
      manualPlanning: false,
      proactivePlanning: false,
      cachedPlan: makePlan([
        makeItem('create', 's1'),
        makeItem('update', 's2'),
        makeItem('conflict', 'c1')
      ]),
      scanConflictCount: 0,
      portableIndicator: pushIndicator
    })
    expect(combined.state).toBe('changes-pending')
    expect(combined.pendingChangesCount).toBe(2)
    expect(combined.conflictCount).toBe(1)
    expect(combined.showPortableDot).toBe(true)
    expect(combined.tooltip).toContain('2 sync changes ready — click to review')
    expect(combined.tooltip).toContain('1 conflict needs review')
    expect(combined.tooltip).toContain('Portable Config out of sync')
  })

  it('clears pending indicator when proactive preview confirms everything is up to date', () => {
    const upToDate = getSyncCtaIndicator({
      manualPlanning: false,
      proactivePlanning: false,
      cachedPlan: makePlan([makeItem('unchanged', 's1')]),
      scanConflictCount: 0
    })
    expect(upToDate).toEqual({
      state: 'up-to-date',
      disabled: false,
      busy: false,
      label: 'Preview & Sync',
      pendingChangesCount: 0,
      conflictCount: 0,
      showPortableDot: false,
      tooltip: null
    })
  })
})
