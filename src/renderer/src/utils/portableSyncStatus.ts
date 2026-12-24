import type { ConfigRepoStatus, PortableSyncState } from '@shared/ipc'

export type PortableIndicatorTone = 'neutral' | 'emerald' | 'amber' | 'rose'

export type PortablePreviewAction =
  | 'push-toggle'
  | 'pull'
  | 'restore'
  | 'open-portable'
  | 'retry'
  | 'none'

export interface PortableSyncIndicator {
  status: PortableSyncState['status'] | 'checking'
  outOfSync: boolean
  tone: PortableIndicatorTone
  navBadge?: string
  headline: string
  tooltip: string
  changeCount: number
  previewAction: PortablePreviewAction
  previewActionLabel?: string
}

const OUT_OF_SYNC_STATUSES: ReadonlySet<PortableSyncState['status']> = new Set([
  'push',
  'pull',
  'restore',
  'review',
  'conflict',
  'error'
])

export function countMissingConfigSources(status: ConfigRepoStatus | null): number {
  if (!status) return 0
  return (
    status.missingSkillRepos.length +
    status.missingPluginRepos.length +
    status.missingSkillLinks.length +
    status.missingPluginLinks.length
  )
}

export function isPortableConnected(
  state: PortableSyncState | undefined,
  repo: ConfigRepoStatus | null | undefined
): boolean {
  if (state) return state.status !== 'disconnected'
  return Boolean(repo?.remoteUrl)
}

export function isPortableOutOfSync(state: PortableSyncState | undefined): boolean {
  return state !== undefined && OUT_OF_SYNC_STATUSES.has(state.status)
}

export function getPortableSyncIndicator(
  state: PortableSyncState | undefined
): PortableSyncIndicator {
  if (!state) {
    return {
      status: 'checking',
      outOfSync: false,
      tone: 'neutral',
      headline: 'Checking…',
      tooltip: 'Checking Portable Config status…',
      changeCount: 0,
      previewAction: 'none'
    }
  }

  switch (state.status) {
    case 'disconnected':
      return {
        status: 'disconnected',
        outOfSync: false,
        tone: 'neutral',
        headline: 'Not connected',
        tooltip: 'Portable Config is not connected',
        changeCount: 0,
        previewAction: 'none'
      }

    case 'current':
      return {
        status: 'current',
        outOfSync: false,
        tone: 'emerald',
        headline: 'Up to date',
        tooltip: 'Portable Config is synced',
        changeCount: 0,
        previewAction: 'none'
      }

    case 'push': {
      const count = state.localChanges.length
      return {
        status: 'push',
        outOfSync: true,
        tone: 'amber',
        navBadge: 'Upload',
        headline:
          count > 0
            ? `${count} local change${count === 1 ? '' : 's'} to upload`
            : 'Changes on this device',
        tooltip:
          count > 0
            ? `Portable Config out of sync — ${count} local change${count === 1 ? '' : 's'} ready to upload`
            : 'Portable Config out of sync — local changes ready to upload',
        changeCount: count,
        previewAction: 'push-toggle'
      }
    }

    case 'pull': {
      const count = state.remoteChanges.length
      return {
        status: 'pull',
        outOfSync: true,
        tone: 'amber',
        navBadge: 'Update',
        headline:
          count > 0
            ? `${count} remote update${count === 1 ? '' : 's'} available`
            : 'Updates available',
        tooltip:
          count > 0
            ? `Portable Config out of sync — ${count} remote update${count === 1 ? '' : 's'} available`
            : 'Portable Config out of sync — remote updates available',
        changeCount: count,
        previewAction: 'pull',
        previewActionLabel: 'Get updates'
      }
    }

    case 'restore':
      return {
        status: 'restore',
        outOfSync: true,
        tone: 'amber',
        navBadge: 'Restore',
        headline: 'Missing sources to restore',
        tooltip: 'Portable Config out of sync — missing sources need to be restored',
        changeCount: 0,
        previewAction: 'restore',
        previewActionLabel: 'Restore sources'
      }

    case 'review':
      return {
        status: 'review',
        outOfSync: true,
        tone: 'amber',
        navBadge: 'Review',
        headline: 'Changes on both sides',
        tooltip: 'Portable Config out of sync — changes on both sides need review',
        changeCount: state.localChanges.length + state.remoteChanges.length,
        previewAction: 'open-portable',
        previewActionLabel: 'Review changes'
      }

    case 'conflict': {
      const count = state.conflicts.length
      return {
        status: 'conflict',
        outOfSync: true,
        tone: 'amber',
        navBadge: 'Conflict',
        headline:
          count > 0
            ? `${count} conflict${count === 1 ? ' needs' : 's need'} attention`
            : 'Conflicts need attention',
        tooltip:
          count > 0
            ? `Portable Config out of sync — ${count} conflict${count === 1 ? ' needs' : 's need'} resolution`
            : 'Portable Config out of sync — conflicts need resolution',
        changeCount: count,
        previewAction: 'open-portable',
        previewActionLabel: 'Resolve conflicts'
      }
    }

    case 'error':
      return {
        status: 'error',
        outOfSync: true,
        tone: 'rose',
        navBadge: 'Error',
        headline: 'Sync check failed',
        tooltip: state.message
          ? `Portable Config sync failed — ${state.message}`
          : 'Portable Config sync failed — retry to check status',
        changeCount: 0,
        previewAction: 'retry',
        previewActionLabel: 'Retry'
      }
  }
}
