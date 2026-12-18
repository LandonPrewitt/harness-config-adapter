import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BUILT_IN_HARNESSES } from '../src/core/harnesses/registry'
import {
  HARNESS_VERSION_SPECS,
  clearHarnessVersionCache,
  compareMajorMinor,
  compareSemver,
  detectHarnessVersion,
  evaluateHarnessVersion,
  parseSemver
} from '../src/core/harnesses/versions'

const tempDirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hca-versions-'))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  clearHarnessVersionCache()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
})

describe('HARNESS_VERSION_SPECS', () => {
  it('declares a valid version spec for every built-in harness in registry.ts', () => {
    for (const harness of BUILT_IN_HARNESSES) {
      const spec = HARNESS_VERSION_SPECS[harness.id]
      expect(spec, `Missing version spec for ${harness.id}`).toBeDefined()
      const min = parseSemver(spec.minVersion)
      const max = parseSemver(spec.maxVersion)
      expect(min, `Invalid minVersion for ${harness.id}`).not.toBeNull()
      expect(max, `Invalid maxVersion for ${harness.id}`).not.toBeNull()
      expect(compareSemver(min!, max!)).toBeLessThanOrEqual(0)
      expect(spec.displayRange.length).toBeGreaterThan(0)
    }
  })
})

describe('parseSemver', () => {
  it('parses realistic CLI version outputs', () => {
    expect(parseSemver('2.1.4 (Claude Code)')).toEqual({
      major: 2,
      minor: 1,
      patch: 4,
      raw: '2.1.4'
    })
    expect(parseSemver('codex-cli 0.112.0')).toEqual({
      major: 0,
      minor: 112,
      patch: 0,
      raw: '0.112.0'
    })
    expect(parseSemver('opencode v0.15.2')).toEqual({
      major: 0,
      minor: 15,
      patch: 2,
      raw: '0.15.2'
    })
    expect(parseSemver('0.48.9\n1234567890abcdef\narm64')).toEqual({
      major: 0,
      minor: 48,
      patch: 9,
      raw: '0.48.9'
    })
    expect(parseSemver('1.99.3\n17baf841131aa23349f217ca7c570c76ee87b957\nx64')).toEqual({
      major: 1,
      minor: 99,
      patch: 3,
      raw: '1.99.3'
    })
    expect(parseSemver('0.1.18')).toEqual({
      major: 0,
      minor: 1,
      patch: 18,
      raw: '0.1.18'
    })
    expect(parseSemver('Zed 0.181.5 – /Applications/Zed.app')).toEqual({
      major: 0,
      minor: 181,
      patch: 5,
      raw: '0.181.5'
    })
    expect(parseSemver('v1.2')).toEqual({
      major: 1,
      minor: 2,
      patch: 0,
      raw: '1.2.0'
    })
  })

  it('returns null for empty or malformed strings', () => {
    expect(parseSemver('')).toBeNull()
    expect(parseSemver('unknown')).toBeNull()
    expect(parseSemver('version: dev-nightly')).toBeNull()
    expect(parseSemver('12345')).toBeNull()
    expect(parseSemver('foo.bar.baz')).toBeNull()
  })
})

describe('compareSemver', () => {
  it('orders versions by major, minor, then patch', () => {
    const v = (s: string) => parseSemver(s)!
    expect(compareSemver(v('1.0.0'), v('1.0.0'))).toBe(0)
    expect(compareSemver(v('1.0.0'), v('2.0.0'))).toBe(-1)
    expect(compareSemver(v('2.0.0'), v('1.9.9'))).toBe(1)
    expect(compareSemver(v('0.112.0'), v('0.99.9'))).toBe(1)
    expect(compareSemver(v('1.2.3'), v('1.2.4'))).toBe(-1)
  })
})

describe('compareMajorMinor', () => {
  it('orders versions by major and minor only, ignoring patch numbers', () => {
    const v = (s: string) => parseSemver(s)!
    expect(compareMajorMinor(v('2.1.0'), v('2.1.0'))).toBe(0)
    expect(compareMajorMinor(v('2.1.0'), v('2.1.999'))).toBe(0)
    expect(compareMajorMinor(v('2.1.5'), v('2.1.0'))).toBe(0)
    expect(compareMajorMinor(v('2.0.99'), v('2.1.0'))).toBe(-1)
    expect(compareMajorMinor(v('2.2.0'), v('2.1.999'))).toBe(1)
    expect(compareMajorMinor(v('1.99.99'), v('2.0.0'))).toBe(-1)
  })
})

