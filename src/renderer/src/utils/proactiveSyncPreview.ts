import type { SyncPlanPreview } from '@shared/ipc'
import type { PortableSyncIndicator } from './portableSyncStatus'

export interface SyncPlanPendingSummary {
  actionableChanges: number
  conflicts: number
  totalPending: number
  hasPendingSync: boolean
}

export type ProactiveSyncCtaState = 'idle' | 'running' | 'changes-pending' | 'up-to-date'

export interface SyncCtaIndicator {
  state: ProactiveSyncCtaState
  disabled: boolean
  busy: boolean
  label: string
  pendingChangesCount: number
  conflictCount: number
  showPortableDot: boolean
  tooltip: string | null
}

export function summarizeSyncPlanPending(plan: SyncPlanPreview | null): SyncPlanPendingSummary {
  if (!plan) {
    return {
      actionableChanges: 0,
      conflicts: 0,
      totalPending: 0,
      hasPendingSync: false
    }
  }

  const itemActionable = plan.items.filter(
    (item) => item.action === 'create' || item.action === 'update' || item.action === 'remove'
  ).length
  const summaryActionable = Math.max(0, plan.summary.toCreate) + Math.max(0, plan.summary.toUpdate)
  const actionableChanges = Math.max(summaryActionable, itemActionable)

  const itemConflicts = plan.items.filter((item) => item.action === 'conflict').length
  const conflicts = Math.max(
    Math.max(0, plan.summary.conflicts),
    plan.conflicts.length,
    itemConflicts
  )

  const totalPending = actionableChanges + conflicts

  return {
    actionableChanges,
    conflicts,
    totalPending,
    hasPendingSync: totalPending > 0
  }
}

export function getSyncCtaIndicator(input: {
  baseLabel?: string
  manualPlanning: boolean
  proactivePlanning: boolean
  cachedPlan: SyncPlanPreview | null
  scanConflictCount: number
  portableIndicator?: PortableSyncIndicator
}): SyncCtaIndicator {
  const baseLabel = input.baseLabel ?? 'Preview & Sync'
  const scanConflicts = Math.max(0, input.scanConflictCount)
  const showPortableDot = Boolean(input.portableIndicator?.outOfSync)

  if (input.proactivePlanning) {
    return {
      state: 'running',
      disabled: true,
      busy: true,
      label: 'Checking sync…',
      pendingChangesCount: 0,
      conflictCount: 0,
      showPortableDot: false,
      tooltip: 'Checking local harnesses for changes…'
    }
  }

  if (input.manualPlanning) {
    const tooltipParts = [
      scanConflicts > 0
        ? `${scanConflicts} conflict${scanConflicts === 1 ? '' : 's'} need${scanConflicts === 1 ? 's' : ''} review`
        : null,
      showPortableDot && input.portableIndicator ? input.portableIndicator.tooltip : null
    ].filter((part): part is string => Boolean(part))

    return {
      state: 'running',
      disabled: true,
      busy: true,
      label: baseLabel,
      pendingChangesCount: 0,
      conflictCount: scanConflicts,
      showPortableDot,
      tooltip: tooltipParts.length > 0 ? tooltipParts.join(' · ') : 'Building sync preview…'
    }
  }

  const pending = summarizeSyncPlanPending(input.cachedPlan)
  const conflictCount = Math.max(scanConflicts, pending.conflicts)
  const state: ProactiveSyncCtaState = !input.cachedPlan
    ? 'idle'
    : pending.hasPendingSync
      ? 'changes-pending'
      : 'up-to-date'

  const tooltipParts = [
    pending.actionableChanges > 0
      ? `${pending.actionableChanges} sync change${pending.actionableChanges === 1 ? '' : 's'} ready — click to review`
      : null,
    conflictCount > 0
      ? `${conflictCount} conflict${conflictCount === 1 ? '' : 's'} need${conflictCount === 1 ? 's' : ''} review`
      : null,
    showPortableDot && input.portableIndicator ? input.portableIndicator.tooltip : null
  ].filter((part): part is string => Boolean(part))

  return {
    state,
    disabled: false,
    busy: false,
    label: baseLabel,
    pendingChangesCount: pending.actionableChanges,
    conflictCount,
    showPortableDot,
    tooltip: tooltipParts.length > 0 ? tooltipParts.join(' · ') : null
  }
}
