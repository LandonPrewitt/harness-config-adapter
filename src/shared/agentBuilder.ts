import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import type { CanonicalMcpEntry } from '../main/sources/localAssets'

export type AgentRole = 'subagent' | 'primary' | 'all'
export type AgentPermissionPreset = 'read-only' | 'edits-only' | 'full' | 'custom'
export type AgentToolCapability = 'read' | 'edit' | 'bash' | 'web' | 'subagents'

export interface AgentBuilderConfig {
  role: AgentRole
  model?: string
  permissionPreset: AgentPermissionPreset
  customTools?: AgentToolCapability[]
  scopeToAssigned: boolean
  mcps: string[]
  skills: string[]
  plugins: string[]
  instructions: string[]
}

export interface AgentDefinition {
  name: string
  description: string
  body: string
  builder?: AgentBuilderConfig
  extraFrontmatter?: Record<string, unknown>
}

export interface CompiledAgentNote {
  level: 'info' | 'warning'
  kind: 'mcp' | 'skill' | 'plugin' | 'instruction' | 'general'
  assetId?: string
  message: string
}

export interface CompiledAgentResult {
  content: string
  notes: CompiledAgentNote[]
}

export interface AgentCompileContext {
  mcps: CanonicalMcpEntry[]
  enabledSkillIds: ReadonlySet<string>
  disabledSkillIds: ReadonlySet<string>
  enabledPluginIds: ReadonlySet<string>
  disabledPluginIds: ReadonlySet<string>
  /** Map from instruction filename (e.g. "rules.md") to its live content and global enabled state. */
  instructions: ReadonlyMap<string, { content: string; enabled: boolean }>
}

export const ALL_TOOL_CAPABILITIES: AgentToolCapability[] = [
  'read',
  'edit',
  'bash',
  'web',
  'subagents'
]

export const DEFAULT_AGENT_BUILDER_CONFIG: AgentBuilderConfig = {
  role: 'subagent',
  permissionPreset: 'full',
  scopeToAssigned: true,
  mcps: [],
  skills: [],
  plugins: [],
  instructions: []
}

const VALID_ROLES = new Set<AgentRole>(['subagent', 'primary', 'all'])
const VALID_PRESETS = new Set<AgentPermissionPreset>(['read-only', 'edits-only', 'full', 'custom'])
const VALID_TOOLS = new Set<AgentToolCapability>(ALL_TOOL_CAPABILITIES)

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

export function normalizeBuilderConfig(raw: Partial<AgentBuilderConfig> | undefined): AgentBuilderConfig {
  const role = raw?.role && VALID_ROLES.has(raw.role) ? raw.role : DEFAULT_AGENT_BUILDER_CONFIG.role
  const permissionPreset =
    raw?.permissionPreset && VALID_PRESETS.has(raw.permissionPreset)
      ? raw.permissionPreset
      : DEFAULT_AGENT_BUILDER_CONFIG.permissionPreset
  const customTools =
    permissionPreset === 'custom'
      ? uniqueStrings(raw?.customTools).filter((t): t is AgentToolCapability =>
          VALID_TOOLS.has(t as AgentToolCapability)
        )
      : undefined
  const model = typeof raw?.model === 'string' && raw.model.trim() ? raw.model.trim() : undefined
  return {
    role,
    ...(model ? { model } : {}),
    permissionPreset,
    ...(customTools ? { customTools } : {}),
    scopeToAssigned: typeof raw?.scopeToAssigned === 'boolean' ? raw.scopeToAssigned : true,
    mcps: uniqueStrings(raw?.mcps),
    skills: uniqueStrings(raw?.skills),
    plugins: uniqueStrings(raw?.plugins),
    instructions: uniqueStrings(raw?.instructions)
  }
}

export function splitFrontmatter(raw: string): {
  data: Record<string, unknown> | null
  body: string
} {
  const normalized = raw.replace(/\r\n/g, '\n')
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/)
  if (!match) return { data: null, body: normalized }
  try {
    const parsed = parseYaml(match[1])
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return {
        data: parsed as Record<string, unknown>,
        body: normalized.slice(match[0].length).replace(/^\n+/, '')
      }
    }
  } catch {
    // Fall back to treating malformed frontmatter as raw body
  }
  return { data: null, body: normalized }
}