describe('evaluateHarnessVersion', () => {
  it.each([
    ['antigravity', '2.41.1', 'app-metadata', 'v2.41.x', 'v1.0 – v1.6', 'newer'],
    ['opencode', '2.6.3', 'cli', 'v2.6.x', 'v0.1 – v2.6', 'supported'],
    ['vscode-copilot', '1.148.0', 'app-metadata', 'v1.148.x', 'v1.99 – v1.151', 'supported']
  ] as const)('lists independent macOS and Windows ranges for %s', (id, version, via, macosRange, windowsRange, windowsStatus) => {
    expect(evaluateHarnessVersion(id, version, via, 'darwin')).toMatchObject({
      installedVersion: version,
      detectedVia: via,
      status: 'supported',
      supportedRange: macosRange
    })
    expect(evaluateHarnessVersion(id, undefined, undefined, 'darwin').supportedRange).toBe(macosRange)
    expect(evaluateHarnessVersion(id, version, via, 'win32')).toMatchObject({
      status: windowsStatus,
      supportedRange: windowsRange
    })
    expect(evaluateHarnessVersion(id, version, via, 'linux').supportedRange).toBeUndefined()
  })

  it('ignores patch differences on macOS without inheriting the Windows range', () => {
    expect(evaluateHarnessVersion('opencode', '2.6.4', 'cli', 'darwin').status).toBe('supported')
    expect(evaluateHarnessVersion('opencode', '2.5.0', 'cli', 'darwin').status).toBe('older')
    expect(evaluateHarnessVersion('opencode', '2.7.0', 'cli', 'darwin').status).toBe('newer')
  })

  it('keeps installed versions without applying Windows limits on macOS', () => {
    const result = evaluateHarnessVersion('claude-code', '5.0.0', 'cli', 'darwin')
    expect(result).toMatchObject({ installedVersion: '5.0.0', detectedVia: 'cli', status: 'unknown' })
    expect(result.supportedRange).toBeUndefined()
    expect(result.message).toBeUndefined()
  })

  const evaluateWindows = (id: string, version?: string, via?: 'cli') =>
    evaluateHarnessVersion(id, version, via, 'win32')

  it.each([
    ['codex-cli', '0.179.0', '0.180.0'],
    ['antigravity', '1.6.0', '1.7.0'],
    ['opencode', '2.6.3', '2.7.0'],
    ['vscode-copilot', '1.151.0', '1.152.0']
  ])('accepts the current Windows release of %s and warns on the next minor', (id, installed, next) => {
    expect(evaluateWindows(id, installed).status).toBe('supported')
    expect(evaluateWindows(id, next).status).toBe('newer')
  })

  it('returns supported for versions within the declared range including active installed versions', () => {
    const claude = evaluateWindows('claude-code', '2.1.349', 'cli')
    expect(claude.status).toBe('supported')
    expect(claude.installedVersion).toBe('2.1.349')
    expect(claude.supportedRange).toBe('v1.0 – v2.1')
    expect(claude.detectedVia).toBe('cli')
    expect(claude.message).toBeUndefined()
    expect(claude.checkedAt).toBeTruthy()

    expect(evaluateWindows('codex-cli', '0.178.0').status).toBe('supported')
    expect(evaluateWindows('antigravity', '1.5.32').status).toBe('supported')
    expect(evaluateWindows('opencode', '2.5.1').status).toBe('supported')
    expect(evaluateWindows('vscode-copilot', '1.149.0').status).toBe('supported')
    expect(evaluateWindows('zed', '0.181.5').status).toBe('supported')
    expect(evaluateWindows('cline', '3.12.0').status).toBe('supported')
  })

  it('ignores patch numbers when comparing against minVersion and maxVersion', () => {
    // Supported max for claude-code is 2.1.0; any 2.1.x patch must stay supported
    expect(evaluateWindows('claude-code', '2.1.0').status).toBe('supported')
    expect(evaluateWindows('claude-code', '2.1.5').status).toBe('supported')
    expect(evaluateWindows('claude-code', '2.1.999').status).toBe('supported')
    expect(evaluateWindows('claude-code', '2.2.0').status).toBe('newer')

    // Explicit exact major.minor spec with non-zero patch (2.1.5 .. 2.1.5)
    HARNESS_VERSION_SPECS['__test-patch-ignore__'] = {
      minVersion: '2.1.5',
      maxVersion: '2.1.5',
      displayRange: 'v2.1'
    }
    try {
      expect(evaluateWindows('__test-patch-ignore__', '2.1.0').status).toBe('supported')
      expect(evaluateWindows('__test-patch-ignore__', '2.1.5').status).toBe('supported')
      expect(evaluateWindows('__test-patch-ignore__', '2.1.999').status).toBe('supported')
      expect(evaluateWindows('__test-patch-ignore__', '2.0.99').status).toBe('older')
      expect(evaluateWindows('__test-patch-ignore__', '2.2.0').status).toBe('newer')
    } finally {
      delete HARNESS_VERSION_SPECS['__test-patch-ignore__']
    }
  })

  it('returns older for versions slightly below the minimum and recommends updating', () => {
    const cline = evaluateWindows('cline', '2.5.0')
    expect(cline.status).toBe('older')
    expect(cline.message).toContain('older than supported')
    expect(cline.message).toContain('Consider updating this harness')

    const zed = evaluateWindows('zed', '0.165.0')
    expect(zed.status).toBe('older')

    const vscode = evaluateWindows('vscode-copilot', '1.95.0')
    expect(vscode.status).toBe('older')
  })

  it('returns much-older for versions far below the minimum and recommends updating', () => {
    const claude = evaluateWindows('claude-code', '0.9.5')
    expect(claude.status).toBe('much-older')
    expect(claude.message).toContain('much older')
    expect(claude.message).toContain('Consider updating this harness')

    const cline = evaluateWindows('cline', '1.2.0')
    expect(cline.status).toBe('much-older')

    const zed = evaluateWindows('zed', '0.150.0')
    expect(zed.status).toBe('much-older')
  })

  it('returns newer for versions slightly above the maximum with a calm info note', () => {
    const claude = evaluateWindows('claude-code', '2.2.0')
    expect(claude.status).toBe('newer')
    expect(claude.message).toContain('newer than supported')
    expect(claude.message).toContain('you may or may not encounter issues')

    const codex = evaluateWindows('codex-cli', '0.180.0')
    expect(codex.status).toBe('newer')

    const cline = evaluateWindows('cline', '4.1.0')
    expect(cline.status).toBe('newer')
  })

  it('returns much-newer for versions far above the maximum with a calm info note', () => {
    const claude = evaluateWindows('claude-code', '5.0.0')
    expect(claude.status).toBe('much-newer')
    expect(claude.message).toContain('much newer')
    expect(claude.message).toContain('you may or may not encounter issues')

    const codex = evaluateWindows('codex-cli', '2.0.0')
    expect(codex.status).toBe('much-newer')

    const cline = evaluateWindows('cline', '5.0.0')
    expect(cline.status).toBe('much-newer')
  })

  it('returns unknown for missing version, unparseable version, or unknown harness ID', () => {
    const missing = evaluateWindows('claude-code')
    expect(missing.status).toBe('unknown')
    expect(missing.supportedRange).toBe('v1.0 – v2.1')
    expect(missing.installedVersion).toBeUndefined()

    const malformed = evaluateWindows('claude-code', 'dev-build')
    expect(malformed.status).toBe('unknown')
    expect(malformed.supportedRange).toBe('v1.0 – v2.1')

    const unknownHarness = evaluateWindows('custom-unknown-harness', '1.2.3')
    expect(unknownHarness.status).toBe('unknown')
    expect(unknownHarness.supportedRange).toBeUndefined()
  })
})

