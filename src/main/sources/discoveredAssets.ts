import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { readServers } from '../../core/formats'
import { detectHarnesses } from '../../core/harnesses/detect'
import { fromNative } from '../../core/harnesses/mcp'
import {
  fingerprint,
  isPathInsideDir,
  linkSkill,
  realpathWithMissingTail,
  resolveSkill,
  resolveSymlinkDestinations
} from '../../core/linking'
import { inspectCentralAgentLink } from '../../core/sync/agents'
import { digest, openState } from '../../core/state/store'
import { runResolveConflict } from '../../core'
import { parseSkillFrontmatter } from './gitSources'
import { readCanonicalMcps, saveCanonicalMcp } from './localAssets'
import { deleteDiscoveredSource, deletionPaths, deletionSnapshot, isSafeHarnessAssetPath, isStandalonePlugin } from './discoveredDeletion'
import type {
  AppSettings,
  DiscoveredHarnessAsset,
  HarnessStatus,
  ScanResult,
  TransferMode
} from '../../shared/ipc'

interface StoredDiscoveredAsset {
  dto: DiscoveredHarnessAsset
  harness: HarnessStatus
  rawMcpValue?: unknown
}

const discoveredCache = new Map<string, StoredDiscoveredAsset>()

function makeAssetId(parts: string[]): string {
  return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16)
}

async function safeRealpath(p: string): Promise<string> {
  return fs.realpath(p).catch(() => path.resolve(p))
}

