import type { HarnessStatus, HarnessVersionStatus } from '@shared/ipc'

export function isOutOfSyncVersionStatus(status?: HarnessVersionStatus): boolean {
  return (
    status === 'older' ||
    status === 'much-older' ||
    status === 'newer' ||
    status === 'much-newer'
  )
}

export function isSevereVersionStatus(status?: HarnessVersionStatus): boolean {
  return status === 'much-older' || status === 'much-newer'
}

export function getOutOfSyncActiveHarnesses(harnesses: HarnessStatus[]): HarnessStatus[] {
  return harnesses
    .filter((h) => h.enabled && isOutOfSyncVersionStatus(h.versionInfo?.status))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export function getVersionWarningFingerprint(harnesses: HarnessStatus[]): string {
  return harnesses
    .map(
      (h) =>
        `${h.id}:${h.versionInfo?.installedVersion ?? ''}:${h.versionInfo?.status ?? 'unknown'}`
    )
    .sort()
    .join('|')
}

function shortStatusLabel(status?: HarnessVersionStatus): string {
  switch (status) {
    case 'much-older':
      return 'much older'
    case 'older':
      return 'older'
    case 'much-newer':
      return 'much newer'
    case 'newer':
      return 'newer'
    default:
      return 'out of sync'
  }
}

export interface OutOfSyncWarningSummary {
  headline: string
  detail: string
  severe: boolean
}

export function formatOutOfSyncSummary(harnesses: HarnessStatus[]): OutOfSyncWarningSummary {
  const severe = harnesses.some((h) => isSevereVersionStatus(h.versionInfo?.status))

  if (harnesses.length === 0) {
    return { headline: '', detail: '', severe: false }
  }

  if (harnesses.length === 1) {
    const h = harnesses[0]
    const ver = h.versionInfo?.installedVersion ? ` v${h.versionInfo.installedVersion}` : ''
    const statusText = shortStatusLabel(h.versionInfo?.status)
    const rangeSuffix = h.versionInfo?.supportedRange
      ? ` (${h.versionInfo.supportedRange})`
      : ''
    const compatSuffix = severe ? ' — may have incompatibilities' : ''
    return {
      headline: `${h.name}${ver} is ${statusText} than supported${rangeSuffix}`,
      detail: compatSuffix,
      severe
    }
  }

  const items = harnesses.map((h) => {
    const ver = h.versionInfo?.installedVersion ? `v${h.versionInfo.installedVersion}, ` : ''
    return `${h.name} (${ver}${shortStatusLabel(h.versionInfo?.status)})`
  })
  const shown = items.slice(0, 3)
  const extra = items.length > 3 ? ` +${items.length - 3} more` : ''

  return {
    headline: `${harnesses.length} active harnesses out of sync${
      severe ? ' — may have incompatibilities' : ''
    }`,
    detail: `${shown.join(', ')}${extra}`,
    severe
  }
}
