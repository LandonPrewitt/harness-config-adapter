import { constants } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { readServers, setServer } from '../../core/formats'
import { fingerprint } from '../../core/linking'
import { digest, openState, readText, writeChecked } from '../../core/state/store'
import type { DiscoveredAssetKind, DiscoveredHarnessAsset, HarnessStatus, ScanResult } from '../../shared/ipc'

const pluginManifests: Partial<Record<NonNullable<HarnessStatus['pluginFormat']>, string>> = {
  'claude-code': '.claude-plugin/plugin.json',
  codex: '.codex-plugin/plugin.json',
  antigravity: '.antigravity-plugin/plugin.json',
  'gemini-cli': 'gemini-extension.json',
  cursor: '.cursor-plugin/plugin.json',
  generic: 'plugin.json'
}

export async function isStandalonePlugin(harness: HarnessStatus, source: string): Promise<boolean> {
  const stat = await fs.lstat(source).catch(() => undefined)
  if (!stat) return false
  if (harness.pluginFormat === 'opencode') {
    return stat.isFile() && /\.(?:ts|js|mjs|cjs)$/i.test(source) &&
      !/\.(?:config|test|spec|d)\.[^.]+$/i.test(source)
  }
  const manifest = pluginManifests[harness.pluginFormat ?? 'none']
  if (!manifest || !stat.isDirectory()) return false
  const filename = path.join(source, manifest)
  const marker = await fs.lstat(filename).catch(() => undefined)
  return Boolean(marker?.isFile() && exactPath(await fs.realpath(filename), filename))
}

function includesPath(parent: string, child: string): boolean {
  // Case-insensitive comparison also protects shared paths on case-insensitive macOS volumes.
  const rel = path.relative(path.resolve(parent).toLowerCase(), path.resolve(child).toLowerCase())
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
}

function samePath(a: string, b: string): boolean {
  return includesPath(a, b) && includesPath(b, a)
}

