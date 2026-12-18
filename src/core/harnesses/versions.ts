import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { HarnessVersionInfo, HarnessVersionStatus } from '../../shared/ipc'

const execFileAsync = promisify(execFile)

const DEFAULT_PROBE_TIMEOUT_MS = 1800

export interface ParsedSemver {
  major: number
  minor: number
  patch: number
  raw: string
}

export interface CliProbeCandidate {
  bin: string
  args: string[]
}

export interface AppMetadataPaths {
  darwin?: string[]
  win32?: string[]
  linux?: string[]
}

export interface HarnessVersionSpec {
  minVersion: string
  maxVersion: string
  displayRange: string
  macosMajorMinor?: string
  cliCandidates?: CliProbeCandidate[]
  extensionPrefixes?: string[]
  appMetadataPaths?: AppMetadataPaths
}

export interface DetectHarnessVersionOptions {
  home?: string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  skipCli?: boolean
  timeoutMs?: number
  forceRefresh?: boolean
}

const versionCache = new Map<string, HarnessVersionInfo>()

/**
 * Clears the in-memory harness version probe cache.
 */
export function clearHarnessVersionCache(): void {
  versionCache.clear()
}

/**
 * Windows supported ranges, macOS versions confirmed by local detection, and cross-platform
 * probes keyed by built-in harness ID (aligned with `BUILT_IN_HARNESSES` in `registry.ts`
 * and `COMPATIBILITY_LEDGER` in `SettingsView.tsx`).
 */