describe('detectHarnessVersion (extension & app metadata probes)', () => {
  it('detects VS Code extension versions from package.json and picks the highest version', async () => {
    const home = await makeTempDir()
    const extOld = path.join(home, '.vscode', 'extensions', 'saoudrizwan.claude-dev-3.8.1')
    const extNew = path.join(home, '.vscode', 'extensions', 'saoudrizwan.claude-dev-3.14.2')
    await fs.mkdir(extOld, { recursive: true })
    await fs.mkdir(extNew, { recursive: true })
    await fs.writeFile(path.join(extOld, 'package.json'), JSON.stringify({ version: '3.8.1' }))
    await fs.writeFile(path.join(extNew, 'package.json'), JSON.stringify({ version: '3.14.2' }))

    const result = await detectHarnessVersion('cline', { home, platform: 'win32', skipCli: true })
    expect(result.status).toBe('supported')
    expect(result.installedVersion).toBe('3.14.2')
    expect(result.detectedVia).toBe('extension')
    expect(result.supportedRange).toBe('v3.x')
  })

  it('detects extension versions from Cursor extensions directory when VS Code dir is absent', async () => {
    const home = await makeTempDir()
    const extDir = path.join(home, '.cursor', 'extensions', 'rooveterinaryinc.roo-cline-2.4.0')
    await fs.mkdir(extDir, { recursive: true })
    await fs.writeFile(path.join(extDir, 'package.json'), JSON.stringify({ version: '2.4.0' }))

    const result = await detectHarnessVersion('roo-code', { home, platform: 'win32', skipCli: true })
    expect(result.status).toBe('older')
    expect(result.installedVersion).toBe('2.4.0')
    expect(result.detectedVia).toBe('extension')
  })

  it('detects Windows desktop app metadata from package.json', async () => {
    const home = await makeTempDir()
    const localAppData = path.join(home, 'AppData', 'Local')
    // Keep Windows separators when simulating the Windows probe on another OS.
    const packagePath = `${localAppData}\\Programs\\cursor\\resources\\app\\package.json`
    await fs.mkdir(path.dirname(packagePath), { recursive: true })
    await fs.writeFile(packagePath, JSON.stringify({ version: '0.49.6' }))

    const result = await detectHarnessVersion('cursor', {
      home,
      platform: 'win32',
      env: { LOCALAPPDATA: localAppData },
      skipCli: true
    })
    expect(result.status).toBe('supported')
    expect(result.installedVersion).toBe('0.49.6')
    expect(result.detectedVia).toBe('app-metadata')
  })

  it('detects macOS desktop app metadata from Info.plist CFBundleShortVersionString', async () => {
    const home = await makeTempDir()
    const plistDir = path.join(home, 'Applications', 'Cursor.app', 'Contents')
    await fs.mkdir(plistDir, { recursive: true })
    await fs.writeFile(
      path.join(plistDir, 'Info.plist'),
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Cursor</string>
  <key>CFBundleShortVersionString</key>
  <string>0.48.7</string>
  <key>CFBundleVersion</key>
  <string>0.48.7</string>
</dict>
</plist>`
    )

    const result = await detectHarnessVersion('cursor', {
      home,
      platform: 'darwin',
      skipCli: true
    })
    expect(result.status).toBe('unknown')
    expect(result.supportedRange).toBeUndefined()
    expect(result.installedVersion).toBe('0.48.7')
    expect(result.detectedVia).toBe('app-metadata')
  })

  it('returns unknown without throwing when no CLI, extension, or metadata is found', async () => {
    const home = await makeTempDir()
    const result = await detectHarnessVersion('claude-code', {
      home,
      platform: 'linux',
      skipCli: true
    })
    expect(result.status).toBe('unknown')
    expect(result.supportedRange).toBeUndefined()
  })

  it('reuses cached version info across routine calls and re-probes when forceRefresh is true or cache is cleared', async () => {
    const home = await makeTempDir()
    const extDir = path.join(home, '.vscode', 'extensions', 'saoudrizwan.claude-dev-3.8.1')
    const pkgPath = path.join(extDir, 'package.json')
    await fs.mkdir(extDir, { recursive: true })
    await fs.writeFile(pkgPath, JSON.stringify({ version: '3.8.1' }))

    const first = await detectHarnessVersion('cline', { home, platform: 'win32', skipCli: true })
    expect(first.installedVersion).toBe('3.8.1')

    // Update underlying metadata on disk to prove cached value is reused without re-probing
    await fs.writeFile(pkgPath, JSON.stringify({ version: '3.15.0' }))

    const cached = await detectHarnessVersion('cline', { home, platform: 'win32', skipCli: true })
    expect(cached).toBe(first)
    expect(cached.installedVersion).toBe('3.8.1')

    // forceRefresh: true invalidates the entry and re-probes disk
    const refreshed = await detectHarnessVersion('cline', {
      home,
      platform: 'win32',
      skipCli: true,
      forceRefresh: true
    })
    expect(refreshed.installedVersion).toBe('3.15.0')
    expect(refreshed.status).toBe('supported')

    // Subsequent routine call returns the newly cached version
    await fs.writeFile(pkgPath, JSON.stringify({ version: '3.16.0' }))
    const cachedAgain = await detectHarnessVersion('cline', { home, platform: 'win32', skipCli: true })
    expect(cachedAgain).toBe(refreshed)
    expect(cachedAgain.installedVersion).toBe('3.15.0')

    // clearHarnessVersionCache forces a fresh probe on the next call
    clearHarnessVersionCache()
    const afterClear = await detectHarnessVersion('cline', { home, platform: 'win32', skipCli: true })
    expect(afterClear.installedVersion).toBe('3.16.0')
  })
})
