import { describe, expect, it } from 'vitest'
import type { HarnessStatus, HarnessVersionInfo } from '../../src/shared/ipc'
import {
  formatOutOfSyncSummary,
  getOutOfSyncActiveHarnesses,
  getVersionWarningFingerprint,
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

  it('formats concise summaries for single and multiple out-of-sync harnesses', () => {
    const mild = formatOutOfSyncSummary([
      makeHarness('claude-code', 'Claude Code', true, {
        installedVersion: '0.9.0',
        supportedRange: 'v1.x – v2.x',
        status: 'older'
      })
    ])
    expect(mild.severe).toBe(false)
    expect(mild.headline).toContain('Claude Code v0.9.0')
    expect(mild.headline).toContain('older than supported')
    expect(mild.detail).toBe('')

    const severeSingle = formatOutOfSyncSummary([
      makeHarness('claude-code', 'Claude Code', true, {
        installedVersion: '5.0.0',
        supportedRange: 'v1.x – v2.x',
        status: 'much-newer'
      })
    ])
    expect(severeSingle.severe).toBe(true)
    expect(severeSingle.headline).toContain('much newer than supported')
    expect(severeSingle.detail).toContain('incompatibilities')

    const multi = formatOutOfSyncSummary([
      makeHarness('claude-code', 'Claude Code', true, {
        installedVersion: '0.5.0',
        status: 'much-older'
      }),
      makeHarness('cursor', 'Cursor', true, {
        installedVersion: '2.1.0',
        status: 'newer'
      })
    ])
    expect(multi.severe).toBe(true)
    expect(multi.headline).toContain('2 active harnesses out of sync')
    expect(multi.headline).toContain('incompatibilities')
    expect(multi.detail).toContain('Claude Code (v0.5.0, much older)')
    expect(multi.detail).toContain('Cursor (v2.1.0, newer)')
  })
})