function exactPath(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

function resourcePaths(harness: HarnessStatus): Array<[DiscoveredAssetKind, string]> {
  const parent = path.dirname(harness.skillsPath)
  const paths: Array<[DiscoveredAssetKind, string]> = [
    ['skill', harness.skillsPath],
    ['instruction', path.join(parent, 'instructions')],
    ['agent', harness.agentsPath ?? path.join(parent, 'agents')],
    ['plugin', harness.pluginsPath ?? path.join(parent, 'plugins')]
  ]
  if (harness.instructionsPath) paths.push(['instruction', harness.instructionsPath])
  if (harness.mcpConfigPath) paths.push(['mcp', harness.mcpConfigPath])
  return paths
}

export function deletionPaths(scan: Pick<ScanResult, 'centralRoot' | 'harnesses'>) {
  const resolved = new Map<string, Promise<string>>()
  const paths = scan.harnesses.flatMap(harness =>
    resourcePaths(harness).map(([kind, target]) => ({ harness, kind, target })))
  return async (harness: HarnessStatus, kind: DiscoveredAssetKind, source: string): Promise<boolean> => {
    const targets = [scan.centralRoot, ...paths
      .filter(other => other.harness !== harness || other.kind !== kind &&
        // Claude Code keeps skills and plugins as separate folders inside one parent.
        !(harness.pluginsPath === harness.skillsPath && [kind, other.kind].every(k => k === 'skill' || k === 'plugin')))
      .map(other => other.target)]
    for (const target of targets) {
      let real = resolved.get(target)
      if (!real) {
        real = fs.realpath(target).catch(() => target)
        resolved.set(target, real)
      }
      if ([target, await real].some(p => includesPath(p, source) || includesPath(source, p))) return false
    }
    return true
  }
}

export async function isSafeHarnessAssetPath(
  harness: HarnessStatus,
  kind: DiscoveredAssetKind,
  source: string,
  isUnshared: ReturnType<typeof deletionPaths>
) {
  if (!path.isAbsolute(source) || path.normalize(source) !== source) return
  const parent = path.dirname(source)
  const harnessParent = path.dirname(harness.skillsPath)
  const isExpectedPath = {
    skill: !samePath(source, harness.skillsPath) && includesPath(harness.skillsPath, source),
    instruction: source === harness.instructionsPath || parent === path.join(harnessParent, 'instructions'),
    agent: parent === (harness.agentsPath ?? path.join(harnessParent, 'agents')),
    plugin: parent === (harness.pluginsPath ?? path.join(harnessParent, 'plugins')),
    mcp: source === harness.mcpConfigPath && harness.mcpFormat !== 'none'
  }[kind]
  if (!isExpectedPath) return
  if (harness.isCustom) {
    const root = harness.configRootPath
    const home = os.homedir()
    const sharedRoots = [home, path.join(home, '.config'), path.join(home, 'Library', 'Application Support'),
      process.env.APPDATA].filter((dir): dir is string => Boolean(dir))
    if (!root || !includesPath(home, root) || sharedRoots.some(dir => samePath(dir, root)) ||
        samePath(source, root) || !includesPath(root, source)) return
  }

  // Compare both declared and resolved locations; never mutate through a redirected parent.
  if (!exactPath(parent, await fs.realpath(parent))) return
  return isUnshared(harness, kind, source)
}

export async function deletionSnapshot(
  scan: ScanResult,
  dto: DiscoveredHarnessAsset,
  entries: Awaited<ReturnType<typeof openState>>['entries'],
  isUnshared = deletionPaths(scan)
): Promise<{ token: string; raw?: string } | undefined> {
  const harness = scan.harnesses.find(h => h.id === dto.harnessId)
  if (!harness || !(harness.detected || harness.enabled) || dto.isBuiltIn || dto.isSymlink) return
  const { kind, assetId, sourcePath: source } = dto
  if (!(await isSafeHarnessAssetPath(harness, kind, source, isUnshared))) return
  const parent = path.dirname(source)

  const ownerId = kind === 'instruction'
    ? digest([kind, source])
    : digest([harness.id, kind, assetId, source])
  if (entries[ownerId]?.managed) return

  const stat = await fs.lstat(source, { bigint: true })
  const parentStat = await fs.stat(parent, { bigint: true })
  if (!(stat.isFile() || stat.isDirectory()) || stat.dev !== parentStat.dev ||
      !(stat.mode & 0o222n) || !(parentStat.mode & 0o222n) ||
      (stat.isFile() && stat.nlink !== 1n)) return
  await fs.access(source, constants.W_OK)
  await fs.access(parent, constants.W_OK | constants.X_OK)
  if (kind === 'plugin' && !(await isStandalonePlugin(harness, source))) return
  if (kind === 'skill' && (stat.isDirectory()
    ? !(await fs.lstat(path.join(source, 'SKILL.md')).catch(() => undefined))?.isFile()
    : !source.toLowerCase().endsWith('.md'))) return
  if ((kind === 'instruction' || kind === 'agent') &&
      (!stat.isFile() || !source.toLowerCase().endsWith('.md'))) return

  const identity = [stat.dev, stat.ino, stat.mode, stat.mtimeNs, stat.ctimeNs].map(String)
  const parentIdentity = [parentStat.dev, parentStat.ino].map(String)
  if (kind === 'mcp') {
    const raw = await readText(source)
    if (raw === undefined || !Object.hasOwn(readServers(harness.mcpFormat, raw), assetId)) return
    return { token: digest([scan.centralRoot, dto.id, harness.mcpFormat, identity, parentIdentity, raw]), raw }
  }
  if (kind === 'instruction' && /<!--\s*(?:BEGIN|END):\s*harness-config-adapter managed instructions/i
    .test((await readText(source)) ?? '')) return
  return { token: digest([scan.centralRoot, dto.id, identity, parentIdentity, await fingerprint(source)]) }
}

export async function deleteDiscoveredSource(scan: ScanResult, dto: DiscoveredHarnessAsset, token: string) {
  const changed = () => new Error('This item changed or can no longer be deleted safely. Rescan and try again.')
  const verify = async () => {
    const { entries } = await openState(scan.centralRoot)
    const current = await deletionSnapshot(scan, dto, entries).catch(() => undefined)
    if (!current || current.token !== token) throw changed()
    return current
  }
  const { raw } = await verify()
  const source = dto.sourcePath
  const format = scan.harnesses.find(h => h.id === dto.harnessId)!.mcpFormat
  const next = raw === undefined ? undefined : setServer(format, raw, dto.assetId, undefined)
  const backupDir = await fs.mkdtemp(path.join(path.dirname(source), '.hca-deleted-'))
  const backupPath = path.join(backupDir, path.basename(source))
  let backedUp = false
  try {
    if (raw !== undefined && next !== undefined) {
      await fs.writeFile(backupPath, raw, { flag: 'wx', mode: 0o600 })
      backedUp = true
      await writeChecked(source, raw, next, verify)
    } else {
      await verify()
      // Same-directory rename keeps the selected asset recoverable and never traverses its contents.
      await fs.rename(source, backupPath)
      backedUp = true
    }
  } finally {
    if (!backedUp) await fs.rmdir(backupDir).catch(() => {})
  }
  return { backupPath, message: `Deleted “${dto.displayName}” from ${dto.harnessName}. A recovery copy was kept.` }
}