export const HARNESS_VERSION_SPECS: Record<string, HarnessVersionSpec> = {
  // CLI & Terminal Agents
  'claude-code': {
    minVersion: '1.0.0',
    maxVersion: '2.1.0',
    displayRange: 'v1.0 – v2.1',
    cliCandidates: [{ bin: 'claude', args: ['--version'] }]
  },
  'codex-cli': {
    minVersion: '0.1.0',
    maxVersion: '0.178.0',
    displayRange: 'v0.1 – v0.178',
    cliCandidates: [{ bin: 'codex', args: ['--version'] }]
  },
  antigravity: {
    minVersion: '1.0.0',
    maxVersion: '1.5.0',
    displayRange: 'v1.0 – v1.5',
    macosMajorMinor: '2.41',
    cliCandidates: [
      { bin: 'agy', args: ['--version'] },
      { bin: 'antigravity', args: ['--version'] }
    ],
    appMetadataPaths: {
      darwin: [
        '~/Applications/Antigravity.app/Contents/Info.plist',
        '/Applications/Antigravity.app/Contents/Info.plist'
      ],
      win32: [
        '%LOCALAPPDATA%\\Programs\\Antigravity\\resources\\app\\package.json',
        '%ProgramFiles%\\Antigravity\\resources\\app\\package.json'
      ]
    }
  },
  'gemini-cli': {
    minVersion: '0.1.0',
    maxVersion: '0.9999.99',
    displayRange: 'v0.x',
    cliCandidates: [{ bin: 'gemini', args: ['--version'] }]
  },
  opencode: {
    minVersion: '0.1.0',
    maxVersion: '2.5.0',
    displayRange: 'v0.1 – v2.5',
    macosMajorMinor: '2.6',
    cliCandidates: [{ bin: 'opencode', args: ['--version'] }]
  },
  pi: {
    minVersion: '0.1.0',
    maxVersion: '1.999.99',
    displayRange: 'v0.x – v1.x',
    cliCandidates: [{ bin: 'pi', args: ['--version'] }]
  },
  goose: {
    minVersion: '1.0.0',
    maxVersion: '1.999.99',
    displayRange: 'v1.x',
    cliCandidates: [{ bin: 'goose', args: ['--version'] }]
  },
  amp: {
    minVersion: '0.1.0',
    maxVersion: '1.999.99',
    displayRange: 'v0.x – v1.x',
    cliCandidates: [{ bin: 'amp', args: ['--version'] }]
  },
  augment: {
    minVersion: '0.1.0',
    maxVersion: '1.999.99',
    displayRange: 'v0.x – v1.x',
    cliCandidates: [{ bin: 'auggie', args: ['--version'] }]
  },
  'amazon-q': {
    minVersion: '1.0.0',
    maxVersion: '1.999.99',
    displayRange: 'v1.x',
    cliCandidates: [{ bin: 'q', args: ['--version'] }]
  },
  'factory-droid': {
    minVersion: '0.1.0',
    maxVersion: '1.999.99',
    displayRange: 'v0.x – v1.x',
    cliCandidates: [{ bin: 'droid', args: ['--version'] }]
  },

  // Agentic IDEs & Editors
  cursor: {
    minVersion: '0.45.0',
    maxVersion: '1.999.99',
    displayRange: 'v0.45+ – v1.x',
    cliCandidates: [{ bin: 'cursor', args: ['--version'] }],
    appMetadataPaths: {
      darwin: [
        '~/Applications/Cursor.app/Contents/Info.plist',
        '/Applications/Cursor.app/Contents/Info.plist'
      ],
      win32: [
        '%LOCALAPPDATA%\\Programs\\cursor\\resources\\app\\package.json',
        '%ProgramFiles%\\cursor\\resources\\app\\package.json'
      ]
    }
  },
  windsurf: {
    minVersion: '1.0.0',
    maxVersion: '1.999.99',
    displayRange: 'v1.x',
    cliCandidates: [{ bin: 'windsurf', args: ['--version'] }],
    appMetadataPaths: {
      darwin: [
        '~/Applications/Windsurf.app/Contents/Info.plist',
        '/Applications/Windsurf.app/Contents/Info.plist'
      ],
      win32: [
        '%LOCALAPPDATA%\\Programs\\Windsurf\\resources\\app\\package.json',
        '%ProgramFiles%\\Windsurf\\resources\\app\\package.json'
      ]
    }
  },
  'vscode-copilot': {
    minVersion: '1.99.0',
    maxVersion: '1.149.0',
    displayRange: 'v1.99 – v1.149',
    macosMajorMinor: '1.148',
    cliCandidates: [{ bin: 'code', args: ['--version'] }],
    appMetadataPaths: {
      darwin: [
        '~/Applications/Visual Studio Code.app/Contents/Info.plist',
        '/Applications/Visual Studio Code.app/Contents/Info.plist'
      ],
      win32: [
        '%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\resources\\app\\package.json',
        '%ProgramFiles%\\Microsoft VS Code\\resources\\app\\package.json'
      ]
    }
  },
  zed: {
    minVersion: '0.175.0',
    maxVersion: '0.9999.99',
    displayRange: 'v0.175+',
    cliCandidates: [{ bin: 'zed', args: ['--version'] }],
    appMetadataPaths: {
      darwin: [
        '~/Applications/Zed.app/Contents/Info.plist',
        '/Applications/Zed.app/Contents/Info.plist'
      ]
    }
  },
  kiro: {
    minVersion: '0.1.0',
    maxVersion: '1.999.99',
    displayRange: 'v0.x – v1.x',
    cliCandidates: [{ bin: 'kiro', args: ['--version'] }],
    appMetadataPaths: {
      darwin: [
        '~/Applications/Kiro.app/Contents/Info.plist',
        '/Applications/Kiro.app/Contents/Info.plist'
      ],
      win32: [
        '%LOCALAPPDATA%\\Programs\\Kiro\\resources\\app\\package.json',
        '%ProgramFiles%\\Kiro\\resources\\app\\package.json'
      ]
    }
  },
  trae: {
    minVersion: '0.1.0',
    maxVersion: '1.999.99',
    displayRange: 'v0.x – v1.x',
    cliCandidates: [{ bin: 'trae', args: ['--version'] }],
    appMetadataPaths: {
      darwin: [
        '~/Applications/Trae.app/Contents/Info.plist',
        '/Applications/Trae.app/Contents/Info.plist'
      ],
      win32: [
        '%LOCALAPPDATA%\\Programs\\Trae\\resources\\app\\package.json',
        '%ProgramFiles%\\Trae\\resources\\app\\package.json'
      ]
    }
  },

  // Extensions & Desktop Clients
  cline: {
    minVersion: '3.0.0',
    maxVersion: '3.999.99',
    displayRange: 'v3.x',
    extensionPrefixes: ['saoudrizwan.claude-dev-']
  },
  'roo-code': {
    minVersion: '3.0.0',
    maxVersion: '3.999.99',
    displayRange: 'v3.x',
    extensionPrefixes: ['rooveterinaryinc.roo-cline-']
  },
  'kilo-code': {
    minVersion: '1.0.0',
    maxVersion: '1.999.99',
    displayRange: 'v1.x',
    cliCandidates: [{ bin: 'kilo', args: ['--version'] }],
    extensionPrefixes: ['kilocode.kilo-code-']
  },
  continue: {
    minVersion: '0.8.0',
    maxVersion: '1.999.99',
    displayRange: 'v0.8+ – v1.x',
    extensionPrefixes: ['continue.continue-']
  },
  'claude-desktop': {
    minVersion: '0.7.0',
    maxVersion: '1.999.99',
    displayRange: 'v0.7+ – v1.x',
    appMetadataPaths: {
      darwin: [
        '~/Applications/Claude.app/Contents/Info.plist',
        '/Applications/Claude.app/Contents/Info.plist'
      ],
      win32: [
        '%LOCALAPPDATA%\\Programs\\Claude\\resources\\app\\package.json',
        '%ProgramFiles%\\Claude\\resources\\app\\package.json'
      ]
    }
  }
}

