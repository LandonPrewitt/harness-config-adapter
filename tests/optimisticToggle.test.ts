import { describe, expect, it } from 'vitest'
import type { ScanResult } from '../src/shared/ipc'
import {
  applyOptimisticToggle,
  applyPendingOptimisticToggles,
  getSectionSyncingIds,
  makeToggleSyncKey
} from '../src/renderer/src/utils/optimisticToggle'

function createBaseScan(): ScanResult {
  return {
    centralRoot: '/tmp/central',
    platform: 'linux',
    harnesses: [],
    skills: [
      {
        id: 'skill-a',
        displayName: 'Skill A',
        description: 'Enabled skill',
        skillPath: '/tmp/central/skills/skill-a',
        origin: 'local'
      }
    ],
    disabledSkills: [
      {
        id: 'skill-b',
        displayName: 'Skill B',
        description: 'Disabled skill',
        skillPath: '/tmp/central/.disabled/skills/skill-b',
        origin: 'repo',
        repoSlug: 'my-repo'
      }
    ],
    plugins: [
      {
        id: 'plugin-a',
        displayName: 'Plugin A',
        description: 'Enabled plugin',
        format: 'claude-code',
        pluginPath: '/tmp/central/plugins/plugin-a',
        origin: 'repo',
        repoSlug: 'plugins-repo',
        hasSkills: false,
        skillCount: 0,
        hasAgents: false,
        agentCount: 0,
        hasRules: false,
        hasHooks: false,
        hasMcp: false,
        hasCodePlugin: false
      }
    ],
    disabledPlugins: [
      {
        id: 'plugin-b',
        displayName: 'Plugin B',
        description: 'Disabled plugin',
        format: 'opencode',
        pluginPath: '/tmp/central/.disabled/plugins/plugin-b',
        origin: 'local',
        hasSkills: false,
        skillCount: 0,
        hasAgents: false,
        agentCount: 0,
        hasRules: false,
        hasHooks: false,
        hasMcp: false,
        hasCodePlugin: false
      }
    ],
    instructions: [
      {
        id: 'inst-a.md',
        filename: 'inst-a.md',
        title: 'Instruction A',
        enabled: true,
        filePath: '/tmp/central/instructions/inst-a.md'
      }
    ],
    agents: [
      {
        id: 'agent-a.md',
        filename: 'agent-a.md',
        name: 'Agent A',
        description: 'Reviewer',
        enabled: false,
        filePath: '/tmp/central/.disabled/agents/agent-a.md'
      }
    ],
    mcps: [
      {
        id: 'github',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        enabled: true
      }
    ],
    repos: [],
    conflicts: [],
    scannedAt: '2026-01-01T00:00:00.000Z'
  }
}

describe('optimisticToggle helpers', () => {
  it('moves skills between skills and disabledSkills without mutating the original scan', () => {
    const base = createBaseScan()
    const disabled = applyOptimisticToggle(base, {
      section: 'skill',
      id: 'skill-a',
      enabled: false
    })
    expect(disabled.skills.map((s) => s.id)).toEqual([])
    expect(disabled.disabledSkills?.map((s) => s.id)).toEqual(['skill-b', 'skill-a'])
    expect(base.skills.map((s) => s.id)).toEqual(['skill-a'])

    const reEnabled = applyOptimisticToggle(disabled, {
      section: 'skill',
      id: 'skill-a',
      enabled: true
    })
    expect(reEnabled.skills.map((s) => s.id)).toEqual(['skill-a'])
    expect(reEnabled.disabledSkills?.map((s) => s.id)).toEqual(['skill-b'])

    // Idempotent when already in desired state or unknown id
    expect(applyOptimisticToggle(base, { section: 'skill', id: 'skill-a', enabled: true })).toBe(
      base
    )
    expect(applyOptimisticToggle(base, { section: 'skill', id: 'missing', enabled: false })).toBe(
      base
    )
  })

  it('moves plugins between plugins and disabledPlugins', () => {
    const base = createBaseScan()
    const enabledB = applyOptimisticToggle(base, {
      section: 'plugin',
      id: 'plugin-b',
      enabled: true
    })
    expect(enabledB.plugins?.map((p) => p.id)).toEqual(['plugin-a', 'plugin-b'])
    expect(enabledB.disabledPlugins?.map((p) => p.id)).toEqual([])

    const disabledA = applyOptimisticToggle(enabledB, {
      section: 'plugin',
      id: 'plugin-a',
      enabled: false
    })
    expect(disabledA.plugins?.map((p) => p.id)).toEqual(['plugin-b'])
    expect(disabledA.disabledPlugins?.map((p) => p.id)).toEqual(['plugin-a'])
  })

  it('flips enabled flags for instructions, agents, and MCP servers', () => {
    const base = createBaseScan()
    const nextInst = applyOptimisticToggle(base, {
      section: 'instruction',
      id: 'inst-a.md',
      enabled: false
    })
    expect(nextInst.instructions?.[0].enabled).toBe(false)

    const nextAgent = applyOptimisticToggle(base, {
      section: 'agent',
      id: 'agent-a.md',
      enabled: true
    })
    expect(nextAgent.agents?.[0].enabled).toBe(true)

    const nextMcp = applyOptimisticToggle(base, {
      section: 'mcp',
      id: 'github',
      enabled: false
    })
    expect(nextMcp.mcps[0].enabled).toBe(false)
  })

  it('replays multiple concurrent pending toggles onto a fresh scan result', () => {
    const base = createBaseScan()
    const overlaid = applyPendingOptimisticToggles(base, [
      { section: 'skill', id: 'skill-a', enabled: false },
      { section: 'plugin', id: 'plugin-b', enabled: true },
      { section: 'instruction', id: 'inst-a.md', enabled: false },
      { section: 'agent', id: 'agent-a.md', enabled: true },
      { section: 'mcp', id: 'github', enabled: false }
    ])
    expect(overlaid.skills).toHaveLength(0)
    expect(overlaid.disabledSkills?.map((s) => s.id)).toEqual(['skill-b', 'skill-a'])
    expect(overlaid.plugins?.map((p) => p.id)).toEqual(['plugin-a', 'plugin-b'])
    expect(overlaid.instructions?.[0].enabled).toBe(false)
    expect(overlaid.agents?.[0].enabled).toBe(true)
    expect(overlaid.mcps[0].enabled).toBe(false)
  })

  it('extracts per-section syncing IDs from prefixed toggle sync keys', () => {
    const keys = new Set<string>([
      makeToggleSyncKey('skill', 'skill-a'),
      makeToggleSyncKey('skill', 'skill:with:colon'),
      makeToggleSyncKey('plugin', 'plugin-a'),
      makeToggleSyncKey('mcp', 'github')
    ])
    expect(Array.from(getSectionSyncingIds(keys, 'skill'))).toEqual([
      'skill-a',
      'skill:with:colon'
    ])
    expect(Array.from(getSectionSyncingIds(keys, 'plugin'))).toEqual(['plugin-a'])
    expect(Array.from(getSectionSyncingIds(keys, 'mcp'))).toEqual(['github'])
    expect(Array.from(getSectionSyncingIds(keys, 'agent'))).toEqual([])
  })
})
