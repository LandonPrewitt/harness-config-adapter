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

export function isOlderVersionStatus(status?: HarnessVersionStatus): boolean {
  return status === 'older' || status === 'much-older'
}

export function isNewerVersionStatus(status?: HarnessVersionStatus): boolean {
  return status === 'newer' || status === 'much-newer'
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

function shortDirectionLabel(status?: HarnessVersionStatus): string {
  if (isOlderVersionStatus(status)) return 'older'
  if (isNewerVersionStatus(status)) return 'newer'
  return 'out of sync'
}

export interface OutOfSyncWarningSummary {
  headline: string
  detail: string
  severe: boolean
  hasOlder: boolean
  hasNewer: boolean
}

export function formatOutOfSyncSummary(harnesses: HarnessStatus[]): OutOfSyncWarningSummary {
  const severe = harnesses.some((h) => isSevereVersionStatus(h.versionInfo?.status))
  const olderHarnesses = harnesses.filter((h) => isOlderVersionStatus(h.versionInfo?.status))
  const newerHarnesses = harnesses.filter((h) => isNewerVersionStatus(h.versionInfo?.status))
  const hasOlder = olderHarnesses.length > 0
  const hasNewer = newerHarnesses.length > 0

  if (harnesses.length === 0) {
    return { headline: '', detail: '', severe: false, hasOlder: false, hasNewer: false }
  }

  if (harnesses.length === 1) {
    const h = harnesses[0]
    const ver = h.versionInfo?.installedVersion ? ` (v${h.versionInfo.installedVersion})` : ''
    const range = h.versionInfo?.supportedRange ? ` ${h.versionInfo.supportedRange}` : ''

    if (isOlderVersionStatus(h.versionInfo?.status)) {
      return {
        headline: `${h.name}${ver} is behind supported${range} — consider updating.`,
        detail: '',
        severe,
        hasOlder: true,
        hasNewer: false
      }
    }

    return {
      headline: `${h.name}${ver} is newer than supported${range} — you may or may not encounter issues.`,
      detail: '',
      severe,
      hasOlder: false,
      hasNewer: true
    }
  }

  if (hasOlder && !hasNewer) {
    const items = olderHarnesses.map((h) =>
      h.versionInfo?.installedVersion ? `${h.name} (v${h.versionInfo.installedVersion})` : h.name
    )
    const shown = items.slice(0, 3)
    const extra = items.length > 3 ? ` +${items.length - 3} more` : ''
    return {
      headline: `${olderHarnesses.length} active harnesses are behind supported versions — consider updating.`,
      detail: `${shown.join(', ')}${extra}`,
      severe,
      hasOlder: true,
      hasNewer: false
    }
  }

  if (hasNewer && !hasOlder) {
    const items = newerHarnesses.map((h) =>
      h.versionInfo?.installedVersion ? `${h.name} (v${h.versionInfo.installedVersion})` : h.name
    )
    const shown = items.slice(0, 3)
    const extra = items.length > 3 ? ` +${items.length - 3} more` : ''
    return {
      headline: `${newerHarnesses.length} active harnesses are newer than supported — you may or may not encounter issues.`,
      detail: `${shown.join(', ')}${extra}`,
      severe,
      hasOlder: false,
      hasNewer: true
    }
  }

  const items = harnesses.map((h) => {
    const ver = h.versionInfo?.installedVersion ? `v${h.versionInfo.installedVersion}, ` : ''
    return `${h.name} (${ver}${shortDirectionLabel(h.versionInfo?.status)})`
  })
  const shown = items.slice(0, 3)
  const extra = items.length > 3 ? ` +${items.length - 3} more` : ''

  return {
    headline: `${olderHarnesses.length} behind (consider updating) · ${newerHarnesses.length} newer (may or may not encounter issues)`,
    detail: `${shown.join(', ')}${extra}`,
    severe,
    hasOlder: true,
    hasNewer: true
  }
}