function inferBuilderFromForeignFrontmatter(data: Record<string, unknown>): AgentBuilderConfig {
  const role: AgentRole =
    data.mode === 'primary' || data.mode === 'all' || data.mode === 'subagent'
      ? data.mode
      : 'subagent'
  const model = typeof data.model === 'string' && data.model.trim() ? data.model.trim() : undefined

  let permissionPreset: AgentPermissionPreset = 'full'
  if (data.readonly === true || data.permissionMode === 'plan') {
    permissionPreset = 'read-only'
  } else if (data.permissionMode === 'acceptEdits') {
    permissionPreset = 'edits-only'
  }

  const skills = uniqueStrings(data.skills)
  const mcps: string[] = []
  if (Array.isArray(data.mcpServers)) {
    for (const item of data.mcpServers) {
      if (typeof item === 'string' && item.trim()) mcps.push(item.trim())
      else if (item && typeof item === 'object' && !Array.isArray(item)) {
        for (const key of Object.keys(item)) {
          if (key.trim()) mcps.push(key.trim())
        }
      }
    }
  }

  return normalizeBuilderConfig({
    role,
    model,
    permissionPreset,
    scopeToAssigned: true,
    mcps,
    skills,
    plugins: [],
    instructions: []
  })
}

export function parseAgentDocument(raw: string, fallbackName = 'agent'): AgentDefinition {
  const { data, body } = splitFrontmatter(raw)
  const slugFallback = fallbackName.replace(/\.md$/i, '')

  if (!data) {
    return {
      name: slugFallback,
      description: '',
      body
    }
  }

  const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : slugFallback
  const description = typeof data.description === 'string' ? data.description.trim() : ''

  const rawBuilder = data['hca-builder']
  const builder =
    rawBuilder && typeof rawBuilder === 'object' && !Array.isArray(rawBuilder)
      ? normalizeBuilderConfig(rawBuilder as Partial<AgentBuilderConfig>)
      : undefined

  const extraFrontmatter: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data)) {
    if (key === 'name' || key === 'description' || key === 'hca-builder') continue
    extraFrontmatter[key] = value
  }

  return {
    name,
    description,
    body,
    ...(builder ? { builder } : {}),
    ...(Object.keys(extraFrontmatter).length > 0 ? { extraFrontmatter } : {})
  }
}

/**
 * Loads any agent markdown file into an editable AgentBuilder state (preserving existing
 * hca-builder config, or inferring sensible defaults from plain hand-written frontmatter).
 */
export function toEditableAgentDefinition(raw: string, fallbackName = 'agent'): AgentDefinition & {
  builder: AgentBuilderConfig
  hadBuilderConfig: boolean
} {
  const parsed = parseAgentDocument(raw, fallbackName)
  if (parsed.builder) {
    return { ...parsed, builder: parsed.builder, hadBuilderConfig: true }
  }
  const { data } = splitFrontmatter(raw)
  const inferred = data ? inferBuilderFromForeignFrontmatter(data) : { ...DEFAULT_AGENT_BUILDER_CONFIG }
  return {
    ...parsed,
    builder: inferred,
    hadBuilderConfig: false
  }
}

export function serializeAgentDocument(def: AgentDefinition): string {
  const frontmatter: Record<string, unknown> = {
    name: def.name.trim(),
    description: def.description.trim() || 'Custom agent configuration'
  }

  if (def.builder) {
    const clean = normalizeBuilderConfig(def.builder)
    const block: Record<string, unknown> = {
      role: clean.role,
      ...(clean.model ? { model: clean.model } : {}),
      permissionPreset: clean.permissionPreset,
      ...(clean.permissionPreset === 'custom' && clean.customTools
        ? { customTools: clean.customTools }
        : {}),
      scopeToAssigned: clean.scopeToAssigned
    }
    if (clean.mcps.length > 0) block.mcps = clean.mcps
    if (clean.skills.length > 0) block.skills = clean.skills
    if (clean.plugins.length > 0) block.plugins = clean.plugins
    if (clean.instructions.length > 0) block.instructions = clean.instructions
    frontmatter['hca-builder'] = block
  }

  if (def.extraFrontmatter) {
    for (const [key, value] of Object.entries(def.extraFrontmatter)) {
      if (key === 'name' || key === 'description' || key === 'hca-builder') continue
      frontmatter[key] = value
    }
  }

  const yamlText = stringifyYaml(frontmatter, { lineWidth: 0 }).trimEnd()
  const body = def.body.trim()
  return `---\n${yamlText}\n---\n\n${body ? body + '\n' : ''}`
}

function effectiveCapabilities(cfg: AgentBuilderConfig): Set<AgentToolCapability> {
  if (cfg.permissionPreset === 'read-only') return new Set(['read', 'web'])
  if (cfg.permissionPreset === 'edits-only') return new Set(['read', 'edit', 'web', 'subagents'])
  if (cfg.permissionPreset === 'custom') return new Set(cfg.customTools ?? ['read'])
  return new Set(ALL_TOOL_CAPABILITIES)
}

