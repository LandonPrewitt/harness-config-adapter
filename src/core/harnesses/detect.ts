import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { AppSettings, HarnessStatus } from '../../shared/ipc'
import { BUILT_IN_HARNESSES } from './registry'

export function detectHarnesses(settings: AppSettings): Promise<HarnessStatus[]> {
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
    const names = await fs.readdir(spec.skillsPath).catch(() => [] as string[])
    const configRootPath = detectDirs[0] ?? path.dirname(spec.skillsPath)
    return {
      ...spec, configRootPath, mcpConfigPath: resolvedMcpConfigPath, detected, enabled,
      existingSkillCount: names.filter(name => !name.startsWith('.')).length,
      existingMcpCount: 0, syncedSkillCount: 0, conflictCount: 0
    }
  }))
}