function isInsideDir(childPath: string, parentDir: string): boolean {
  const rel = path.relative(path.resolve(parentDir).toLowerCase(), path.resolve(childPath).toLowerCase())
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

const MAX_SKILL_SCAN_DEPTH = 5
const SKIP_SKILL_DIRS = new Set(['node_modules', '__pycache__'])

function isSamePath(a: string, b: string): boolean {
  return process.platform === 'win32'
    ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
    : path.resolve(a) === path.resolve(b)
}

export interface BuiltInDetectionResult {
  isBuiltIn: boolean
  reason?: string
}

const BUILTIN_NAME_PATTERN =
  /^(?:\.system|system|builtin|built-in|bundled|cache|marketplaces|official|default)$/i

const GENERAL_BUILTIN_PATH_SEGMENTS = [
  '/.system/',
  '/builtin/',
  '/built-in/',
  '/bundled/',
  '/prepackaged/',
  '/preinstalled/',
  '/default-skills/',
  '/vendor/'
] as const

const HARNESS_DISPLAY_NAMES: Record<string, string> = {
  'claude-code': 'Claude Code',
  'codex-cli': 'OpenAI Codex CLI',
  antigravity: 'Google Antigravity',
  cursor: 'Cursor',
  'gemini-cli': 'Gemini CLI',
  opencode: 'OpenCode'
}

function formatBuiltInReason(harnessId: string, suffix?: string): string {
  const label = HARNESS_DISPLAY_NAMES[harnessId.toLowerCase()] ?? 'this harness'
  return suffix ? `Prepackaged with ${label} (${suffix})` : `Prepackaged with ${label}`
}

export function detectBuiltInAsset(
  harnessId: string,
  kind: DiscoveredHarnessAsset['kind'],
  assetId: string,
  sourcePath: string,
  description?: string
): BuiltInDetectionResult {
  const lowerHarness = harnessId.toLowerCase()
  const lowerId = assetId.toLowerCase()
  const lowerPath = sourcePath.toLowerCase().replace(/\\/g, '/')
  const descLower = (description ?? '').toLowerCase()
  const descPathLower = descLower.replace(/\\/g, '/')

  // 1. Harness-specific prepackaged locations & metadata
  if (lowerHarness === 'claude-code') {
    if (
      lowerPath.includes('/.claude/skills/synced/') ||
      lowerPath.includes('/skills/synced/') ||
      lowerPath.endsWith('/.claude/skills/synced')
    ) {
      return { isBuiltIn: true, reason: formatBuiltInReason(lowerHarness, 'synced') }
    }
    if (
      lowerPath.includes('/.claude/plugins/cache/') ||
      lowerPath.includes('/.claude/plugins/marketplaces/') ||
      lowerPath.includes('/.claude/plugins/bundled/')
    ) {
      return { isBuiltIn: true, reason: formatBuiltInReason(lowerHarness) }
    }
    if (
      kind === 'plugin' &&
      (descLower === '1 item found (cache)' ||
        descLower.includes('known_marketplaces.json') ||
        descLower.includes('plugin-directory-cache') ||
        descLower.includes('installed_plugins.json'))
    ) {
      return { isBuiltIn: true, reason: formatBuiltInReason(lowerHarness) }
    }
  }

  if (lowerHarness === 'codex-cli') {
    if (lowerPath.includes('/.codex/skills/.system/') || lowerPath.includes('/.system/')) {
      return { isBuiltIn: true, reason: formatBuiltInReason(lowerHarness) }
    }
  }

  if (lowerHarness === 'antigravity') {
    if (
      lowerPath.includes('/antigravity-acp/builtin/') ||
      lowerPath.includes('/.gemini/antigravity/builtin/') ||
      lowerPath.includes('/builtin/')
    ) {
      return { isBuiltIn: true, reason: formatBuiltInReason(lowerHarness) }
    }
  }

  if (lowerHarness === 'cursor') {
    if (
      lowerPath.includes('/skills-cursor/') ||
      lowerPath.includes('/builtin/') ||
      lowerPath.includes('/bundled/')
    ) {
      return { isBuiltIn: true, reason: formatBuiltInReason(lowerHarness) }
    }
  }

  // 2. General cross-harness prepackaged patterns across all 5 kinds
  if (BUILTIN_NAME_PATTERN.test(lowerId)) {
    return { isBuiltIn: true, reason: formatBuiltInReason(lowerHarness) }
  }

  if (GENERAL_BUILTIN_PATH_SEGMENTS.some((seg) => lowerPath.includes(seg))) {
    return { isBuiltIn: true, reason: formatBuiltInReason(lowerHarness) }
  }

  if (
    kind === 'plugin' &&
    (descLower === '1 item found (cache)' ||
      descLower.includes('known_marketplaces.json') ||
      descLower.includes('plugin-directory-cache'))
  ) {
    return { isBuiltIn: true, reason: formatBuiltInReason(lowerHarness) }
  }

  if (
    kind === 'mcp' &&
    GENERAL_BUILTIN_PATH_SEGMENTS.some((seg) => descPathLower.includes(seg))
  ) {
    return { isBuiltIn: true, reason: formatBuiltInReason(lowerHarness) }
  }

  return { isBuiltIn: false }
}

export async function discoverExternalAssets(
  scan: ScanResult,
  ignoredIds: string[] = []
): Promise<DiscoveredHarnessAsset[]> {
  const found = new Map<string, StoredDiscoveredAsset>()
  const ignoredSet = new Set(ignoredIds)
  const results: DiscoveredHarnessAsset[] = []
  const ownership = await openState(scan.centralRoot).catch(() => undefined)
  const state = ownership ?? { entries: {} as Record<string, { managed?: string; ignored?: string }> }

  const centralSkillsReal = await realpathWithMissingTail(path.join(scan.centralRoot, 'skills'))
  const centralDisabledSkillsReal = await realpathWithMissingTail(
    path.join(scan.centralRoot, '.disabled', 'skills')
  )
  const centralSourcesReal = await realpathWithMissingTail(path.join(scan.centralRoot, '.sources'))
  const centralPluginsReal = await realpathWithMissingTail(path.join(scan.centralRoot, 'plugins'))
  const centralPluginSourcesReal = await realpathWithMissingTail(
    path.join(scan.centralRoot, '.plugin-sources')
  )
  const centralSkillLinkRoots = [
    centralSkillsReal,
    centralDisabledSkillsReal,
    centralSourcesReal,
    centralPluginsReal,
    centralPluginSourcesReal
  ]
  const centralSkillIds = new Set(scan.skills.map((s) => s.id.toLowerCase()))
  const centralMcpIds = new Set(scan.mcps.map((m) => m.id))
  const centralInstructionFiles = new Set<string>()
  for (const dir of [
    path.join(scan.centralRoot, 'instructions'),
    path.join(scan.centralRoot, '.disabled', 'instructions')
  ]) {
    const files = await fs.readdir(dir).catch(() => [] as string[])
    for (const f of files) {
      if (f.toLowerCase().endsWith('.md')) centralInstructionFiles.add(f.toLowerCase())
    }
  }
  const agentDirs = [path.join(scan.centralRoot, 'agents'), path.join(scan.centralRoot, '.disabled', 'agents')]
  const centralAgentDirs = await Promise.all(agentDirs.map(safeRealpath))
  const [activeAgents, disabledAgents] = await Promise.all(agentDirs.map(async (dir) => {
    const files = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    return files.filter(file => file.isFile()).map(file => file.name)
  }))
  const activeAgentFiles = new Set(activeAgents)
  const centralAgentFiles = new Set([...activeAgents, ...disabledAgents].map(name => name.toLowerCase()))
  const isUnshared = deletionPaths(scan)

  const targetHarnesses = scan.harnesses.filter((h) => h.detected || h.enabled)

  for (const harness of targetHarnesses) {
    const sharesSkillsFolder = harness.pluginsPath === harness.skillsPath
    // 1. Discover pre-existing skills outside the central store
    const harnessSkillsReal = await safeRealpath(harness.skillsPath)
    if (!isInsideDir(harnessSkillsReal, centralSkillsReal)) {
      const visitedDirs = new Set<string>([
        process.platform === 'win32' ? harnessSkillsReal.toLowerCase() : harnessSkillsReal
      ])
      const scanSkillsDir = async (dirPath: string, depth: number): Promise<void> => {
        const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => [])
        for (const entry of entries) {
          if (entry.name.startsWith('.') || SKIP_SKILL_DIRS.has(entry.name)) continue
          const fullPath = path.join(dirPath, entry.name)
          const stat = await fs.lstat(fullPath).catch(() => null)
          if (!stat) continue

          // Reported with the plugins below, including everything inside it.
          if (depth === 0 && sharesSkillsFolder && await isStandalonePlugin(harness, fullPath).catch(() => false)) continue

          const isSymlink = stat.isSymbolicLink()
          if (isSymlink) {
            const linkTargets = await resolveSymlinkDestinations(fullPath)
            const pointsInsideCentral = linkTargets.some((target) =>
              centralSkillLinkRoots.some((rootDir) => isPathInsideDir(target, rootDir))
            )
            if (pointsInsideCentral) {
              // Already linked to central store (local skill, disabled skill, .sources repo skill, or bundled plugin skill)
              continue
            }
          } else if (!stat.isDirectory()) {
            if (depth !== 0 || !entry.name.toLowerCase().endsWith('.md')) continue
            // Skip Windows synced-copy files already managed by our sync engine
            const stateId = digest([harness.id, 'skill', entry.name, fullPath])
            const managedFp = state.entries[stateId]?.managed
            if (managedFp && (await fingerprint(fullPath).catch(() => '')) === managedFp) {
              continue
            }
          }

          let displayName = entry.name
          let description = ''
          if (stat.isDirectory() || isSymlink) {
            const targetStat = isSymlink ? await fs.stat(fullPath).catch(() => null) : stat
            if (targetStat?.isDirectory()) {
              const skillMd = await fs
                .readFile(path.join(fullPath, 'SKILL.md'), 'utf8')
                .catch(() => null)
              if (skillMd === null) {
                // Non-skill directory: descend into real directories (not symlinks) up to max depth
                if (!isSymlink && depth < MAX_SKILL_SCAN_DEPTH) {
                  const realDir = await safeRealpath(fullPath)
                  const dirKey = process.platform === 'win32' ? realDir.toLowerCase() : realDir
                  if (!visitedDirs.has(dirKey)) {
                    visitedDirs.add(dirKey)
                    await scanSkillsDir(fullPath, depth + 1)
                  }
                }
                continue
              }
              if (!isSymlink) {
                // Skip Windows synced-copy directories already managed by our sync engine
                const stateId = digest([harness.id, 'skill', entry.name, fullPath])
                const managedFp = state.entries[stateId]?.managed
                if (managedFp && (await fingerprint(fullPath).catch(() => '')) === managedFp) {
                  continue
                }
              }
              const parsed = parseSkillFrontmatter(skillMd, entry.name)
              displayName = parsed.displayName
              description = parsed.description
            } else if (depth !== 0) {
              continue
            }
          }

          const alreadyInCentral = centralSkillIds.has(entry.name.toLowerCase())
          const matchingConflict =
            depth === 0
              ? scan.conflicts.find(
                  (c) =>
                    c.harnessId === harness.id &&
                    c.kind === 'skill' &&
                    c.assetId.toLowerCase() === entry.name.toLowerCase()
                )
              : undefined
          const id = makeAssetId([harness.id, 'skill', entry.name, fullPath])
          const dto: DiscoveredHarnessAsset = {
            id,
            harnessId: harness.id,
            harnessName: harness.name,
            kind: 'skill',
            assetId: entry.name,
            displayName,
            description:
              description ||
              (isSymlink
                ? 'External symlink (outside central store)'
                : 'Pre-existing local skill'),
            sourcePath: fullPath,
            alreadyInCentral,
            isSymlink,
            canImport: !isSymlink && !alreadyInCentral,
            canReplace: alreadyInCentral,
            conflictId: matchingConflict?.id
          }
          results.push(dto)
          found.set(id, { dto, harness })
        }
      }
      await scanSkillsDir(harness.skillsPath, 0)
    }

    // 2. Discover pre-existing or duplicate MCP servers in harness configs
    if (harness.mcpConfigPath && harness.mcpFormat !== 'none') {
      const rawText = await fs.readFile(harness.mcpConfigPath, 'utf8').catch(() => null)
      if (rawText !== null) {
        try {
          const servers = readServers(harness.mcpFormat, rawText)
          for (const [serverId, rawVal] of Object.entries(servers)) {
            const inCentral = centralMcpIds.has(serverId)
            const matchingConflict = scan.conflicts.find(
              (c) => c.harnessId === harness.id && c.kind === 'mcp' && c.assetId === serverId
            )
            // If it's already in central and NOT conflicting, it's cleanly synced — skip
            if (inCentral && !matchingConflict) continue

            let detail = ''
            let canImport = false
            try {
              const canonical = fromNative(harness.mcpFormat, serverId, rawVal)
              detail =
                canonical.transport === 'stdio'
                  ? `${canonical.command ?? ''} ${(canonical.args ?? []).join(' ')}`.trim()
                  : canonical.url ?? ''
              canImport = !inCentral
            } catch (err: unknown) {
              detail = err instanceof Error ? err.message : 'Custom MCP format'
            }

            const id = makeAssetId([harness.id, 'mcp', serverId, harness.mcpConfigPath])
            const dto: DiscoveredHarnessAsset = {
              id,
              harnessId: harness.id,
              harnessName: harness.name,
              kind: 'mcp',
              assetId: serverId,
              displayName: serverId,
              description: inCentral
                ? `Duplicate entry in ${path.basename(harness.mcpConfigPath)}`
                : `Configured in ${path.basename(harness.mcpConfigPath)}`,
              sourcePath: harness.mcpConfigPath,
              alreadyInCentral: inCentral,
              isSymlink: false,
              detail,
              canImport,
              canReplace: inCentral && Boolean(matchingConflict),
              conflictId: matchingConflict?.id
            }
            results.push(dto)
            found.set(id, { dto, harness, rawMcpValue: rawVal })
          }
        } catch {
          // Unparseable harness config — skip discovery silently
        }
      }
    }

    // 3. Discover pre-existing instruction files (both <harness>/instructions/*.md and global instructionsPath)
    const harnessParentDir = path.dirname(harness.skillsPath)
    const seenInstructionPaths = new Set<string>()
    const instructionsDir = path.join(harnessParentDir, 'instructions')
    const instrEntries = await fs.readdir(instructionsDir, { withFileTypes: true }).catch(() => [])
    for (const entry of instrEntries) {
      if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.toLowerCase().endsWith('.md')) {
        continue
      }
      const fullPath = path.join(instructionsDir, entry.name)
      seenInstructionPaths.add(path.resolve(fullPath).toLowerCase())
      const content = await fs.readFile(fullPath, 'utf8').catch(() => '')
      const heading = content.match(/^#\s+(.+)$/m)?.[1]?.trim()
      const alreadyInCentral = centralInstructionFiles.has(entry.name.toLowerCase())
      const id = makeAssetId([harness.id, 'instruction', entry.name, fullPath])
      const dto: DiscoveredHarnessAsset = {
        id,
        harnessId: harness.id,
        harnessName: harness.name,
        kind: 'instruction',
        assetId: entry.name,
        displayName: heading || entry.name.replace(/\.md$/i, ''),
        description: `Instruction file in ${harness.name} instructions/`,
        sourcePath: fullPath,
        alreadyInCentral,
        isSymlink: false,
        canImport: !alreadyInCentral,
        canReplace: alreadyInCentral
      }
      results.push(dto)
      found.set(id, { dto, harness })
    }

    if (
      harness.instructionsPath &&
      !seenInstructionPaths.has(path.resolve(harness.instructionsPath).toLowerCase())
    ) {
      const content = await fs.readFile(harness.instructionsPath, 'utf8').catch(() => null)
      if (content && content.trim()) {
        // Strip our own managed block to check whether there is personal/unmanaged instruction content
        const stripped = content
          .replace(
            /<!--\s*BEGIN:\s*harness-config-adapter managed instructions\s*-->[\s\S]*?<!--\s*END:\s*harness-config-adapter managed instructions\s*-->/g,
            ''
          )
          .trim()
        if (stripped.length > 0) {
          const suggestedFile = `${harness.id}-${path.basename(harness.instructionsPath).toLowerCase()}`
          const alreadyInCentral = centralInstructionFiles.has(suggestedFile)
          const heading = stripped.match(/^#\s+(.+)$/m)?.[1]?.trim()
          const id = makeAssetId([harness.id, 'instruction', suggestedFile, harness.instructionsPath])
          const dto: DiscoveredHarnessAsset = {
            id,
            harnessId: harness.id,
            harnessName: harness.name,
            kind: 'instruction',
            assetId: suggestedFile,
            displayName: heading || `${harness.name} ${path.basename(harness.instructionsPath)}`,
            description: `Pre-existing global ${path.basename(harness.instructionsPath)}`,
            sourcePath: harness.instructionsPath,
            alreadyInCentral,
            isSymlink: false,
            canImport: !alreadyInCentral,
            canReplace: alreadyInCentral
          }
          results.push(dto)
          found.set(id, { dto, harness })
        }
      }
    }

    // 4. Discover pre-existing agent configs (explicit harness.agentsPath or <harness>/agents/*.md)
    const agentsDir = harness.agentsPath ?? path.join(harnessParentDir, 'agents')
    const agentEntries = await fs.readdir(agentsDir, { withFileTypes: true }).catch(() => [])
    for (const entry of agentEntries) {
      if (entry.name.startsWith('.') || !entry.name.toLowerCase().endsWith('.md')) continue
      const fullPath = path.join(agentsDir, entry.name)
      const stat = await fs.lstat(fullPath).catch(() => null)
      if (!stat) continue
      const isSymlink = stat.isSymbolicLink()
      if (isSymlink) {
        const targetReal = await fs.realpath(fullPath).catch(() => undefined)
        if (targetReal && centralAgentDirs.some(dir => isInsideDir(targetReal, dir))) continue
        if (await inspectCentralAgentLink(scan.centralRoot, fullPath).catch(() => undefined)) continue
      } else if (!stat.isFile()) {
        continue
      } else {
        // Skip Windows synced-copy agent files already managed by our sync engine
        const stateId = digest([harness.id, 'agent', entry.name, fullPath])
        const managedFp = state.entries[stateId]?.managed
        if (managedFp && (await fingerprint(fullPath).catch(() => '')) === managedFp) {
          continue
        }
      }

      const content = await fs.readFile(fullPath, 'utf8').catch(() => '')
      const fallback = entry.name.replace(/\.md$/i, '')
      const { displayName, description } = parseSkillFrontmatter(content, fallback)
      const alreadyInCentral = centralAgentFiles.has(entry.name.toLowerCase())
      const id = makeAssetId([harness.id, 'agent', entry.name, fullPath])
      const dto: DiscoveredHarnessAsset = {
        id,
        harnessId: harness.id,
        harnessName: harness.name,
        kind: 'agent',
        assetId: entry.name,
        displayName,
        description: description || `Agent config in ${harness.name} agents/`,
        sourcePath: fullPath,
        alreadyInCentral,
        isSymlink,
        canImport: !isSymlink && !alreadyInCentral,
        canReplace: !isSymlink && activeAgentFiles.has(entry.name) &&
          Boolean(await isSafeHarnessAssetPath(harness, 'agent', fullPath, isUnshared).catch(() => false))
      }
      results.push(dto)
      found.set(id, { dto, harness })
    }

    // 5. Surface harness plugin directories for visibility
    const pluginDirs = [...new Set([
      harness.pluginsPath ?? path.join(harnessParentDir, 'plugins'),
      ...(sharesSkillsFolder ? [path.join(harnessParentDir, 'plugins')] : [])
    ])].map(folderPath => ({ name: 'plugins', folderPath }))
    for (const { name: extraFolder, folderPath } of pluginDirs) {
      const folderEntries = await fs.readdir(folderPath, { withFileTypes: true }).catch(() => null)
      if (!folderEntries) continue
      const visible = []
      for (const e of folderEntries) {
        if (e.name.startsWith('.')) continue
        const entryPath = path.join(folderPath, e.name)
        const stateId = digest([harness.id, 'plugin', e.name, entryPath])
        const managedFp = state.entries[stateId]?.managed
        if (managedFp && (await fingerprint(entryPath).catch(() => '')) === managedFp) {
          continue
        }
        if (await isStandalonePlugin(harness, entryPath).catch(() => false)) {
          const id = makeAssetId([harness.id, 'plugin', e.name, entryPath])
          const dto: DiscoveredHarnessAsset = {
            id,
            harnessId: harness.id,
            harnessName: harness.name,
            kind: 'plugin',
            assetId: e.name,
            displayName: e.name,
            description: `Local plugin in ${harness.name}`,
            sourcePath: entryPath,
            alreadyInCentral: false,
            isSymlink: false,
            canImport: false
          }
          results.push(dto)
          found.set(id, { dto, harness })
          continue
        }
        // Anything else in a shared folder is a skill, which is listed above.
        if (!sharesSkillsFolder || folderPath !== harness.skillsPath) visible.push(e)
      }
      if (visible.length === 0) continue

      const id = makeAssetId([harness.id, 'plugin', extraFolder, folderPath])
      const dto: DiscoveredHarnessAsset = {
        id,
        harnessId: harness.id,
        harnessName: harness.name,
        kind: 'plugin',
        assetId: extraFolder,
        displayName: `${harness.name} ${extraFolder}`,
        description: `${visible.length} item${visible.length === 1 ? '' : 's'} found (${visible
          .slice(0, 3)
          .map((e) => e.name)
          .join(', ')}${visible.length > 3 ? ', ...' : ''})`,
        sourcePath: folderPath,
        alreadyInCentral: false,
        isSymlink: false,
        canImport: false
      }
      results.push(dto)
      found.set(id, { dto, harness })
    }
  }

  // Annotate built-in status, user-ignored status, and cross-harness duplicates
  for (const item of results) {
    const builtIn = detectBuiltInAsset(
      item.harnessId,
      item.kind,
      item.assetId,
      item.sourcePath,
      item.detail ? `${item.description} ${item.detail}` : item.description
    )
    item.isBuiltIn = builtIn.isBuiltIn
    item.builtInReason = builtIn.reason
    item.ignored = ignoredSet.has(item.id)
    if (ownership) {
      const snapshot = await deletionSnapshot(scan, item, ownership.entries, isUnshared).catch(() => undefined)
      const stored = found.get(item.id)!
      if (snapshot && (snapshot.raw === undefined || digest(readServers(stored.harness.mcpFormat,
        snapshot.raw)[item.assetId]) === digest(stored.rawMcpValue))) {
        item.deletionToken = snapshot.token
      }
    }
  }

  const byKey = new Map<string, DiscoveredHarnessAsset[]>()
  for (const item of results) {
    if (item.kind === 'plugin') continue
    const key = `${item.kind}:${item.assetId.toLowerCase()}`
    const list = byKey.get(key) ?? []
    list.push(item)
    byKey.set(key, list)
  }
  for (const list of byKey.values()) {
    if (list.length > 1) {
      for (const item of list) {
        item.duplicateHarnesses = list
          .filter((other) => other.harnessId !== item.harnessId)
          .map((other) => other.harnessName)
      }
    }
  }

  discoveredCache.clear()
  for (const [id, item] of found) discoveredCache.set(id, item)
  return results.sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) ||
      a.harnessName.localeCompare(b.harnessName) ||
      a.assetId.localeCompare(b.assetId)
  )
}