function toClaudeInlineMcp(entry: CanonicalMcpEntry): Record<string, unknown> {
  if (entry.transport === 'stdio') {
    return {
      command: entry.command ?? '',
      ...(entry.args && entry.args.length > 0 ? { args: entry.args } : {}),
      ...(entry.env && Object.keys(entry.env).length > 0 ? { env: entry.env } : {})
    }
  }
  return {
    type: entry.transport,
    url: entry.url ?? '',
    ...(entry.headers && Object.keys(entry.headers).length > 0 ? { headers: entry.headers } : {})
  }
}

function buildLinkedInstructionSections(
  instructionIds: string[],
  ctx: AgentCompileContext,
  notes: CompiledAgentNote[]
): string[] {
  const sections: string[] = []
  for (const id of instructionIds) {
    const found = ctx.instructions.get(id)
    if (!found) {
      notes.push({
        level: 'warning',
        kind: 'instruction',
        assetId: id,
        message: `Linked instruction "${id}" was not found in central Instructions.`
      })
      continue
    }
    if (!found.enabled) {
      notes.push({
        level: 'info',
        kind: 'instruction',
        assetId: id,
        message: `Instruction "${id}" is disabled globally and included only for this agent.`
      })
    }
    const trimmed = found.content.trim()
    if (trimmed) {
      sections.push(`<!-- linked-instruction: ${id} -->\n## Linked Instructions: ${id}\n\n${trimmed}`)
    }
  }
  return sections
}

function buildPromptGuidanceSections(
  cfg: AgentBuilderConfig,
  options: {
    includeRoleAndAccess: boolean
    includeMcps: boolean
    includeSkills: boolean
    includePlugins: boolean
  }
): string[] {
  const sections: string[] = []

  if (options.includeRoleAndAccess) {
    const caps = effectiveCapabilities(cfg)
    const accessSummary =
      cfg.permissionPreset === 'read-only'
        ? 'Read-only inspection: do not modify files or run mutating shell commands.'
        : cfg.permissionPreset === 'edits-only'
          ? 'Code edits allowed without running shell commands.'
          : cfg.permissionPreset === 'custom'
            ? `Allowed capabilities: ${Array.from(caps).join(', ') || 'none'}.`
            : 'Full tool access.'
    sections.push(`## Agent Role & Access\n\n- Role: \`${cfg.role}\`\n- Tool access: ${accessSummary}`)
  }

  const toolkitLines: string[] = []
  if (options.includeMcps && cfg.mcps.length > 0) {
    toolkitLines.push(
      `- **MCP Servers**: ${cfg.mcps.map(id => `\`${id}\``).join(', ')}${
        cfg.scopeToAssigned ? ' (prefer only these MCP servers)' : ''
      }`
    )
  }
  if (options.includeSkills && cfg.skills.length > 0) {
    toolkitLines.push(
      `- **Skills**: ${cfg.skills.map(id => `\`${id}\``).join(', ')}${
        cfg.scopeToAssigned ? ' (use these assigned skills)' : ''
      }`
    )
  }
  if (options.includePlugins && cfg.plugins.length > 0) {
    toolkitLines.push(`- **Plugins**: ${cfg.plugins.map(id => `\`${id}\``).join(', ')}`)
  }
  if (toolkitLines.length > 0) {
    sections.push(`## Assigned Toolkit\n\n${toolkitLines.join('\n')}`)
  }

  return sections
}

