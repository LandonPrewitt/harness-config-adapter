import { describe, expect, it } from 'vitest'
import type { HarnessStatus, HarnessVersionInfo } from '../../src/shared/ipc'
import {
  formatOutOfSyncSummary,
  getOutOfSyncActiveHarnesses,
  getVersionWarningFingerprint,
  isNewerVersionStatus,
  isOlderVersionStatus,
  isOutOfSyncVersionStatus,
  isSevereVersionStatus
} from '../../src/renderer/src/utils/harnessVersionWarnings'

function makeHarness(
  id: string,
  name: string,
  enabled: boolean,
  versionInfo?: Partial<HarnessVersionInfo>
): HarnessStatus {
  return {
    id,
    name,
    category: 'cli',
    detected: true,
    enabled,
    skillsPath: `/tmp/${id}/skills`,
    mcpFormat: 'mcpServers-json',
    usesNativeAgentsDir: true,
    existingSkillCount: 0,
    existingMcpCount: 0,
    syncedSkillCount: 0,
    conflictCount: 0,
    ...(versionInfo
      ? {
          versionInfo: {
            status: 'supported',
            checkedAt: '2026-12-17T00:00:00.000Z',
            ...versionInfo
          }
        }
      : {})
  }
}

describe('harnessVersionWarnings', () => {
  it('identifies out-of-sync and severe statuses accurately', () => {
    expect(isOutOfSyncVersionStatus('supported')).toBe(false)
    expect(isOutOfSyncVersionStatus('unknown')).toBe(false)
    expect(isOutOfSyncVersionStatus('older')).toBe(true)
    expect(isOutOfSyncVersionStatus('newer')).toBe(true)
    expect(isOutOfSyncVersionStatus('much-older')).toBe(true)
    expect(isOutOfSyncVersionStatus('much-newer')).toBe(true)

    expect(isSevereVersionStatus('older')).toBe(false)
    expect(isSevereVersionStatus('newer')).toBe(false)
    expect(isSevereVersionStatus('much-older')).toBe(true)
    expect(isSevereVersionStatus('much-newer')).toBe(true)

    expect(isOlderVersionStatus('older')).toBe(true)
    expect(isOlderVersionStatus('much-older')).toBe(true)
    expect(isOlderVersionStatus('newer')).toBe(false)
    expect(isNewerVersionStatus('newer')).toBe(true)
    expect(isNewerVersionStatus('much-newer')).toBe(true)
    expect(isNewerVersionStatus('older')).toBe(false)
  })

  it('filters only enabled harnesses that are out of sync and sorts them by name', () => {
    const harnesses = [
      makeHarness('cursor', 'Cursor', true, { installedVersion: '3.0.0', status: 'newer' }),
      makeHarness('claude-code', 'Claude Code', true, {
        installedVersion: '0.5.0',
        status: 'much-older'
      }),
      makeHarness('zed', 'Zed', false, { installedVersion: '0.100.0', status: 'older' }),
      makeHarness('opencode', 'OpenCode', true, { installedVersion: '1.2.0', status: 'supported' }),
      makeHarness('pi', 'Pi', true)
    ]

    const result = getOutOfSyncActiveHarnesses(harnesses)
    expect(result.map((h) => h.id)).toEqual(['claude-code', 'cursor'])
  })

  it('produces stable fingerprints that change when versions or statuses change', () => {
    const a = makeHarness('claude-code', 'Claude Code', true, {
      installedVersion: '0.9.0',
      status: 'older'
    })
    const b = makeHarness('cursor', 'Cursor', true, {
      installedVersion: '2.5.0',
      status: 'newer'
    })
    const bUpdated = makeHarness('cursor', 'Cursor', true, {
      installedVersion: '4.0.0',
      status: 'much-newer'
    })

    expect(getVersionWarningFingerprint([a, b])).toBe(getVersionWarningFingerprint([b, a]))
    expect(getVersionWarningFingerprint([a, b])).not.toBe(
      getVersionWarningFingerprint([a, bUpdated])
    )
  })

  it('formats calm info summaries for older, newer, and mixed out-of-sync harnesses', () => {
    const singleOlder = formatOutOfSyncSummary([
      makeHarness('claude-code', 'Claude Code', true, {
        installedVersion: '0.9.0',
        supportedRange: 'v1.0 – v2.1',
        status: 'older'
      })
    ])
    expect(singleOlder.severe).toBe(false)
    expect(singleOlder.hasOlder).toBe(true)
    expect(singleOlder.hasNewer).toBe(false)
    expect(singleOlder.headline).toContain('Claude Code (v0.9.0)')
    expect(singleOlder.headline).toContain('behind supported v1.0 – v2.1')
    expect(singleOlder.headline).toContain('consider updating')
    expect(singleOlder.detail).toBe('')

    const singleNewer = formatOutOfSyncSummary([
      makeHarness('opencode', 'OpenCode', true, {
        installedVersion: '3.0.0',
        supportedRange: 'v0.1 – v2.5',
        status: 'newer'
      })
    ])
    expect(singleNewer.hasOlder).toBe(false)
    expect(singleNewer.hasNewer).toBe(true)
    expect(singleNewer.headline).toContain('OpenCode (v3.0.0)')
    expect(singleNewer.headline).toContain('newer than supported v0.1 – v2.5')
    expect(singleNewer.headline).toContain('you may or may not encounter issues')
    expect(singleNewer.detail).toBe('')

    const multiOlder = formatOutOfSyncSummary([
      makeHarness('claude-code', 'Claude Code', true, {
        installedVersion: '0.9.0',
        status: 'much-older'
      }),
      makeHarness('zed', 'Zed', true, {
        installedVersion: '0.160.0',
        status: 'older'
      })
    ])
    expect(multiOlder.hasOlder).toBe(true)
    expect(multiOlder.hasNewer).toBe(false)
    expect(multiOlder.headline).toContain('2 active harnesses are behind supported versions')
    expect(multiOlder.headline).toContain('consider updating')
    expect(multiOlder.detail).toContain('Claude Code (v0.9.0)')
    expect(multiOlder.detail).toContain('Zed (v0.160.0)')

    const multiNewer = formatOutOfSyncSummary([
      makeHarness('cursor', 'Cursor', true, {
        installedVersion: '2.1.0',
        status: 'newer'
      }),
      makeHarness('opencode', 'OpenCode', true, {
        installedVersion: '3.0.0',
        status: 'newer'
      })
    ])
    expect(multiNewer.hasOlder).toBe(false)
    expect(multiNewer.hasNewer).toBe(true)
    expect(multiNewer.headline).toContain('2 active harnesses are newer than supported')
    expect(multiNewer.headline).toContain('you may or may not encounter issues')
    expect(multiNewer.detail).toContain('Cursor (v2.1.0)')
    expect(multiNewer.detail).toContain('OpenCode (v3.0.0)')

    const mixed = formatOutOfSyncSummary([
      makeHarness('claude-code', 'Claude Code', true, {
        installedVersion: '0.5.0',
        status: 'much-older'
      }),
      makeHarness('cursor', 'Cursor', true, {
        installedVersion: '2.1.0',
        status: 'newer'
      })
    ])
    expect(mixed.severe).toBe(true)
    expect(mixed.hasOlder).toBe(true)
    expect(mixed.hasNewer).toBe(true)
    expect(mixed.headline).toContain('1 behind (consider updating)')
    expect(mixed.headline).toContain('1 newer (may or may not encounter issues)')
    expect(mixed.detail).toContain('Claude Code (v0.5.0, older)')
    expect(mixed.detail).toContain('Cursor (v2.1.0, newer)')
  })
})