/**
 * Extracts the first semantic version (`v?X.Y(.Z)?`) from arbitrary CLI or metadata output.
 */
export function parseSemver(raw: string): ParsedSemver | null {
  if (!raw || typeof raw !== 'string') return null
  const match = raw.match(/(?:^|[\s:/(@\-_=])v?(\d+)\.(\d+)(?:\.(\d+))?(?![0-9.])/)
  if (!match) return null
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = match[3] !== undefined ? Number(match[3]) : 0
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null
  }
  return {
    major,
    minor,
    patch,
    raw: `${major}.${minor}.${patch}`
  }
}

/**
 * Compares two parsed semantic versions including patch.
 * Returns -1 if a < b, 0 if a === b, and 1 if a > b.
 */
export function compareSemver(a: ParsedSemver, b: ParsedSemver): -1 | 0 | 1 {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1
  return 0
}

/**
 * Compares two parsed semantic versions by major and minor only, ignoring patch.
 * Returns -1 if a < b, 0 if a === b, and 1 if a > b.
 */
export function compareMajorMinor(a: ParsedSemver, b: ParsedSemver): -1 | 0 | 1 {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1
  return 0
}

/**
 * Evaluates installed versions against the platform's supported range, comparing only major
 * and minor versions (patch differences are ignored).
 *
 * Out-of-sync thresholds:
 * - Below `minVersion` (major.minor):
 *   - `'much-older'` if `min.major - inst.major >= 2`, OR (`min.major >= 1 && inst.major === 0`),
 *     OR (`min.major === 0 && inst.major === 0 && min.minor - inst.minor >= 20`).
 *   - Otherwise `'older'`.
 * - Above `maxVersion` (major.minor):
 *   - `'much-newer'` if `inst.major - max.major >= 2`, OR (`max.major === 0 && inst.major >= 2`),
 *     OR (`inst.major === max.major && inst.minor - max.minor >= 20`).
 *   - Otherwise `'newer'`.
 */
export function evaluateHarnessVersion(
  harnessId: string,
  installedVersion?: string,
  detectedVia?: HarnessVersionInfo['detectedVia'],
  platform: NodeJS.Platform = process.platform
): HarnessVersionInfo {
  const checkedAt = new Date().toISOString()
  const harnessSpec = HARNESS_VERSION_SPECS[harnessId]
  const macosMajorMinor = platform === 'darwin' ? harnessSpec?.macosMajorMinor : undefined
  const spec = macosMajorMinor
    ? { minVersion: macosMajorMinor, maxVersion: macosMajorMinor, displayRange: `v${macosMajorMinor}.x` }
    : platform === 'win32' ? harnessSpec : undefined
  if (!spec) {
    return {
      ...(installedVersion ? { installedVersion } : {}),
      ...(detectedVia ? { detectedVia } : {}),
      status: 'unknown',
      checkedAt
    }
  }

  if (!installedVersion) {
    return {
      supportedRange: spec.displayRange,
      status: 'unknown',
      checkedAt
    }
  }

  const inst = parseSemver(installedVersion)
  if (!inst) {
    return {
      supportedRange: spec.displayRange,
      status: 'unknown',
      checkedAt
    }
  }

  const min = parseSemver(spec.minVersion)
  const max = parseSemver(spec.maxVersion)
  if (!min || !max) {
    return {
      installedVersion: inst.raw,
      supportedRange: spec.displayRange,
      ...(detectedVia ? { detectedVia } : {}),
      status: 'unknown',
      checkedAt
    }
  }

  let status: HarnessVersionStatus
  let message: string | undefined

  if (compareMajorMinor(inst, min) < 0) {
    const isMuchOlder =
      min.major - inst.major >= 2 ||
      (min.major >= 1 && inst.major === 0) ||
      (min.major === 0 && inst.major === 0 && min.minor - inst.minor >= 20)
    status = isMuchOlder ? 'much-older' : 'older'
    message = isMuchOlder
      ? `Installed v${inst.raw} is much older than supported (${spec.displayRange}). Consider updating this harness to avoid compatibility issues.`
      : `Installed v${inst.raw} is older than supported (${spec.displayRange}). Consider updating this harness.`
  } else if (compareMajorMinor(inst, max) > 0) {
    const isMuchNewer =
      inst.major - max.major >= 2 ||
      (max.major === 0 && inst.major >= 2) ||
      (inst.major === max.major && inst.minor - max.minor >= 20)
    status = isMuchNewer ? 'much-newer' : 'newer'
    message = isMuchNewer
      ? `Installed v${inst.raw} is much newer than supported (${spec.displayRange}); you may or may not encounter issues.`
      : `Installed v${inst.raw} is newer than supported (${spec.displayRange}); you may or may not encounter issues.`
  } else {
    status = 'supported'
  }

  return {
    installedVersion: inst.raw,
    supportedRange: spec.displayRange,
    status,
    ...(message ? { message } : {}),
    ...(detectedVia ? { detectedVia } : {}),
    checkedAt
  }
}

