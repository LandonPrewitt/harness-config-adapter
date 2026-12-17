import type { ScanResult } from '@shared/ipc'

export type ToggleSection = 'skill' | 'plugin' | 'instruction' | 'agent' | 'mcp'

export interface OptimisticToggleOp {
  section: ToggleSection
  id: string
  enabled: boolean
}

export function makeToggleSyncKey(section: ToggleSection, id: string): string {
  return `${section}:${id}`
}

export function getSectionSyncingIds(
  syncingKeys: ReadonlySet<string>,
  section: ToggleSection
): Set<string> {
  const prefix = `${section}:`
  const ids = new Set<string>()
  for (const key of syncingKeys) {
    if (key.startsWith(prefix)) {
      ids.add(key.slice(prefix.length))
    }
  }
  return ids
}

export function applyOptimisticSkillToggle(
  scan: ScanResult,
  skillId: string,
  enabled: boolean
): ScanResult {
  const disabledSkills = scan.disabledSkills ?? []
  if (enabled) {
    if (scan.skills.some((s) => s.id === skillId)) return scan
    const target = disabledSkills.find((s) => s.id === skillId)
    if (!target) return scan
    return {
      ...scan,
      skills: [...scan.skills, target],
      disabledSkills: disabledSkills.filter((s) => s.id !== skillId)
    }
  }

  if (disabledSkills.some((s) => s.id === skillId)) return scan
  const target = scan.skills.find((s) => s.id === skillId)
  if (!target) return scan
  return {
    ...scan,
    skills: scan.skills.filter((s) => s.id !== skillId),
    disabledSkills: [...disabledSkills, target]
  }
}

export function applyOptimisticPluginToggle(
  scan: ScanResult,
  pluginId: string,
  enabled: boolean
): ScanResult {
  const plugins = scan.plugins ?? []
  const disabledPlugins = scan.disabledPlugins ?? []
  if (enabled) {
    if (plugins.some((p) => p.id === pluginId)) return scan
    const target = disabledPlugins.find((p) => p.id === pluginId)
    if (!target) return scan
    return {
      ...scan,
      plugins: [...plugins, target],
      disabledPlugins: disabledPlugins.filter((p) => p.id !== pluginId)
    }
  }

  if (disabledPlugins.some((p) => p.id === pluginId)) return scan
  const target = plugins.find((p) => p.id === pluginId)
  if (!target) return scan
  return {
    ...scan,
    plugins: plugins.filter((p) => p.id !== pluginId),
    disabledPlugins: [...disabledPlugins, target]
  }
}

export function applyOptimisticInstructionToggle(
  scan: ScanResult,
  instructionId: string,
  enabled: boolean
): ScanResult {
  const instructions = scan.instructions
  if (!instructions) return scan
  let changed = false
  const next = instructions.map((item) => {
    if (item.id !== instructionId || item.enabled === enabled) return item
    changed = true
    return { ...item, enabled }
  })
  return changed ? { ...scan, instructions: next } : scan
}

export function applyOptimisticAgentToggle(
  scan: ScanResult,
  agentId: string,
  enabled: boolean
): ScanResult {
  const agents = scan.agents
  if (!agents) return scan
  let changed = false
  const next = agents.map((item) => {
    if (item.id !== agentId || item.enabled === enabled) return item
    changed = true
    return { ...item, enabled }
  })
  return changed ? { ...scan, agents: next } : scan
}

export function applyOptimisticMcpToggle(
  scan: ScanResult,
  serverId: string,
  enabled: boolean
): ScanResult {
  let changed = false
  const next = scan.mcps.map((entry) => {
    if (entry.id !== serverId || entry.enabled === enabled) return entry
    changed = true
    return { ...entry, enabled }
  })
  return changed ? { ...scan, mcps: next } : scan
}

export function applyOptimisticToggle(scan: ScanResult, op: OptimisticToggleOp): ScanResult {
  switch (op.section) {
    case 'skill':
      return applyOptimisticSkillToggle(scan, op.id, op.enabled)
    case 'plugin':
      return applyOptimisticPluginToggle(scan, op.id, op.enabled)
    case 'instruction':
      return applyOptimisticInstructionToggle(scan, op.id, op.enabled)
    case 'agent':
      return applyOptimisticAgentToggle(scan, op.id, op.enabled)
    case 'mcp':
      return applyOptimisticMcpToggle(scan, op.id, op.enabled)
  }
}

export function applyPendingOptimisticToggles(
  scan: ScanResult,
  pending: Iterable<OptimisticToggleOp>
): ScanResult {
  let current = scan
  for (const op of pending) {
    current = applyOptimisticToggle(current, op)
  }
  return current
}
