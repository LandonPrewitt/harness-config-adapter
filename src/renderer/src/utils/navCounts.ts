import type { ScanResult } from '@shared/ipc'

export interface NavFractionCount {
  enabled: number
  total: number
}

export interface SidebarNavCounts {
  harnesses: NavFractionCount
  skills: NavFractionCount
  instructions: NavFractionCount
  agents: NavFractionCount
  mcps: NavFractionCount
  plugins: NavFractionCount
}

export type SidebarNavCountSource = Pick<
  ScanResult,
  | 'harnesses'
  | 'skills'
  | 'disabledSkills'
  | 'instructions'
  | 'agents'
  | 'mcps'
  | 'plugins'
  | 'disabledPlugins'
>

export function computeSidebarNavCounts(scan: SidebarNavCountSource): SidebarNavCounts {
  const disabledSkills = scan.disabledSkills ?? []
  const instructions = scan.instructions ?? []
  const agents = scan.agents ?? []
  const plugins = scan.plugins ?? []
  const disabledPlugins = scan.disabledPlugins ?? []

  return {
    harnesses: {
      enabled: scan.harnesses.filter((h) => h.enabled).length,
      total: scan.harnesses.length
    },
    skills: {
      enabled: scan.skills.length,
      total: scan.skills.length + disabledSkills.length
    },
    instructions: {
      enabled: instructions.filter((i) => i.enabled).length,
      total: instructions.length
    },
    agents: {
      enabled: agents.filter((a) => a.enabled).length,
      total: agents.length
    },
    mcps: {
      enabled: scan.mcps.filter((m) => m.enabled).length,
      total: scan.mcps.length
    },
    plugins: {
      enabled: plugins.length,
      total: plugins.length + disabledPlugins.length
    }
  }
}

export function formatNavFraction(count: NavFractionCount): string {
  return `${count.enabled}/${count.total}`
}