export function buildProbeEnv(
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  const delimiter = platform === 'win32' ? ';' : ':'
  const pathKey = platform === 'win32' ? (Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH') : 'PATH'
  const existingRaw = env[pathKey] ?? ''
  const existing = existingRaw.split(delimiter).filter(Boolean)

  let extras: string[]
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming')
    const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
    extras = [
      path.join(appData, 'npm'),
      path.join(localAppData, 'Volta', 'bin'),
      path.join(home, '.local', 'bin'),
      path.join(home, '.cargo', 'bin'),
      path.join(localAppData, 'Programs', 'Microsoft VS Code', 'bin'),
      path.join(localAppData, 'Programs', 'cursor', 'resources', 'app', 'bin'),
      path.join(localAppData, 'Programs', 'Windsurf', 'bin')
    ]
  } else {
    extras = [
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/bin',
      '/bin',
      path.join(home, '.local', 'bin'),
      path.join(home, '.npm-global', 'bin'),
      path.join(home, '.volta', 'bin'),
      path.join(home, '.cargo', 'bin'),
      path.join(home, 'bin')
    ]
  }

  const seen = new Set(existing.map((dir) => (platform === 'win32' ? dir.toLowerCase() : dir)))
  const missing = extras.filter((dir) => {
    const key = platform === 'win32' ? dir.toLowerCase() : dir
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  if (missing.length === 0) return env
  return { ...env, [pathKey]: [...existing, ...missing].join(delimiter) }
}

function expandMetadataPath(
  template: string,
  home: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv
): string {
  if (template.startsWith('~/') || template.startsWith('~\\')) {
    return path.join(home, template.slice(2))
  }
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
    const programFiles = env.ProgramFiles || env.PROGRAMFILES || 'C:\\Program Files'
    return template
      .replace(/%LOCALAPPDATA%/gi, localAppData)
      .replace(/%ProgramFiles%/gi, programFiles)
  }
  return template
}

async function probeCliVersion(
  candidates: CliProbeCandidate[],
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  timeoutMs: number
): Promise<string | null> {
  for (const candidate of candidates) {
    try {
      // Hardcoded binary names & args from HARNESS_VERSION_SPECS only; use cmd.exe on Windows to resolve .cmd shims cleanly without DEP0190
      const file = platform === 'win32' ? env.ComSpec || 'cmd.exe' : candidate.bin
      const args =
        platform === 'win32'
          ? ['/d', '/s', '/c', `${candidate.bin} ${candidate.args.join(' ')}`]
          : candidate.args
      const { stdout, stderr } = await execFileAsync(file, args, {
        env,
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 512 * 1024
      })
      const combined = `${stdout ?? ''}\n${stderr ?? ''}`
      const parsed = parseSemver(combined)
      if (parsed) return parsed.raw
    } catch {
      // Binary not installed, timed out, or exited non-zero — try next candidate
    }
  }
  return null
}

async function probeExtensionVersion(prefixes: string[], home: string): Promise<string | null> {
  const extensionRoots = [
    path.join(home, '.vscode', 'extensions'),
    path.join(home, '.cursor', 'extensions'),
    path.join(home, '.windsurf', 'extensions')
  ]
  const normalizedPrefixes = prefixes.map((p) => p.toLowerCase())
  let highest: ParsedSemver | null = null

  for (const root of extensionRoots) {
    const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const lowerName = entry.name.toLowerCase()
      if (!normalizedPrefixes.some((prefix) => lowerName.startsWith(prefix))) continue
      const pkgPath = path.join(root, entry.name, 'package.json')
      const content = await fs.readFile(pkgPath, 'utf8').catch(() => null)
      if (!content) continue
      try {
        const pkg = JSON.parse(content) as { version?: unknown }
        if (typeof pkg.version === 'string') {
          const parsed = parseSemver(pkg.version)
          if (parsed && (!highest || compareSemver(parsed, highest) > 0)) {
            highest = parsed
          }
        }
      } catch {
        // Ignore malformed package.json
      }
    }
  }

  return highest?.raw ?? null
}