export function compileAgentForHarness(
  def: AgentDefinition,
  harnessId: string,
  ctx: AgentCompileContext
): CompiledAgentResult {
  const cfg = normalizeBuilderConfig(def.builder)
  const notes: CompiledAgentNote[] = []
  const mcpById = new Map(ctx.mcps.map(m => [m.id, m]))
  const caps = effectiveCapabilities(cfg)

  // Check skills & plugins global enable status (shared across harnesses)
  for (const skillId of cfg.skills) {
    if (ctx.disabledSkillIds.has(skillId)) {
      notes.push({
        level: 'warning',
        kind: 'skill',
        assetId: skillId,
        message: `Skill "${skillId}" is disabled globally and must be enabled globally for harnesses to load it.`
      })
    } else if (!ctx.enabledSkillIds.has(skillId)) {
      notes.push({
        level: 'warning',
        kind: 'skill',
        assetId: skillId,
        message: `Skill "${skillId}" was not found in your central skills library.`
      })
    }
  }
  for (const pluginId of cfg.plugins) {
    if (ctx.disabledPluginIds.has(pluginId)) {
      notes.push({
        level: 'warning',
        kind: 'plugin',
        assetId: pluginId,
        message: `Plugin "${pluginId}" is disabled globally and must be enabled globally to run.`
      })
    } else if (!ctx.enabledPluginIds.has(pluginId)) {
      notes.push({
        level: 'warning',
        kind: 'plugin',
        assetId: pluginId,
        message: `Plugin "${pluginId}" was not found in your central plugins library.`
      })
    }
  }

  const frontmatter: Record<string, unknown> = {}
  let guidance: string[] = []

  if (harnessId === 'claude-code') {
    frontmatter.name = def.name.trim()
    frontmatter.description = def.description.trim() || 'Custom agent configuration'
    if (cfg.model) frontmatter.model = cfg.model

    if (cfg.permissionPreset === 'read-only') {
      frontmatter.permissionMode = 'plan'
      frontmatter.tools = ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch']
      frontmatter.disallowedTools = ['Write', 'Edit', 'Bash', 'NotebookEdit']
    } else if (cfg.permissionPreset === 'edits-only') {
      frontmatter.permissionMode = 'acceptEdits'
      frontmatter.disallowedTools = ['Bash']
    } else if (cfg.permissionPreset === 'custom') {
      const tools: string[] = []
      if (caps.has('read')) tools.push('Read', 'Grep', 'Glob')
      if (caps.has('edit')) tools.push('Edit', 'Write', 'NotebookEdit')
      if (caps.has('bash')) tools.push('Bash')
      if (caps.has('web')) tools.push('WebFetch', 'WebSearch')
      if (caps.has('subagents')) tools.push('Agent')
      frontmatter.tools = tools
    }

    const enabledAssignedSkills = cfg.skills.filter(id => ctx.enabledSkillIds.has(id))
    if (enabledAssignedSkills.length > 0) {
      frontmatter.skills = enabledAssignedSkills
    }

    if (cfg.mcps.length > 0) {
      const mcpServers: Array<string | Record<string, unknown>> = []
      for (const mcpId of cfg.mcps) {
        const entry = mcpById.get(mcpId)
        if (!entry) {
          notes.push({
            level: 'warning',
            kind: 'mcp',
            assetId: mcpId,
            message: `MCP server "${mcpId}" was not found in your central MCP registry.`
          })
          continue
        }
        if (entry.enabled) {
          mcpServers.push(entry.id)
        } else {
          mcpServers.push({ [entry.id]: toClaudeInlineMcp(entry) })
          notes.push({
            level: 'info',
            kind: 'mcp',
            assetId: entry.id,
            message: `MCP "${entry.id}" is disabled globally and embedded inline as an agent-only server for Claude Code.`
          })
        }
      }
      if (mcpServers.length > 0) frontmatter.mcpServers = mcpServers
    }

    guidance = buildPromptGuidanceSections(cfg, {
      includeRoleAndAccess: false,
      includeMcps: false,
      includeSkills: false,
      includePlugins: true
    })
  } else if (harnessId === 'opencode') {
    frontmatter.description = def.description.trim() || 'Custom agent configuration'
    frontmatter.mode = cfg.role
    if (cfg.model) frontmatter.model = cfg.model

    const tools: Record<string, boolean> = {}
    if (cfg.permissionPreset === 'read-only') {
      tools.write = false
      tools.edit = false
      tools.bash = false
    } else if (cfg.permissionPreset === 'edits-only') {
      tools.bash = false
    } else if (cfg.permissionPreset === 'custom') {
      tools.read = caps.has('read')
      tools.write = caps.has('edit')
      tools.edit = caps.has('edit')
      tools.bash = caps.has('bash')
      tools.webfetch = caps.has('web')
      tools.task = caps.has('subagents')
    }

    if (cfg.mcps.length > 0) {
      const assignedSet = new Set(cfg.mcps)
      for (const mcpId of cfg.mcps) {
        const entry = mcpById.get(mcpId)
        if (!entry) {
          notes.push({
            level: 'warning',
            kind: 'mcp',
            assetId: mcpId,
            message: `MCP server "${mcpId}" was not found in your central MCP registry.`
          })
          continue
        }
        tools[`${mcpId}_*`] = true
        if (!entry.enabled) {
          notes.push({
            level: 'warning',
            kind: 'mcp',
            assetId: mcpId,
            message: `MCP "${mcpId}" is disabled globally; OpenCode requires MCP servers to be enabled globally.`
          })
        }
      }
      if (cfg.scopeToAssigned) {
        for (const entry of ctx.mcps) {
          if (entry.enabled && !assignedSet.has(entry.id)) {
            tools[`${entry.id}_*`] = false
          }
        }
      }
    }

    if (Object.keys(tools).length > 0) frontmatter.tools = tools

    guidance = buildPromptGuidanceSections(cfg, {
      includeRoleAndAccess: false,
      includeMcps: false,
      includeSkills: true,
      includePlugins: true
    })
  } else if (harnessId === 'cursor') {
    frontmatter.name = def.name.trim()
    frontmatter.description = def.description.trim() || 'Custom agent configuration'
    if (cfg.model) frontmatter.model = cfg.model
    if (cfg.permissionPreset === 'read-only' || (cfg.permissionPreset === 'custom' && !caps.has('edit') && !caps.has('bash'))) {
      frontmatter.readonly = true
    }

    for (const mcpId of cfg.mcps) {
      const entry = mcpById.get(mcpId)
      if (!entry) {
        notes.push({
          level: 'warning',
          kind: 'mcp',
          assetId: mcpId,
          message: `MCP server "${mcpId}" was not found in your central MCP registry.`
        })
      } else if (!entry.enabled) {
        notes.push({
          level: 'warning',
          kind: 'mcp',
          assetId: mcpId,
          message: `MCP "${mcpId}" is disabled globally; Cursor requires MCP servers to be enabled globally.`
        })
      }
    }

    guidance = buildPromptGuidanceSections(cfg, {
      includeRoleAndAccess: cfg.permissionPreset === 'edits-only' || cfg.permissionPreset === 'custom',
      includeMcps: true,
      includeSkills: true,
      includePlugins: true
    })
  } else if (harnessId === 'vscode-copilot') {
    frontmatter.name = def.name.trim()
    frontmatter.description = def.description.trim() || 'Custom agent configuration'
    if (cfg.model) frontmatter.model = cfg.model

    const copilotTools: string[] = []
    if (cfg.permissionPreset === 'read-only') {
      copilotTools.push('search', 'fetch')
    } else if (cfg.permissionPreset === 'edits-only') {
      copilotTools.push('search', 'fetch', 'edit')
    } else if (cfg.permissionPreset === 'custom') {
      if (caps.has('read')) copilotTools.push('search')
      if (caps.has('edit')) copilotTools.push('edit')
      if (caps.has('bash')) copilotTools.push('runCommands')
      if (caps.has('web')) copilotTools.push('fetch')
    }

    for (const mcpId of cfg.mcps) {
      const entry = mcpById.get(mcpId)
      if (!entry) {
        notes.push({
          level: 'warning',
          kind: 'mcp',
          assetId: mcpId,
          message: `MCP server "${mcpId}" was not found in your central MCP registry.`
        })
        continue
      }
      copilotTools.push(`${mcpId}/*`)
      if (!entry.enabled) {
        notes.push({
          level: 'warning',
          kind: 'mcp',
          assetId: mcpId,
          message: `MCP "${mcpId}" is disabled globally; VS Code Copilot requires MCP servers to be enabled globally.`
        })
      }
    }

    if (copilotTools.length > 0) frontmatter.tools = copilotTools

    guidance = buildPromptGuidanceSections(cfg, {
      includeRoleAndAccess: false,
      includeMcps: false,
      includeSkills: true,
      includePlugins: true
    })
  } else {
    // Generic / Codex CLI / Gemini CLI / Antigravity / Custom harnesses
    frontmatter.name = def.name.trim()
    frontmatter.description = def.description.trim() || 'Custom agent configuration'
    if (cfg.model) frontmatter.model = cfg.model

    for (const mcpId of cfg.mcps) {
      const entry = mcpById.get(mcpId)
      if (!entry) {
        notes.push({
          level: 'warning',
          kind: 'mcp',
          assetId: mcpId,
          message: `MCP server "${mcpId}" was not found in your central MCP registry.`
        })
      } else if (!entry.enabled) {
        notes.push({
          level: 'warning',
          kind: 'mcp',
          assetId: mcpId,
          message: `MCP "${mcpId}" is disabled globally and must be enabled globally for this harness.`
        })
      }
    }

    guidance = buildPromptGuidanceSections(cfg, {
      includeRoleAndAccess: true,
      includeMcps: true,
      includeSkills: true,
      includePlugins: true
    })
  }

  const linkedSections = buildLinkedInstructionSections(cfg.instructions, ctx, notes)

  const yamlText = stringifyYaml(frontmatter, { lineWidth: 0 }).trimEnd()
  const parts = [def.body.trim(), ...guidance, ...linkedSections].filter(Boolean)
  const content = `---\n${yamlText}\n---\n\n${parts.join('\n\n')}\n`

  return { content, notes }
}
