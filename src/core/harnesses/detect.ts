import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { AppSettings, HarnessStatus } from '../../shared/ipc'
import { BUILT_IN_HARNESSES } from './registry'
import { detectHarnessVersion, evaluateHarnessVersion } from './versions'

const SKIP_SKILL_DIRS = new Set(['node_modules', '__pycache__'])

async function countSkills(dirPath: string, depth = 0, visited = new Set<string>()): Promise<number> {
  const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => [])
  let count = 0
  for (const entry of entries) {
    if (entry.name.startsWith('.') || SKIP_SKILL_DIRS.has(entry.name)) continue
    const fullPath = path.join(dirPath, entry.name)
    const isLink = entry.isSymbolicLink()
    if (!entry.isDirectory() && !isLink) {
      if (depth === 0 && entry.name.toLowerCase().endsWith('.md')) count += 1
      continue
    }
    if (isLink) {
      const st = await fs.stat(fullPath).catch(() => null)
      if (!st?.isDirectory()) {
        if (depth === 0 && entry.name.toLowerCase().endsWith('.md')) count += 1
        continue
      }
    }
    if (await fs.access(path.join(fullPath, 'SKILL.md')).then(() => true, () => false)) {
      count += 1
    } else if (!isLink && depth < 5 &&
        !await fs.access(path.join(fullPath, '.claude-plugin', 'plugin.json')).then(() => true, () => false)) {
      const real = await fs.realpath(fullPath).catch(() => path.resolve(fullPath))
      const key = process.platform === 'win32' ? real.toLowerCase() : real
      if (!visited.has(key)) {
        visited.add(key)
        count += await countSkills(fullPath, depth + 1, visited)
      }
    }
  }
  return count
}

export interface DetectHarnessesOptions {
  countExistingSkills?: boolean
  refreshVersions?: boolean
}

export function detectHarnesses(
  settings: AppSettings,
  options?: DetectHarnessesOptions
): Promise<HarnessStatus[]> {
  // Several harnesses can share a skills folder. Only reuse counts within this scan.
  const counts = new Map<string, Promise<number>>()
  const existingSkills = (dir: string): Promise<number> => {
    const pending = counts.get(dir) ?? countSkills(dir)
    counts.set(dir, pending)
    return pending
  }
  const builtIns = BUILT_IN_HARNESSES.map(({ resolvePaths, ...spec }) => {
    const resolved = resolvePaths(os.homedir(), process.platform)
    return {
      ...spec,
      ...resolved,
      pluginFormat: spec.pluginFormat ?? (resolved.pluginsPath ? ('generic' as const) : ('none' as const)),
      isCustom: false
    }
  })
  const customs = settings.customHarnesses.map(def => ({
    ...def, category: 'custom' as const, isCustom: true, usesNativeAgentsDir: false,
    mcpFormat: def.mcpFormat ?? (def.mcpConfigPath ? 'mcpServers-json' : 'none'),
    pluginFormat: def.pluginFormat ?? (def.pluginsPath ? ('generic' as const) : ('none' as const)),
    detectDirs: [] as string[],
    mcpConfigCandidates: undefined as string[] | undefined
  }))
  return Promise.all([...builtIns, ...customs].map(async ({ detectDirs, mcpConfigCandidates, ...spec }) => {
    const detected = spec.isCustom || (await Promise.all(detectDirs.map(dir =>
      fs.access(dir).then(() => true, () => false)
    ))).some(Boolean)
    let resolvedMcpConfigPath = spec.mcpConfigPath
    if (mcpConfigCandidates?.length) {
      for (const candidate of mcpConfigCandidates) {
        const exists = await fs.access(candidate).then(() => true, () => false)
        if (exists) {
          resolvedMcpConfigPath = candidate
          break
        }
      }
    }
    const enabled = settings.enabledHarnesses[spec.id] ?? detected
    if (enabled && (!path.isAbsolute(spec.skillsPath) ||
        (spec.instructionsPath && !path.isAbsolute(spec.instructionsPath)) ||
        (spec.agentsPath && !path.isAbsolute(spec.agentsPath)) ||
        (spec.pluginsPath && !path.isAbsolute(spec.pluginsPath)) ||
        (resolvedMcpConfigPath && !path.isAbsolute(resolvedMcpConfigPath)))) {
      throw new Error('Harness paths must be absolute')
    }
    const configRootPath = detectDirs[0] ?? path.dirname(spec.skillsPath)
    const [existingSkillCount, versionInfo] = await Promise.all([
      options?.countExistingSkills === false ? 0 : existingSkills(spec.skillsPath),
      !spec.isCustom && (enabled || detected)
        ? detectHarnessVersion(spec.id, { forceRefresh: options?.refreshVersions })
        : spec.isCustom ? undefined : evaluateHarnessVersion(spec.id)
    ])
    return {
      ...spec, configRootPath, mcpConfigPath: resolvedMcpConfigPath, detected, enabled,
      existingSkillCount,
      existingMcpCount: 0, syncedSkillCount: 0, conflictCount: 0,
      ...(versionInfo ? { versionInfo } : {})
    }
  }))
}