export async function deleteDiscoveredAsset(scan: ScanResult, id: string, token: string) {
  const item = typeof id === 'string' ? discoveredCache.get(id) : undefined
  if (!item?.dto.deletionToken || token !== item.dto.deletionToken) {
    throw new Error('This item is no longer available for deletion. Rescan and try again.')
  }
  const result = await deleteDiscoveredSource(scan, item.dto, token)
  discoveredCache.delete(id)
  return result
}

export async function replaceDuplicateAsset(
  settings: AppSettings,
  discoveredId: string
): Promise<{ ok: boolean; message: string; backupPath?: string }> {
  const item = discoveredCache.get(discoveredId)
  if (!item) {
    throw new Error('Duplicate item not found. Please re-scan first.')
  }

  const { dto, harness } = item
  if (!dto.canReplace) {
    throw new Error(`"${dto.assetId}" cannot be replaced automatically.`)
  }

  // If this duplicate is tracked as an active core conflict, delegate directly to core conflict resolution
  if (dto.conflictId) {
    const res = await runResolveConflict(settings, dto.conflictId, 'backup-and-replace')
    discoveredCache.delete(discoveredId)
    return res
  }

  if (dto.kind === 'skill') {
    const centralSkillPath = path.join(settings.centralRoot, 'skills', dto.assetId)
    const existsCentral = await fs.lstat(centralSkillPath).then(() => true, () => false)
    if (!existsCentral) {
      throw new Error(`Central skill "${dto.assetId}" was not found.`)
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomUUID().slice(0, 8)
    const folder = harness.id.replace(/[^a-zA-Z0-9_-]/g, '_')
    const backupPath = path.join(settings.centralRoot, '.backups', stamp, folder, dto.assetId)

    const topLevelTarget = path.join(harness.skillsPath, dto.assetId)
    if (!isSamePath(dto.sourcePath, topLevelTarget)) {
      await fs.lstat(dto.sourcePath)
      await fs.mkdir(path.dirname(backupPath), { recursive: true })
      let movedAtomically = false
      try {
        await fs.rename(dto.sourcePath, backupPath)
        movedAtomically = true
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException)?.code
        if (code !== 'EXDEV') throw err
        await fs.cp(dto.sourcePath, backupPath, { recursive: true, verbatimSymlinks: true })
        await fs.rm(dto.sourcePath, { recursive: true, force: true })
      }

      const topLevelExists = await fs.lstat(topLevelTarget).then(() => true, () => false)
      if (!topLevelExists) {
        try {
          await linkSkill(centralSkillPath, topLevelTarget)
        } catch (err) {
          if (movedAtomically) {
            await fs.rename(backupPath, dto.sourcePath).catch(async () => {
              await fs.cp(backupPath, dto.sourcePath, { recursive: true, verbatimSymlinks: true })
            })
          } else {
            await fs.cp(backupPath, dto.sourcePath, { recursive: true, verbatimSymlinks: true })
          }
          throw err
        }
      }

      discoveredCache.delete(discoveredId)
      return {
        ok: true,
        message: `Replaced nested duplicate "${dto.assetId}" in ${harness.name} with a top-level link to central (backup saved).`,
        backupPath
      }
    }

    await resolveSkill(centralSkillPath, dto.sourcePath, backupPath, 'backup-and-replace')
    discoveredCache.delete(discoveredId)
    return {
      ok: true,
      message: `Replaced duplicate "${dto.assetId}" in ${harness.name} with a link to central (backup saved).`,
      backupPath
    }
  }

  if (dto.kind === 'instruction') {
    const raw = await fs.readFile(dto.sourcePath, 'utf8')
    const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomUUID().slice(0, 8)
    const folder = harness.id.replace(/[^a-zA-Z0-9_-]/g, '_')
    const backupPath = path.join(settings.centralRoot, '.backups', stamp, folder, path.basename(dto.sourcePath))
    await fs.mkdir(path.dirname(backupPath), { recursive: true })
    await fs.writeFile(backupPath, raw, 'utf8')

    const managedMatch = raw.match(
      /<!--\s*BEGIN:\s*harness-config-adapter managed instructions\s*-->[\s\S]*?<!--\s*END:\s*harness-config-adapter managed instructions\s*-->/i
    )
    if (managedMatch) {
      // Keep only the managed block so the harness still loads all centralized instructions without duplication
      const eol = raw.includes('\r\n') ? '\r\n' : '\n'
      await fs.writeFile(dto.sourcePath, managedMatch[0] + eol, 'utf8')
    } else {
      await fs.rm(dto.sourcePath, { force: true })
    }

    discoveredCache.delete(discoveredId)
    return {
      ok: true,
      message: `Safely removed duplicate instruction text from ${harness.name} (backup saved).`,
      backupPath
    }
  }

  if (dto.kind === 'agent') {
    const centralAgentPath = path.join(settings.centralRoot, 'agents', dto.assetId)
    const harnesses = await detectHarnesses(settings)
    const currentHarness = harnesses.find(h => h.id === harness.id)
    const isUnshared = deletionPaths({ centralRoot: settings.centralRoot, harnesses })
    if (!currentHarness || !(await isSafeHarnessAssetPath(currentHarness, 'agent', dto.sourcePath, isUnshared)) ||
        !(await fs.lstat(dto.sourcePath)).isFile()) {
      throw new Error('The local agent changed or can no longer be replaced safely. Rescan and try again.')
    }
    const expected = await fingerprint(dto.sourcePath)
    if (!expected.startsWith('file:')) throw new Error('The local agent changed. Rescan and try again.')
    if (!(await fs.lstat(centralAgentPath).catch(() => undefined))?.isFile()) {
      throw new Error(`Central agent "${dto.assetId}" is no longer active. Rescan and try again.`)
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomUUID().slice(0, 8)
    const folder = harness.id.replace(/[^a-zA-Z0-9_-]/g, '_')
    const backupPath = path.join(settings.centralRoot, '.backups', stamp, folder, dto.assetId)
    await resolveSkill(centralAgentPath, dto.sourcePath, backupPath, 'backup-and-replace', false, expected)
    discoveredCache.delete(discoveredId)
    return {
      ok: true,
      message: `Replaced duplicate agent "${dto.assetId}" in ${harness.name} with a link to central (backup saved).`,
      backupPath
    }
  }

  throw new Error('Replacing this duplicate requires running Sync first to register the conflict.')
}

export async function importDiscoveredAsset(
  centralRoot: string,
  discoveredId: string,
  mode: TransferMode = 'move-and-link'
): Promise<{ ok: boolean; message: string }> {
  const item = discoveredCache.get(discoveredId)
  if (!item) {
    throw new Error('Discovered item not found. Please re-scan first.')
  }

  const { dto, harness, rawMcpValue } = item

  if (dto.kind === 'skill') {
    if (!dto.canImport) {
      throw new Error(
        dto.alreadyInCentral
          ? `"${dto.assetId}" already exists in your central skills folder. Resolve it in Preview & Sync instead.`
          : 'Cannot automatically import a symlinked skill.'
      )
    }

    const centralSkillPath = path.join(centralRoot, 'skills', dto.assetId)
    const centralExists = await fs
      .lstat(centralSkillPath)
      .then(() => true)
      .catch(() => false)
    if (centralExists) {
      throw new Error(`"${dto.assetId}" already exists in ${centralSkillPath}.`)
    }

    const srcStat = await fs.lstat(dto.sourcePath)
    if (srcStat.isSymbolicLink()) {
      throw new Error('Refusing to import a symlinked skill.')
    }

    await fs.mkdir(path.dirname(centralSkillPath), { recursive: true })

    if (mode === 'copy-keep-original') {
      await fs.cp(dto.sourcePath, centralSkillPath, { recursive: true })
      discoveredCache.delete(discoveredId)
      return {
        ok: true,
        message: `Copied "${dto.assetId}" to central skills and kept original in ${harness.name}.`
      }
    }

    const topLevelTarget = path.join(harness.skillsPath, dto.assetId)
    const isNested = !isSamePath(dto.sourcePath, topLevelTarget)
    if (isNested) {
      const targetExists = await fs.lstat(topLevelTarget).then(() => true, () => false)
      if (targetExists) {
        throw new Error(
          `Cannot link "${dto.assetId}" at ${topLevelTarget} because an entry already exists there.`
        )
      }
    }

    // Default (Recommended): move into central and replace original with a symlink/junction
    let movedAtomically = false
    try {
      await fs.rename(dto.sourcePath, centralSkillPath)
      movedAtomically = true
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code !== 'EXDEV') throw err
      await fs.cp(dto.sourcePath, centralSkillPath, { recursive: true })
      await fs.rm(dto.sourcePath, { recursive: true, force: true })
    }

    const linkTarget = isNested ? topLevelTarget : dto.sourcePath
    try {
      await linkSkill(centralSkillPath, linkTarget)
    } catch {
      // Restore original if linking failed so user data is never lost
      if (movedAtomically) {
        await fs.rename(centralSkillPath, dto.sourcePath).catch(async () => {
          await fs.cp(centralSkillPath, dto.sourcePath, { recursive: true })
        })
      } else {
        await fs.cp(centralSkillPath, dto.sourcePath, { recursive: true })
      }
      throw new Error(`Could not link "${dto.assetId}" back to ${harness.name}; original restored.`)
    }

    discoveredCache.delete(discoveredId)
    return {
      ok: true,
      message: `Transferred "${dto.assetId}" from ${harness.name} to central skills and replaced original with a link.`
    }
  }

  if (dto.kind === 'mcp') {
    if (!dto.canImport || !harness.mcpConfigPath) {
      throw new Error(`MCP server "${dto.assetId}" cannot be imported automatically.`)
    }
    // Recheck both central registry and harness config at commit time
    const existingCentral = await readCanonicalMcps(centralRoot)
    if (existingCentral.some((m) => m.id === dto.assetId)) {
      throw new Error(`MCP server "${dto.assetId}" already exists in central mcps.json.`)
    }
    const rawText = await fs.readFile(harness.mcpConfigPath, 'utf8')
    const liveServers = readServers(harness.mcpFormat, rawText)
    if (!Object.hasOwn(liveServers, dto.assetId)) {
      throw new Error(`MCP server "${dto.assetId}" is no longer present in ${harness.name}.`)
    }
    const canonical = fromNative(harness.mcpFormat, dto.assetId, liveServers[dto.assetId])
    await saveCanonicalMcp(centralRoot, canonical)
    discoveredCache.delete(discoveredId)
    return {
      ok: true,
      message: `Imported MCP server "${dto.assetId}" from ${harness.name} into central mcps.json.`
    }
  }

  if (dto.kind === 'instruction') {
    if (!dto.canImport) {
      throw new Error(`Instruction file "${dto.assetId}" already exists in central instructions/.`)
    }
    const centralDir = path.join(centralRoot, 'instructions')
    await fs.mkdir(centralDir, { recursive: true })
    const destPath = path.join(centralDir, dto.assetId)
    const existsDest = await fs.lstat(destPath).then(() => true, () => false)
    if (existsDest) {
      throw new Error(`Instruction file "${dto.assetId}" already exists in central instructions/.`)
    }

    const content = await fs.readFile(dto.sourcePath, 'utf8')
    const cleanedContent = content
      .replace(
        /\r?\n?<!--\s*BEGIN:\s*harness-config-adapter managed instructions\s*-->[\s\S]*?<!--\s*END:\s*harness-config-adapter managed instructions\s*-->\r?\n?/gi,
        '\n'
      )
      .trim()
    if (!cleanedContent) {
      throw new Error(
        `No personal instruction content remained in "${dto.assetId}" after removing managed blocks.`
      )
    }
    await fs.writeFile(destPath, cleanedContent + '\n', 'utf8')

    if (mode === 'move-and-link') {
      // Save a backup before removing the original modular file (only remove if inside instructions/, never delete a harness's root AGENTS.md/CLAUDE.md directly if it holds managed blocks)
      const isModularDirFile =
        path.basename(path.dirname(dto.sourcePath)).toLowerCase() === 'instructions'
      if (isModularDirFile) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomUUID().slice(0, 8)
        const folder = harness.id.replace(/[^a-zA-Z0-9_-]/g, '_')
        const backupPath = path.join(centralRoot, '.backups', stamp, folder, dto.assetId)
        await fs.mkdir(path.dirname(backupPath), { recursive: true })
        await fs.writeFile(backupPath, content, 'utf8')
        await fs.rm(dto.sourcePath, { force: true })
        discoveredCache.delete(discoveredId)
        return {
          ok: true,
          message: `Transferred "${dto.assetId}" from ${harness.name} to central instructions (backup saved).`
        }
      }
    }

    discoveredCache.delete(discoveredId)
    return {
      ok: true,
      message: `Copied "${dto.assetId}" from ${harness.name} into central instructions.`
    }
  }

  if (dto.kind === 'agent') {
    if (!dto.canImport) {
      throw new Error(`Agent "${dto.assetId}" already exists in central agents/.`)
    }
    const centralDir = path.join(centralRoot, 'agents')
    await fs.mkdir(centralDir, { recursive: true })
    const destPath = path.join(centralDir, dto.assetId)
    const existsDest = await fs.lstat(destPath).then(() => true, () => false)
    if (existsDest) {
      throw new Error(`Agent "${dto.assetId}" already exists in central agents/.`)
    }

    if (mode === 'copy-keep-original') {
      await fs.copyFile(dto.sourcePath, destPath)
      discoveredCache.delete(discoveredId)
      return {
        ok: true,
        message: `Copied agent "${dto.assetId}" to central agents and kept original in ${harness.name}.`
      }
    }

    await fs.copyFile(dto.sourcePath, destPath)
    try {
      await fs.rm(dto.sourcePath, { force: true })
      // Try true OS file symlink first; if Windows blocks file symlinks (EPERM), leave target absent
      // so the serialized core sync engine creates the managed synced copy and updates .adapter-state.json safely.
      await fs.symlink(path.resolve(destPath), dto.sourcePath, 'file')
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (process.platform === 'win32' && (code === 'EPERM' || code === 'EACCES')) {
        discoveredCache.delete(discoveredId)
        return {
          ok: true,
          message: `Transferred agent "${dto.assetId}" from ${harness.name} to central agents; syncing to harnesses...`
        }
      }
      await fs.copyFile(destPath, dto.sourcePath)
      discoveredCache.delete(discoveredId)
      return {
        ok: true,
        message: `Copied agent "${dto.assetId}" to central agents (kept original in ${harness.name}).`
      }
    }

    discoveredCache.delete(discoveredId)
    return {
      ok: true,
      message: `Transferred agent "${dto.assetId}" from ${harness.name} to central agents and linked it back.`
    }
  }

  throw new Error('This resource type is currently shown for visibility only.')
}
