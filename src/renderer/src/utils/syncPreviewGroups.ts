import type { SyncItemAction, SyncItemKind, SyncPlanItem } from '@shared/ipc'

export interface SyncPreviewHarnessTarget {
  harnessId: string
  harnessName: string
  items: SyncPlanItem[]
}

export interface SyncPreviewGroup {
  key: string
  kind: SyncItemKind
  action: SyncItemAction
  displayName: string
  sharedReason?: string
  items: SyncPlanItem[]
  harnesses: SyncPreviewHarnessTarget[]
}

const KIND_ORDER: Record<SyncItemKind, number> = {
  skill: 0,
  agent: 1,
  plugin: 2,
  instruction: 3,
  mcp: 4
}

export function getSyncPreviewGroupKey(item: SyncPlanItem): string {
  const configKey = item.kind === 'instruction' ? 'global-instructions' : item.assetId
  if (item.action === 'skip') {
    return `${item.kind}\0${configKey}\0${item.action}\0${item.reason}`
  }
  return `${item.kind}\0${configKey}\0${item.action}`
}

export function groupSyncPlanItems(items: readonly SyncPlanItem[]): SyncPreviewGroup[] {
  const groupsByKey = new Map<
    string,
    {
      key: string
      kind: SyncItemKind
      action: SyncItemAction
      items: SyncPlanItem[]
      harnessMap: Map<string, SyncPreviewHarnessTarget>
      harnesses: SyncPreviewHarnessTarget[]
    }
  >()
  const orderedGroups: Array<{
    key: string
    kind: SyncItemKind
    action: SyncItemAction
    items: SyncPlanItem[]
    harnessMap: Map<string, SyncPreviewHarnessTarget>
    harnesses: SyncPreviewHarnessTarget[]
  }> = []

  for (const item of items) {
    const key = getSyncPreviewGroupKey(item)
    let entry = groupsByKey.get(key)
    if (!entry) {
      entry = {
        key,
        kind: item.kind,
        action: item.action,
        items: [],
        harnessMap: new Map(),
        harnesses: []
      }
      groupsByKey.set(key, entry)
      orderedGroups.push(entry)
    }

    entry.items.push(item)

    let target = entry.harnessMap.get(item.harnessId)
    if (!target) {
      target = {
        harnessId: item.harnessId,
        harnessName: item.harnessName,
        items: []
      }
      entry.harnessMap.set(item.harnessId, target)
      entry.harnesses.push(target)
    }
    target.items.push(item)
  }

  return orderedGroups
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
    .map((entry) => {
      const first = entry.items[0]
      const displayName =
        entry.kind === 'instruction' && new Set(entry.items.map((item) => item.assetId)).size > 1
          ? 'Global instructions'
          : first.assetId

      const firstReason = first.reason.trim()
      const sharedReason =
        firstReason.length > 0 && entry.items.every((item) => item.reason.trim() === firstReason)
          ? firstReason
          : undefined

      return {
        key: entry.key,
        kind: entry.kind,
        action: entry.action,
        displayName,
        sharedReason,
        items: entry.items,
        harnesses: entry.harnesses
      }
    })
}

export function getSyncGroupActionLabel(
  kind: SyncItemKind,
  action: SyncItemAction,
  harnessCount: number
): string {
  const plural = harnessCount > 1
  switch (action) {
    case 'create':
      if (kind === 'skill' || kind === 'agent') return plural ? 'Link to harnesses' : 'Link to harness'
      if (kind === 'plugin') return 'Sync plugin'
      if (kind === 'mcp') return 'Add server'
      return 'Append block'
    case 'update':
      if (kind === 'skill' || kind === 'agent') return plural ? 'Refresh links' : 'Refresh link'
      if (kind === 'plugin') return 'Update plugin'
      if (kind === 'mcp') return 'Update server'
      return 'Update block'
    case 'remove':
      if (kind === 'skill' || kind === 'agent') return 'Unlink'
      if (kind === 'plugin') return 'Remove plugin'
      if (kind === 'mcp') return 'Remove server'
      return 'Remove block'
    case 'conflict':
      return 'Conflict (skipped)'
    case 'skip':
      return 'Skipped'
    case 'unchanged':
      return 'Up to date'
  }
}