function parsePlistVersion(plistXml: string): string | null {
  const shortMatch = plistXml.match(
    /<key>\s*CFBundleShortVersionString\s*<\/key>\s*<string>\s*([^<]+?)\s*<\/string>/i
  )
  if (shortMatch) {
    const parsed = parseSemver(shortMatch[1])
    if (parsed) return parsed.raw
  }
  const bundleMatch = plistXml.match(
    /<key>\s*CFBundleVersion\s*<\/key>\s*<string>\s*([^<]+?)\s*<\/string>/i
  )
  if (bundleMatch) {
    const parsed = parseSemver(bundleMatch[1])
    if (parsed) return parsed.raw
  }
  return null
}

async function probeAppMetadataVersion(
  appMetadataPaths: AppMetadataPaths,
  home: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv
): Promise<string | null> {
  const templates =
    platform === 'darwin'
      ? appMetadataPaths.darwin
      : platform === 'win32'
        ? appMetadataPaths.win32
        : appMetadataPaths.linux
  if (!templates?.length) return null

  for (const template of templates) {
    const filePath = expandMetadataPath(template, home, platform, env)
    const content = await fs.readFile(filePath, 'utf8').catch(() => null)
    if (!content) continue

    if (filePath.toLowerCase().endsWith('.plist')) {
      const version = parsePlistVersion(content)
      if (version) return version
    } else if (filePath.toLowerCase().endsWith('.json')) {
      try {
        const pkg = JSON.parse(content) as { version?: unknown }
        if (typeof pkg.version === 'string') {
          const parsed = parseSemver(pkg.version)
          if (parsed) return parsed.raw
        }
      } catch {
        // Ignore malformed JSON
      }
    }
  }
  return null
}

/**
 * Detects the installed version of a built-in harness via CLI probe, VS Code/IDE extension
 * metadata, or desktop app metadata, and evaluates it against `HARNESS_VERSION_SPECS`.
 * Never throws.
 */
export async function detectHarnessVersion(
  harnessId: string,
  options: DetectHarnessVersionOptions = {}
): Promise<HarnessVersionInfo> {
  const platform = options.platform ?? process.platform
  const evaluate = (version?: string, via?: HarnessVersionInfo['detectedVia']) =>
    evaluateHarnessVersion(harnessId, version, via, platform)
  try {
    const spec = HARNESS_VERSION_SPECS[harnessId]
    if (!spec) return evaluate()

    const home = options.home ?? os.homedir()
    const baseEnv = options.env ?? process.env
    const skipCli =
      options.skipCli ?? (baseEnv.HARNESS_SKIP_VERSION_PROBE === '1' || baseEnv.VITEST === 'true')
    const timeoutMs = options.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS

    const cacheKey = `${harnessId}\0${platform}\0${home}\0${skipCli ? '1' : '0'}`
    if (!options.forceRefresh) {
      const cached = versionCache.get(cacheKey)
      if (cached) return cached
    }

    let result: HarnessVersionInfo | undefined

    if (!skipCli && spec.cliCandidates?.length) {
      const probeEnv = buildProbeEnv(baseEnv, home, platform)
      const cliVersion = await probeCliVersion(spec.cliCandidates, probeEnv, platform, timeoutMs)
      if (cliVersion) {
        result = evaluate(cliVersion, 'cli')
      }
    }

    if (!result && spec.extensionPrefixes?.length) {
      const extVersion = await probeExtensionVersion(spec.extensionPrefixes, home)
      if (extVersion) {
        result = evaluate(extVersion, 'extension')
      }
    }

    if (!result && spec.appMetadataPaths) {
      const appVersion = await probeAppMetadataVersion(spec.appMetadataPaths, home, platform, baseEnv)
      if (appVersion) {
        result = evaluate(appVersion, 'app-metadata')
      }
    }

    if (!result) {
      result = evaluate()
    }

    versionCache.set(cacheKey, result)
    return result
  } catch {
    return evaluate()
  }
}
