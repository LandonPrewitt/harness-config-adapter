import React, { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type {
  AgentBuilderConfig,
  AgentFileSummary,
  AppearanceStyle,
  CanonicalMcpEntry,
  CentralPluginSummary,
  CentralSkillSummary,
  HarnessStatus,
  InstructionFileSummary
} from '../../../shared/ipc'
import {
  ALL_TOOL_CAPABILITIES,
  DEFAULT_AGENT_BUILDER_CONFIG,
  compileAgentForHarness,
  normalizeBuilderConfig,
  serializeAgentDocument,
  toEditableAgentDefinition,
  type AgentPermissionPreset,
  type AgentRole,
  type AgentToolCapability
} from '../../../shared/agentBuilder'
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  BotIcon,
  CheckCircleIcon,
  CheckIcon,
  FileCodeIcon,
  InfoIcon,
  LinkIcon,
  PlusIcon,
  SaveIcon,
  SearchIcon,
  WandIcon,
  XIcon
} from './icons/AnimatedIcons'
import { IconButton, Tooltip } from './ui'
import { MarkdownEditorModal } from './MarkdownEditorModal'

export type AgentBuilderLaunchIntent =
  | { mode: 'new'; key: number }
  | { mode: 'edit'; agentId: string; key: number }
  | null

interface AgentBuilderViewProps {
  agents: AgentFileSummary[]
  skills: CentralSkillSummary[]
  disabledSkills: CentralSkillSummary[]
  plugins: CentralPluginSummary[]
  disabledPlugins: CentralPluginSummary[]
  mcps: CanonicalMcpEntry[]
  instructions: InstructionFileSummary[]
  harnesses: HarnessStatus[]
  appearanceStyle: AppearanceStyle
  launchIntent: AgentBuilderLaunchIntent
  onConsumeLaunchIntent: () => void
  onReadAgent: (agentId: string) => Promise<string>
  onReadInstruction: (instructionId: string) => Promise<string>
  onCreateAgent: (input: {
    name: string
    description: string
    content: string
    builder: AgentBuilderConfig
  }) => Promise<AgentFileSummary>
  onSaveAgent: (agentId: string, content: string) => Promise<void>
  onToggleAgent: (agentId: string, enabled: boolean) => Promise<void>
  onEnableMcp: (entry: CanonicalMcpEntry) => Promise<void>
  onEnableSkill: (skillId: string) => Promise<void>
  onEnablePlugin: (pluginId: string) => Promise<void>
  onEnableInstruction: (instructionId: string) => Promise<void>
  onNavigateInstructions: () => void
}

type WorkbenchTab = 'attached' | 'access' | 'toolkit' | 'instruction' | 'output'
type WizardStep = 1 | 2 | 3 | 4
type ToolkitCategory = 'mcps' | 'skills' | 'plugins' | 'instructions'
type ListFilter = 'all' | 'selected' | 'enabled' | 'disabled'

interface DraftState {
  name: string
  description: string
  body: string
  builder: AgentBuilderConfig
  extraFrontmatter?: Record<string, unknown>
}

const ROLE_OPTIONS: Array<{ value: AgentRole; title: string; hint: string }> = [
  { value: 'subagent', title: 'Subagent', hint: 'Delegated specialist invoked for focused tasks' },
  { value: 'primary', title: 'Primary', hint: 'Top-level interactive agent you talk to directly' },
  { value: 'all', title: 'Both', hint: 'Available as both primary and delegated agent' }
]

const PERMISSION_OPTIONS: Array<{ value: AgentPermissionPreset; title: string; hint: string }> = [
  { value: 'read-only', title: 'Read-only', hint: 'Read, search, and inspect without edits or shell' },
  { value: 'edits-only', title: 'Edits only', hint: 'Read and edit files without running shell commands' },
  { value: 'full', title: 'Full access', hint: 'Files, shell commands, web, and subagents' },
  { value: 'custom', title: 'Custom', hint: 'Choose individual tool capabilities' }
]

const TOOL_CAPABILITY_LABELS: Record<AgentToolCapability, string> = {
  read: 'Read & search files',
  edit: 'Edit & write files',
  bash: 'Shell / terminal commands',
  web: 'Web fetch & search',
  subagents: 'Spawn subagents'
}

const FALLBACK_PREVIEW_HARNESSES = [
  { id: 'claude-code', name: 'Claude Code' },
  { id: 'opencode', name: 'OpenCode' },
  { id: 'cursor', name: 'Cursor' },
  { id: 'vscode-copilot', name: 'VS Code / Copilot' }
]

function emptyDraft(): DraftState {
  return {
    name: '',
    description: '',
    body: '',
    builder: { ...DEFAULT_AGENT_BUILDER_CONFIG }
  }
}

function toggleInList(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
}

function agentSubtitle(agent: AgentFileSummary): string {
  if (!agent.builder) return 'Plain .md'
  const role = agent.builder.role === 'primary' ? 'Primary' : agent.builder.role === 'all' ? 'All' : 'Subagent'
  const perm =
    agent.builder.permissionPreset === 'read-only'
      ? 'Read-only'
      : agent.builder.permissionPreset === 'edits-only'
        ? 'Edits'
        : agent.builder.permissionPreset === 'custom'
          ? 'Custom'
          : 'Full'
  return `${role} · ${perm}`
}

export const AgentBuilderView: React.FC<AgentBuilderViewProps> = ({
  agents,
  skills,
  disabledSkills,
  plugins,
  disabledPlugins,
  mcps,
  instructions,
  harnesses,
  appearanceStyle,
  launchIntent,
  onConsumeLaunchIntent,
  onReadAgent,
  onReadInstruction,
  onCreateAgent,
  onSaveAgent,
  onToggleAgent,
  onEnableMcp,
  onEnableSkill,
  onEnablePlugin,
  onEnableInstruction,
  onNavigateInstructions
}) => {
  const isTabular = appearanceStyle === 'tabular'

  const [mode, setMode] = useState<'workbench' | 'wizard'>(agents.length > 0 ? 'workbench' : 'wizard')
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(agents[0]?.id ?? null)
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('attached')
  const [wizardStep, setWizardStep] = useState<WizardStep>(1)

  const [draft, setDraft] = useState<DraftState>(emptyDraft)
  const [savedSnapshot, setSavedSnapshot] = useState<string>('')
  const [loadingAgent, setLoadingAgent] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [agentFilter, setAgentFilter] = useState('')
  const [toolkitCategory, setToolkitCategory] = useState<ToolkitCategory>('mcps')
  const [toolkitSearch, setToolkitSearch] = useState('')
  const [toolkitFilter, setToolkitFilter] = useState<ListFilter>('all')
  const [instructionSearch, setInstructionSearch] = useState('')

  const [rawModalContent, setRawModalContent] = useState<string | null>(null)
  const [enablingKey, setEnablingKey] = useState<string | null>(null)

  // Live instruction text cache for accurate Harness Output previews
  const [instructionCache, setInstructionCache] = useState<Record<string, string>>({})

  const previewHarnesses = useMemo(() => {
    const enabledWithAgents = harnesses
      .filter((h) => h.enabled && h.agentsPath)
      .map((h) => ({ id: h.id, name: h.name }))
    return enabledWithAgents.length > 0 ? enabledWithAgents : FALLBACK_PREVIEW_HARNESSES
  }, [harnesses])

  const [previewHarnessId, setPreviewHarnessId] = useState<string>(previewHarnesses[0]?.id ?? 'claude-code')

  useEffect(() => {
    if (!previewHarnesses.some((h) => h.id === previewHarnessId)) {
      setPreviewHarnessId(previewHarnesses[0]?.id ?? 'claude-code')
    }
  }, [previewHarnesses, previewHarnessId])

  const loadExistingAgent = async (agentId: string): Promise<void> => {
    setLoadingAgent(true)
    setErrorMsg(null)
    try {
      const raw = await onReadAgent(agentId)
      const parsed = toEditableAgentDefinition(raw, agentId)
      const nextDraft: DraftState = {
        name: parsed.name,
        description: parsed.description,
        body: parsed.body,
        builder: parsed.builder,
        extraFrontmatter: parsed.extraFrontmatter
      }
      setDraft(nextDraft)
      setSavedSnapshot(JSON.stringify(nextDraft))
      setSelectedAgentId(agentId)
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error))
    } finally {
      setLoadingAgent(false)
    }
  }

  // Handle external navigation intent from AgentsView ("New Agent" or "Edit in Builder")
  useEffect(() => {
    if (!launchIntent) return
    if (launchIntent.mode === 'new') {
      setMode('wizard')
      setWizardStep(1)
      const blank = emptyDraft()
      setDraft(blank)
      setSavedSnapshot(JSON.stringify(blank))
      setErrorMsg(null)
    } else {
      setMode('workbench')
      setWorkbenchTab('attached')
      void loadExistingAgent(launchIntent.agentId)
    }
    onConsumeLaunchIntent()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchIntent])

  // Initial load of first agent in workbench mode
  useEffect(() => {
    if (mode === 'workbench' && !selectedAgentId && agents.length > 0) {
      void loadExistingAgent(agents[0].id)
    } else if (mode === 'workbench' && selectedAgentId && !agents.some((a) => a.id === selectedAgentId)) {
      if (agents.length > 0) {
        void loadExistingAgent(agents[0].id)
      } else {
        setSelectedAgentId(null)
        setMode('wizard')
        setWizardStep(1)
        const blank = emptyDraft()
        setDraft(blank)
        setSavedSnapshot(JSON.stringify(blank))
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agents, mode, selectedAgentId])

  // Load initial agent on mount if selectedAgentId already set
  useEffect(() => {
    if (mode === 'workbench' && selectedAgentId && !savedSnapshot) {
      void loadExistingAgent(selectedAgentId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Lazily fetch content of attached central instructions for live preview
  useEffect(() => {
    const attached = draft.builder.instructions
    let cancelled = false
    for (const id of attached) {
      if (instructionCache[id] !== undefined) continue
      if (!instructions.some((i) => i.id === id)) continue
      void onReadInstruction(id)
        .then((content) => {
          if (!cancelled) {
            setInstructionCache((prev) => ({ ...prev, [id]: content }))
          }
        })
        .catch(() => undefined)
    }
    return () => {
      cancelled = true
    }
  }, [draft.builder.instructions, instructionCache, instructions, onReadInstruction])

  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) ?? null,
    [agents, selectedAgentId]
  )

  // Drafts live only on this page. The guided tour reads this, so it never leaves one behind.
  const hasUnsavedDraft = JSON.stringify(draft) !== (savedSnapshot || JSON.stringify(emptyDraft()))
  const isDirty = mode === 'workbench' && Boolean(savedSnapshot) && hasUnsavedDraft

  const allSkills = useMemo(() => {
    const enabledItems = skills.map((s) => ({ ...s, enabled: true }))
    const disabledItems = disabledSkills.map((s) => ({ ...s, enabled: false }))
    return [...enabledItems, ...disabledItems].sort((a, b) => a.id.localeCompare(b.id))
  }, [skills, disabledSkills])

  const allPlugins = useMemo(() => {
    const enabledItems = plugins.map((p) => ({ ...p, enabled: true }))
    const disabledItems = disabledPlugins.map((p) => ({ ...p, enabled: false }))
    return [...enabledItems, ...disabledItems].sort((a, b) => a.id.localeCompare(b.id))
  }, [plugins, disabledPlugins])

  const sortedMcps = useMemo(() => [...mcps].sort((a, b) => a.id.localeCompare(b.id)), [mcps])
  const sortedInstructions = useMemo(
    () => [...instructions].sort((a, b) => a.filename.localeCompare(b.filename)),
    [instructions]
  )

  const mcpById = useMemo(() => new Map(sortedMcps.map((m) => [m.id, m])), [sortedMcps])
  const skillById = useMemo(() => new Map(allSkills.map((s) => [s.id, s])), [allSkills])
  const pluginById = useMemo(() => new Map(allPlugins.map((p) => [p.id, p])), [allPlugins])
  const instructionById = useMemo(
    () => new Map(sortedInstructions.map((i) => [i.id, i])),
    [sortedInstructions]
  )

  const compileContext = useMemo(() => {
    const instructionMap = new Map<string, { content: string; enabled: boolean }>()
    for (const item of sortedInstructions) {
      instructionMap.set(item.id, {
        content: instructionCache[item.id] ?? `_(Loading ${item.filename}…)_`,
        enabled: item.enabled
      })
    }
    return {
      mcps: sortedMcps,
      enabledSkillIds: new Set(skills.map((s) => s.id)),
      disabledSkillIds: new Set(disabledSkills.map((s) => s.id)),
      enabledPluginIds: new Set(plugins.map((p) => p.id)),
      disabledPluginIds: new Set(disabledPlugins.map((p) => p.id)),
      instructions: instructionMap
    }
  }, [sortedInstructions, instructionCache, sortedMcps, skills, disabledSkills, plugins, disabledPlugins])

  const compiledPreview = useMemo(() => {
    return compileAgentForHarness(
      {
        name: draft.name.trim() || 'new-agent',
        description: draft.description.trim() || 'Custom agent configuration',
        body: draft.body,
        builder: draft.builder,
        extraFrontmatter: draft.extraFrontmatter
      },
      previewHarnessId,
      compileContext
    )
  }, [draft, previewHarnessId, compileContext])

  const filteredAgents = useMemo(() => {
    const q = agentFilter.trim().toLowerCase()
    if (!q) return agents
    return agents.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.filename.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q)
    )
  }, [agents, agentFilter])

  const totalAttached =
    draft.builder.mcps.length +
    draft.builder.skills.length +
    draft.builder.plugins.length +
    draft.builder.instructions.length

  const updateBuilder = (updater: (prev: AgentBuilderConfig) => AgentBuilderConfig): void => {
    setDraft((prev) => ({ ...prev, builder: normalizeBuilderConfig(updater(prev.builder)) }))
  }

  const startNewWizard = (): void => {
    setMode('wizard')
    setWizardStep(1)
    setToolkitCategory('mcps')
    setToolkitSearch('')
    setToolkitFilter('all')
    setInstructionSearch('')
    setErrorMsg(null)
    const blank = emptyDraft()
    setDraft(blank)
    setSavedSnapshot(JSON.stringify(blank))
  }

  const handleSaveExisting = async (): Promise<void> => {
    if (!selectedAgentId) return
    setSaving(true)
    setErrorMsg(null)
    try {
      const content = serializeAgentDocument({
        name: draft.name.trim() || selectedAgentId.replace(/\.md$/i, ''),
        description: draft.description.trim() || 'Custom agent configuration',
        body: draft.body,
        builder: draft.builder,
        extraFrontmatter: draft.extraFrontmatter
      })
      await onSaveAgent(selectedAgentId, content)
      setSavedSnapshot(JSON.stringify(draft))
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  const handleCreateNew = async (): Promise<void> => {
    if (!draft.name.trim()) {
      setErrorMsg('Give your agent a name before creating it.')
      setWizardStep(1)
      return
    }
    setSaving(true)
    setErrorMsg(null)
    try {
      const created = await onCreateAgent({
        name: draft.name.trim(),
        description: draft.description.trim() || 'Custom agent configuration',
        content: draft.body,
        builder: draft.builder
      })
      setMode('workbench')
      setWorkbenchTab('attached')
      await loadExistingAgent(created.id)
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  const handleQuickEnable = async (
    kind: 'mcp' | 'skill' | 'plugin' | 'instruction',
    id: string
  ): Promise<void> => {
    const key = `${kind}:${id}`
    setEnablingKey(key)
    try {
      if (kind === 'mcp') {
        const entry = mcpById.get(id)
        if (entry) await onEnableMcp({ ...entry, enabled: true })
      } else if (kind === 'skill') {
        await onEnableSkill(id)
      } else if (kind === 'plugin') {
        await onEnablePlugin(id)
      } else {
        await onEnableInstruction(id)
      }
    } finally {
      setEnablingKey(null)
    }
  }

  const cardSurface = isTabular
    ? 'rounded-lg border border-white/[0.08] bg-[#0e1118]'
    : 'rounded-xl border border-slate-800/80 bg-[#101520]'

  const inputClass =
    'w-full rounded-lg border border-slate-700/70 bg-[#0b0e14] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none transition-colors'

  const renderRoleAndAccessControls = (isNew: boolean): React.ReactNode => (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-slate-400 mb-1">
            {isNew ? 'Agent Name' : 'Display Name'}
          </label>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="e.g. security-reviewer"
            className={inputClass}
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-400 mb-1">
            Preferred Model <span className="text-slate-500 font-normal">(optional)</span>
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={draft.builder.model ?? ''}
              onChange={(e) =>
                updateBuilder((b) => ({ ...b, model: e.target.value || undefined }))
              }
              placeholder="Inherit harness default"
              className={inputClass}
            />
            {draft.builder.model && (
              <IconButton
                size="xs"
                tooltip="Clear model override"
                onClick={() => updateBuilder((b) => ({ ...b, model: undefined }))}
              >
                <XIcon size={12} />
              </IconButton>
            )}
          </div>
          <div className="flex flex-wrap gap-1 mt-1.5">
            {['sonnet', 'opus', 'haiku'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => updateBuilder((b) => ({ ...b, model: preset }))}
                className={`px-2 py-0.5 rounded-md text-[10.5px] font-mono border transition-colors cursor-pointer ${
                  draft.builder.model === preset
                    ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-200'
                    : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-slate-200'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-400 mb-1">Description</label>
        <input
          type="text"
          value={draft.description}
          onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))}
          placeholder="What this agent is for and when harnesses should invoke it"
          className={inputClass}
        />
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-400 mb-1.5">Role / Mode</label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {ROLE_OPTIONS.map((opt) => {
            const active = draft.builder.role === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => updateBuilder((b) => ({ ...b, role: opt.value }))}
                className={`text-left rounded-lg border px-3 py-2.5 transition-all cursor-pointer ${
                  active
                    ? 'border-indigo-500/70 bg-indigo-500/15 text-white shadow-sm shadow-indigo-500/10'
                    : 'border-white/[0.08] bg-white/[0.02] text-slate-300 hover:border-white/[0.16] hover:bg-white/[0.04]'
                }`}
              >
                <div className="text-xs font-semibold">{opt.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{opt.hint}</div>
              </button>
            )
          })}
        </div>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-400 mb-1.5">Tool Permissions</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {PERMISSION_OPTIONS.map((opt) => {
            const active = draft.builder.permissionPreset === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  updateBuilder((b) => ({
                    ...b,
                    permissionPreset: opt.value,
                    customTools:
                      opt.value === 'custom'
                        ? b.customTools && b.customTools.length > 0
                          ? b.customTools
                          : ['read']
                        : undefined
                  }))
                }
                className={`text-left rounded-lg border px-3 py-2.5 transition-all cursor-pointer ${
                  active
                    ? 'border-indigo-500/70 bg-indigo-500/15 text-white shadow-sm shadow-indigo-500/10'
                    : 'border-white/[0.08] bg-white/[0.02] text-slate-300 hover:border-white/[0.16] hover:bg-white/[0.04]'
                }`}
              >
                <div className="text-xs font-semibold">{opt.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{opt.hint}</div>
              </button>
            )
          })}
        </div>

        <AnimatePresence initial={false}>
          {draft.builder.permissionPreset === 'custom' && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="mt-2.5 flex flex-wrap gap-2 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5">
                {ALL_TOOL_CAPABILITIES.map((cap) => {
                  const selected = (draft.builder.customTools ?? []).includes(cap)
                  return (
                    <button
                      key={cap}
                      type="button"
                      onClick={() =>
                        updateBuilder((b) => {
                          const current = b.customTools ?? []
                          const next = current.includes(cap)
                            ? current.filter((c) => c !== cap)
                            : [...current, cap]
                          return { ...b, customTools: next }
                        })
                      }
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-100'
                          : 'border-white/[0.08] bg-white/[0.02] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span
                        className={`h-3.5 w-3.5 rounded flex items-center justify-center border ${
                          selected
                            ? 'bg-indigo-500 border-indigo-500 text-white'
                            : 'border-slate-600'
                        }`}
                      >
                        {selected && <CheckIcon size={10} />}
                      </span>
                      {TOOL_CAPABILITY_LABELS[cap]}
                    </button>
                  )
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-200">Scope toolkit where supported</div>
          <div className="text-[11px] text-slate-400">
            Limit the agent to its assigned MCPs and skills on harnesses that support per-agent scoping.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={draft.builder.scopeToAssigned}
          onClick={() =>
            updateBuilder((b) => ({ ...b, scopeToAssigned: !b.scopeToAssigned }))
          }
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            draft.builder.scopeToAssigned ? 'bg-indigo-500' : 'bg-slate-700'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              draft.builder.scopeToAssigned ? 'translate-x-4.5' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
    </div>
  )

  const renderToolkitPicker = (categories: ToolkitCategory[]): React.ReactNode => {
    const activeCat = categories.includes(toolkitCategory) ? toolkitCategory : categories[0]
    const q = toolkitSearch.trim().toLowerCase()

    type RowItem = {
      id: string
      title: string
      subtitle: string
      enabled: boolean
      selected: boolean
      badge?: { text: string; tone: 'emerald' | 'amber' | 'sky' }
      onToggleSelect: () => void
      onQuickEnable?: () => void
      enabling?: boolean
    }

    let rows: RowItem[] = []
    if (activeCat === 'mcps') {
      rows = sortedMcps.map((m) => ({
        id: m.id,
        title: m.id,
        subtitle: m.transport === 'stdio' ? m.command ?? 'stdio' : m.url ?? m.transport,
        enabled: m.enabled,
        selected: draft.builder.mcps.includes(m.id),
        badge: m.enabled
          ? { text: 'On', tone: 'emerald' }
          : { text: 'Agent-only on Claude', tone: 'sky' },
        onToggleSelect: () => updateBuilder((b) => ({ ...b, mcps: toggleInList(b.mcps, m.id) })),
        onQuickEnable: !m.enabled ? () => void handleQuickEnable('mcp', m.id) : undefined,
        enabling: enablingKey === `mcp:${m.id}`
      }))
    } else if (activeCat === 'skills') {
      rows = allSkills.map((s) => ({
        id: s.id,
        title: s.displayName || s.id,
        subtitle: s.description || s.id,
        enabled: s.enabled,
        selected: draft.builder.skills.includes(s.id),
        badge: s.enabled ? { text: 'On', tone: 'emerald' } : { text: 'Off globally', tone: 'amber' },
        onToggleSelect: () => updateBuilder((b) => ({ ...b, skills: toggleInList(b.skills, s.id) })),
        onQuickEnable: !s.enabled ? () => void handleQuickEnable('skill', s.id) : undefined,
        enabling: enablingKey === `skill:${s.id}`
      }))
    } else if (activeCat === 'plugins') {
      rows = allPlugins.map((p) => ({
        id: p.id,
        title: p.displayName || p.id,
        subtitle: p.description || p.id,
        enabled: p.enabled,
        selected: draft.builder.plugins.includes(p.id),
        badge: p.enabled ? { text: 'On', tone: 'emerald' } : { text: 'Off globally', tone: 'amber' },
        onToggleSelect: () =>
          updateBuilder((b) => ({ ...b, plugins: toggleInList(b.plugins, p.id) })),
        onQuickEnable: !p.enabled ? () => void handleQuickEnable('plugin', p.id) : undefined,
        enabling: enablingKey === `plugin:${p.id}`
      }))
    } else {
      rows = sortedInstructions.map((inst) => ({
        id: inst.id,
        title: inst.filename,
        subtitle: inst.title !== inst.filename.replace(/\.md$/i, '') ? inst.title : 'Central instruction module',
        enabled: inst.enabled,
        selected: draft.builder.instructions.includes(inst.id),
        badge: inst.enabled
          ? { text: 'Global', tone: 'emerald' }
          : { text: 'Agent-only', tone: 'sky' },
        onToggleSelect: () =>
          updateBuilder((b) => ({ ...b, instructions: toggleInList(b.instructions, inst.id) })),
        onQuickEnable: !inst.enabled ? () => void handleQuickEnable('instruction', inst.id) : undefined,
        enabling: enablingKey === `instruction:${inst.id}`
      }))
    }

    const filteredRows = rows.filter((r) => {
      if (toolkitFilter === 'selected' && !r.selected) return false
      if (toolkitFilter === 'enabled' && !r.enabled) return false
      if (toolkitFilter === 'disabled' && r.enabled) return false
      if (!q) return true
      return (
        r.id.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.subtitle.toLowerCase().includes(q)
      )
    })

    const catMeta: Record<ToolkitCategory, { label: string; selected: number; total: number }> = {
      mcps: { label: 'MCPs', selected: draft.builder.mcps.length, total: sortedMcps.length },
      skills: { label: 'Skills', selected: draft.builder.skills.length, total: allSkills.length },
      plugins: { label: 'Plugins', selected: draft.builder.plugins.length, total: allPlugins.length },
      instructions: {
        label: 'Instructions',
        selected: draft.builder.instructions.length,
        total: sortedInstructions.length
      }
    }

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#090c12] p-0.5 gap-0.5">
            {categories.map((cat) => {
              const info = catMeta[cat]
              const active = activeCat === cat
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setToolkitCategory(cat)
                    setToolkitSearch('')
                  }}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-indigo-500/25 text-indigo-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {info.label}{' '}
                  <span className="font-mono text-[10px] opacity-75">
                    ({info.selected}/{info.total})
                  </span>
                </button>
              )
            })}
          </div>

          <div className="relative flex-1 min-w-[180px]">
            <SearchIcon
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
            />
            <input
              type="text"
              value={toolkitSearch}
              onChange={(e) => setToolkitSearch(e.target.value)}
              placeholder={`Search ${catMeta[activeCat].total} ${catMeta[activeCat].label.toLowerCase()}…`}
              className={`${inputClass} pl-8`}
            />
          </div>

          <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#090c12] p-0.5 gap-0.5">
            {(
              [
                ['all', 'All'],
                ['selected', 'Selected'],
                ['enabled', 'On'],
                ['disabled', 'Off']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setToolkitFilter(val)}
                className={`px-2 py-1 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer ${
                  toolkitFilter === val
                    ? 'bg-indigo-500/25 text-indigo-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[360px] overflow-y-auto space-y-1.5 pr-1">
          {filteredRows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/[0.1] p-6 text-center text-xs text-slate-500">
              No matching {catMeta[activeCat].label.toLowerCase()} found.
            </div>
          ) : (
            filteredRows.map((row) => (
              <div
                key={row.id}
                onClick={row.onToggleSelect}
                className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 transition-colors cursor-pointer ${
                  row.selected
                    ? 'border-indigo-500/45 bg-indigo-500/10'
                    : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.14] hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-4 w-4 shrink-0 rounded flex items-center justify-center border transition-colors ${
                      row.selected
                        ? 'bg-indigo-500 border-indigo-500 text-white'
                        : 'border-slate-600 bg-transparent'
                    }`}
                  >
                    {row.selected && <CheckIcon size={11} />}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100 truncate">
                      {activeCat === 'instructions' && (
                        <LinkIcon size={12} className="text-sky-400 shrink-0" />
                      )}
                      <span className="truncate">{row.title}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{row.subtitle}</div>
                  </div>
                </div>

                <div
                  className="flex items-center gap-1.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  {row.badge && (
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full border ${
                        row.badge.tone === 'emerald'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : row.badge.tone === 'sky'
                            ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                      }`}
                    >
                      {row.badge.text}
                    </span>
                  )}
                  {row.onQuickEnable && (
                    <button
                      type="button"
                      disabled={row.enabling}
                      onClick={row.onQuickEnable}
                      className="rounded-md border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.1] px-2 py-0.5 text-[10.5px] font-medium text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {row.enabling ? 'Enabling…' : 'Enable'}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {activeCat === 'instructions' && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-white/[0.12] px-3 py-2 text-[11px] text-slate-400">
            <span>Only central instruction files can be live-linked. Need another one?</span>
            <button
              type="button"
              onClick={onNavigateInstructions}
              className="inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer shrink-0"
            >
              Open Instructions
              <ArrowRightIcon size={12} />
            </button>
          </div>
        )}
      </div>
    )
  }

  const renderAttachedSummaryCards = (showManageJump: boolean): React.ReactNode => (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {/* MCP Servers */}
      <div className={`${cardSurface} p-3.5`}>
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-xs font-semibold text-slate-200">MCP Servers</span>
          <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-200">
            {draft.builder.mcps.length}
          </span>
        </div>
        {draft.builder.mcps.length === 0 ? (
          <div className="text-[11px] text-slate-500">None assigned</div>
        ) : (
          <div className="space-y-1.5">
            {draft.builder.mcps.map((id) => {
              const entry = mcpById.get(id)
              return (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-xs"
                >
                  <span className="font-medium text-slate-100 truncate">{id}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!entry ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                        Missing
                      </span>
                    ) : entry.enabled ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                        On
                      </span>
                    ) : (
                      <>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300">
                          Claude agent-only
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleQuickEnable('mcp', id)}
                          className="text-[10px] text-indigo-300 hover:text-indigo-200 cursor-pointer"
                        >
                          Enable
                        </button>
                      </>
                    )}
                    <IconButton
                      size="xs"
                      tooltip={`Remove ${id}`}
                      onClick={() =>
                        updateBuilder((b) => ({ ...b, mcps: b.mcps.filter((x) => x !== id) }))
                      }
                    >
                      <XIcon size={11} />
                    </IconButton>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Skills */}
      <div className={`${cardSurface} p-3.5`}>
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-xs font-semibold text-slate-200">Skills</span>
          <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-200">
            {draft.builder.skills.length}
          </span>
        </div>
        {draft.builder.skills.length === 0 ? (
          <div className="text-[11px] text-slate-500">None assigned</div>
        ) : (
          <div className="space-y-1.5">
            {draft.builder.skills.map((id) => {
              const entry = skillById.get(id)
              return (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-xs"
                >
                  <span className="font-medium text-slate-100 truncate">{entry?.displayName || id}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!entry ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                        Missing
                      </span>
                    ) : entry.enabled ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                        On
                      </span>
                    ) : (
                      <>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                          Off globally
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleQuickEnable('skill', id)}
                          className="text-[10px] text-indigo-300 hover:text-indigo-200 cursor-pointer"
                        >
                          Enable
                        </button>
                      </>
                    )}
                    <IconButton
                      size="xs"
                      tooltip={`Remove ${id}`}
                      onClick={() =>
                        updateBuilder((b) => ({ ...b, skills: b.skills.filter((x) => x !== id) }))
                      }
                    >
                      <XIcon size={11} />
                    </IconButton>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Plugins */}
      <div className={`${cardSurface} p-3.5`}>
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-xs font-semibold text-slate-200">Plugins</span>
          <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-200">
            {draft.builder.plugins.length}
          </span>
        </div>
        {draft.builder.plugins.length === 0 ? (
          <div className="text-[11px] text-slate-500">None assigned</div>
        ) : (
          <div className="space-y-1.5">
            {draft.builder.plugins.map((id) => {
              const entry = pluginById.get(id)
              return (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-xs"
                >
                  <span className="font-medium text-slate-100 truncate">{entry?.displayName || id}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!entry ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                        Missing
                      </span>
                    ) : entry.enabled ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                        On
                      </span>
                    ) : (
                      <>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                          Off globally
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleQuickEnable('plugin', id)}
                          className="text-[10px] text-indigo-300 hover:text-indigo-200 cursor-pointer"
                        >
                          Enable
                        </button>
                      </>
                    )}
                    <IconButton
                      size="xs"
                      tooltip={`Remove ${id}`}
                      onClick={() =>
                        updateBuilder((b) => ({ ...b, plugins: b.plugins.filter((x) => x !== id) }))
                      }
                    >
                      <XIcon size={11} />
                    </IconButton>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Linked Central Instructions */}
      <div className={`${cardSurface} p-3.5`}>
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-xs font-semibold text-slate-200">Linked Central Instructions</span>
          <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-200">
            {draft.builder.instructions.length} live
          </span>
        </div>
        {draft.builder.instructions.length === 0 ? (
          <div className="text-[11px] text-slate-500">None linked</div>
        ) : (
          <div className="space-y-1.5">
            {draft.builder.instructions.map((id) => {
              const entry = instructionById.get(id)
              return (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-white/[0.02] px-2.5 py-1.5 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <LinkIcon size={12} className="text-sky-400 shrink-0" />
                    <span className="font-medium text-slate-100 truncate">{id}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!entry ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                        Missing
                      </span>
                    ) : entry.enabled ? (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                        Global
                      </span>
                    ) : (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300">
                        Agent-only
                      </span>
                    )}
                    <IconButton
                      size="xs"
                      tooltip={`Unlink ${id}`}
                      onClick={() =>
                        updateBuilder((b) => ({
                          ...b,
                          instructions: b.instructions.filter((x) => x !== id)
                        }))
                      }
                    >
                      <XIcon size={11} />
                    </IconButton>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {showManageJump && (
        <div className="md:col-span-2 flex justify-end">
          <button
            type="button"
            onClick={() => setWorkbenchTab('toolkit')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
          >
            Manage Toolkit &amp; Links
            <ArrowRightIcon size={13} />
          </button>
        </div>
      )}
    </div>
  )

  const renderHarnessPreview = (): React.ReactNode => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {previewHarnesses.map((h) => {
          const active = h.id === previewHarnessId
          return (
            <button
              key={h.id}
              type="button"
              onClick={() => setPreviewHarnessId(h.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                active
                  ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-100'
                  : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-slate-200'
              }`}
            >
              {h.name}
            </button>
          )
        })}
      </div>

      {compiledPreview.notes.length > 0 ? (
        <div className="space-y-1.5">
          {compiledPreview.notes.map((note, idx) => (
            <div
              key={`${note.kind}-${note.assetId ?? idx}-${idx}`}
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-[11.5px] ${
                note.level === 'warning'
                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                  : 'border-sky-500/30 bg-sky-500/10 text-sky-200'
              }`}
            >
              {note.level === 'warning' ? (
                <AlertTriangleIcon size={14} className="shrink-0 mt-0.5 text-amber-400" />
              ) : (
                <InfoIcon size={14} className="shrink-0 mt-0.5 text-sky-400" />
              )}
              <span className="leading-snug">{note.message}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[11.5px] text-emerald-200">
          <CheckCircleIcon size={14} className="text-emerald-400 shrink-0" />
          <span>Ready to sync cleanly to {previewHarnesses.find((h) => h.id === previewHarnessId)?.name}.</span>
        </div>
      )}

      <pre className="rounded-lg border border-white/[0.08] bg-[#080a0f] p-3.5 text-[11.5px] font-mono text-slate-300 overflow-x-auto max-h-[380px] overflow-y-auto whitespace-pre-wrap leading-relaxed">
        {compiledPreview.content}
      </pre>
    </div>
  )

  return (
    <div className="space-y-4" data-tour={hasUnsavedDraft ? 'agent-unsaved' : undefined}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <WandIcon size={18} className="text-indigo-400 shrink-0" />
          <h1 className={isTabular ? 'text-base font-semibold text-white' : 'text-xl font-semibold text-white'}>
            Agent Builder
          </h1>
          {mode === 'workbench' && selectedAgent && (
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-200 border border-indigo-500/30">
              {selectedAgent.filename}
            </span>
          )}
          {mode === 'wizard' && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-200 border border-indigo-500/30">
              New Agent Wizard
            </span>
          )}
          {isDirty && (
            <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
              Unsaved
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {mode === 'workbench' && selectedAgent && (
            <>
              <Tooltip content={selectedAgent.enabled ? 'Disable agent' : 'Enable agent'}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={selectedAgent.enabled}
                  onClick={() => void onToggleAgent(selectedAgent.id, !selectedAgent.enabled)}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                    selectedAgent.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      selectedAgent.enabled ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </Tooltip>
              <IconButton
                size="sm"
                tooltip="Edit raw Markdown"
                onClick={() => {
                  const content = serializeAgentDocument({
                    name: draft.name.trim() || selectedAgent.name,
                    description: draft.description,
                    body: draft.body,
                    builder: draft.builder,
                    extraFrontmatter: draft.extraFrontmatter
                  })
                  setRawModalContent(content)
                }}
              >
                <FileCodeIcon size={15} />
              </IconButton>
              <button
                type="button"
                disabled={saving || !isDirty}
                onClick={() => void handleSaveExisting()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-45 disabled:hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <SaveIcon size={13} />
                {saving ? 'Saving…' : 'Save'}
              </button>
            </>
          )}
          {mode === 'wizard' && agents.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMode('workbench')
                if (selectedAgentId) void loadExistingAgent(selectedAgentId)
                else if (agents[0]) void loadExistingAgent(agents[0].id)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <XIcon size={13} />
              Exit Wizard
            </button>
          )}
          {mode === 'workbench' && (
            <button
              type="button"
              onClick={startNewWizard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-1.5 text-xs font-semibold text-indigo-100 transition-colors cursor-pointer"
            >
              <PlusIcon size={13} />
              New Agent
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
          <span>{errorMsg}</span>
          <IconButton size="xs" tooltip="Dismiss" onClick={() => setErrorMsg(null)}>
            <XIcon size={12} />
          </IconButton>
        </div>
      )}

      {/* ==================== MODE 1: EXISTING AGENT WORKBENCH ==================== */}
      {mode === 'workbench' && (
        <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-4 items-start">
          {/* Left Agents Rail */}
          <div className={`${cardSurface} p-2.5 space-y-2`}>
            <div className="relative">
              <SearchIcon
                size={12}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
              />
              <input
                type="text"
                value={agentFilter}
                onChange={(e) => setAgentFilter(e.target.value)}
                placeholder="Filter agents…"
                className={`${inputClass} pl-7 py-1 text-[11.5px]`}
              />
            </div>

            <div className="max-h-[480px] overflow-y-auto space-y-1 pr-0.5">
              {filteredAgents.map((agent) => {
                const active = agent.id === selectedAgentId
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => void loadExistingAgent(agent.id)}
                    className={`w-full text-left flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors cursor-pointer ${
                      active
                        ? 'border-indigo-500/45 bg-indigo-500/15 text-white'
                        : 'border-transparent hover:bg-white/[0.04] text-slate-300'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{agent.name}</div>
                      <div className="text-[10.5px] text-slate-500 truncate">
                        {agentSubtitle(agent)}
                      </div>
                    </div>
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        agent.enabled
                          ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.6)]'
                          : 'bg-slate-600'
                      }`}
                    />
                  </button>
                )
              })}
              {filteredAgents.length === 0 && (
                <div className="text-[11px] text-slate-500 text-center py-4">No matching agents</div>
              )}
            </div>
          </div>

          {/* Right Workbench Panel */}
          <div className={`${cardSurface} overflow-hidden`}>
            {/* Tabs */}
            <div className="flex flex-wrap items-center gap-1 border-b border-white/[0.07] bg-[#0b0e14]/60 px-3 py-2">
              {(
                [
                  ['attached', `Attached Summary (${totalAttached})`],
                  ['access', 'Role & Access'],
                  ['toolkit', 'Edit Toolkit'],
                  ['instruction', 'Instruction'],
                  ['output', 'Harness Output']
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  data-tour={tabKey === 'toolkit' ? 'agent-toolkit' : undefined}
                  aria-current={workbenchTab === tabKey ? 'true' : undefined}
                  onClick={() => setWorkbenchTab(tabKey)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    workbenchTab === tabKey
                      ? 'bg-indigo-500/20 text-indigo-100 border border-indigo-500/35'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="p-4">
              {loadingAgent ? (
                <div className="py-12 text-center text-xs text-slate-500">Loading agent…</div>
              ) : (
                <AnimatePresence mode="wait">
                  <motion.div
                    key={workbenchTab}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.14 }}
                  >
                    {workbenchTab === 'attached' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.07]">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <BotIcon size={15} className="text-indigo-400 shrink-0" />
                              <span className="text-sm font-semibold text-white truncate">
                                {draft.name || selectedAgent?.name}
                              </span>
                            </div>
                            <div className="text-xs text-slate-400 mt-0.5">
                              {draft.description || 'No description'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded-full border border-white/[0.08] bg-white/[0.04] text-slate-300">
                              {draft.builder.role}
                            </span>
                            <span className="px-2 py-0.5 rounded-full border border-white/[0.08] bg-white/[0.04] text-slate-300">
                              {draft.builder.permissionPreset}
                            </span>
                            {draft.builder.model && (
                              <span className="px-2 py-0.5 rounded-full border border-indigo-500/30 bg-indigo-500/15 text-indigo-200 font-mono">
                                {draft.builder.model}
                              </span>
                            )}
                          </div>
                        </div>
                        {renderAttachedSummaryCards(true)}
                      </div>
                    )}

                    {workbenchTab === 'access' && renderRoleAndAccessControls(false)}

                    {workbenchTab === 'toolkit' &&
                      renderToolkitPicker(['mcps', 'skills', 'plugins', 'instructions'])}

                    {workbenchTab === 'instruction' && (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-medium text-slate-300">
                            Agent Instruction <span className="text-slate-500">(main Markdown definition)</span>
                          </label>
                          {draft.builder.instructions.length > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border border-sky-500/30 bg-sky-500/10 text-sky-200">
                              <LinkIcon size={11} />
                              +{draft.builder.instructions.length} live-linked on sync
                            </span>
                          )}
                        </div>
                        <textarea
                          value={draft.body}
                          onChange={(e) => setDraft((prev) => ({ ...prev, body: e.target.value }))}
                          rows={16}
                          placeholder="# Agent Name&#10;&#10;Define this agent's role, workflow, and output expectations."
                          className={`${inputClass} font-mono text-xs leading-relaxed min-h-[340px] resize-y`}
                        />
                      </div>
                    )}

                    {workbenchTab === 'output' && renderHarnessPreview()}
                  </motion.div>
                </AnimatePresence>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODE 2: NEW AGENT 4-STEP WIZARD ==================== */}
      {mode === 'wizard' && (
        <div className={`${cardSurface} overflow-hidden`}>
          {/* Step Rail */}
          <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] bg-[#0b0e14]/60 px-4 py-2.5">
            {(
              [
                [1, 'Identity & Access'],
                [2, 'Toolkit'],
                [3, 'Instructions'],
                [4, 'Summary & Create']
              ] as const
            ).map(([step, label]) => {
              const active = wizardStep === step
              const done = wizardStep > step
              return (
                <button
                  key={step}
                  type="button"
                  data-tour={step === 2 ? 'agent-toolkit' : undefined}
                  aria-current={active ? 'step' : undefined}
                  onClick={() => setWizardStep(step)}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-100'
                      : done
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                        : 'border-white/[0.08] bg-white/[0.03] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span
                    className={`h-4 w-4 rounded-full text-[10px] font-bold flex items-center justify-center ${
                      active
                        ? 'bg-indigo-500 text-white'
                        : done
                          ? 'bg-emerald-500/30 text-emerald-200'
                          : 'bg-white/[0.08] text-slate-400'
                    }`}
                  >
                    {done ? <CheckIcon size={10} /> : step}
                  </span>
                  {label}
                </button>
              )
            })}
          </div>

          <div className="p-5">
            <AnimatePresence mode="wait">
              <motion.div
                key={wizardStep}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
                className="space-y-5"
              >
                {wizardStep === 1 && renderRoleAndAccessControls(true)}

                {wizardStep === 2 && (
                  <div className="space-y-3">
                    {renderToolkitPicker(['mcps', 'skills', 'plugins'])}
                  </div>
                )}

                {wizardStep === 3 && (
                  <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_0.9fr] gap-4">
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-slate-300">
                        Agent Instruction <span className="text-slate-500">(main Markdown definition)</span>
                      </label>
                      <textarea
                        value={draft.body}
                        onChange={(e) => setDraft((prev) => ({ ...prev, body: e.target.value }))}
                        rows={14}
                        placeholder={`# ${draft.name.trim() || 'My Agent'}\n\nDefine what this agent does, how it works, and what output it should return.`}
                        className={`${inputClass} font-mono text-xs leading-relaxed min-h-[300px] resize-y`}
                      />
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-300">
                          Link Central Instructions
                        </span>
                        <span className="text-[10.5px] px-2 py-0.5 rounded-full border border-sky-500/30 bg-sky-500/10 text-sky-200">
                          Live link
                        </span>
                      </div>
                      <div className="relative">
                        <SearchIcon
                          size={12}
                          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
                        />
                        <input
                          type="text"
                          value={instructionSearch}
                          onChange={(e) => setInstructionSearch(e.target.value)}
                          placeholder={`Search ${sortedInstructions.length} central instructions…`}
                          className={`${inputClass} pl-8`}
                        />
                      </div>

                      <div className="max-h-[240px] overflow-y-auto space-y-1.5 pr-1">
                        {sortedInstructions
                          .filter((inst) => {
                            const q = instructionSearch.trim().toLowerCase()
                            if (!q) return true
                            return (
                              inst.filename.toLowerCase().includes(q) ||
                              inst.title.toLowerCase().includes(q)
                            )
                          })
                          .map((inst) => {
                            const selected = draft.builder.instructions.includes(inst.id)
                            return (
                              <div
                                key={inst.id}
                                onClick={() =>
                                  updateBuilder((b) => ({
                                    ...b,
                                    instructions: toggleInList(b.instructions, inst.id)
                                  }))
                                }
                                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 cursor-pointer transition-colors ${
                                  selected
                                    ? 'border-indigo-500/45 bg-indigo-500/10'
                                    : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.14]'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`h-4 w-4 shrink-0 rounded flex items-center justify-center border ${
                                      selected
                                        ? 'bg-indigo-500 border-indigo-500 text-white'
                                        : 'border-slate-600'
                                    }`}
                                  >
                                    {selected && <CheckIcon size={11} />}
                                  </span>
                                  <LinkIcon size={12} className="text-sky-400 shrink-0" />
                                  <span className="text-xs font-medium text-slate-100 truncate">
                                    {inst.filename}
                                  </span>
                                </div>
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${
                                    inst.enabled
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : 'bg-sky-500/15 text-sky-300'
                                  }`}
                                >
                                  {inst.enabled ? 'Global' : 'Agent-only'}
                                </span>
                              </div>
                            )
                          })}
                        {sortedInstructions.length === 0 && (
                          <div className="rounded-lg border border-dashed border-white/[0.1] p-4 text-center text-[11px] text-slate-500">
                            No central instruction files yet.
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-white/[0.12] px-3 py-2 text-[11px] text-slate-400">
                        <span>Need another instruction file? Add it in Instructions first.</span>
                        <button
                          type="button"
                          onClick={onNavigateInstructions}
                          className="inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer shrink-0"
                        >
                          Open
                          <ArrowRightIcon size={11} />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {wizardStep === 4 && (
                  <div className="space-y-4">
                    {renderAttachedSummaryCards(false)}
                    <div className="pt-2 border-t border-white/[0.07]">
                      <div className="text-xs font-semibold text-slate-200 mb-2">
                        Per-Harness Translated Output Preview
                      </div>
                      {renderHarnessPreview()}
                    </div>
                  </div>
                )}

                {/* Wizard Footer */}
                <div className="flex items-center justify-between pt-3 border-t border-white/[0.07]">
                  <button
                    type="button"
                    disabled={wizardStep === 1}
                    onClick={() => setWizardStep((s) => (s > 1 ? ((s - 1) as WizardStep) : s))}
                    className="rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-35 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
                  >
                    Back
                  </button>

                  {wizardStep < 4 ? (
                    <button
                      type="button"
                      onClick={() => setWizardStep((s) => ((s + 1) as WizardStep))}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                    >
                      Next
                      <ArrowRightIcon size={13} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleCreateNew()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 px-4 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                    >
                      <CheckIcon size={13} />
                      {saving ? 'Creating…' : 'Create Agent'}
                    </button>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* Raw Markdown Editor Modal for existing agent */}
      {selectedAgent && rawModalContent !== null && (
        <MarkdownEditorModal
          title={selectedAgent.filename}
          value={rawModalContent}
          saving={saving}
          onChange={setRawModalContent}
          onClose={() => setRawModalContent(null)}
          onSave={async () => {
            setSaving(true)
            try {
              await onSaveAgent(selectedAgent.id, rawModalContent)
              setRawModalContent(null)
              await loadExistingAgent(selectedAgent.id)
            } finally {
              setSaving(false)
            }
          }}
        />
      )}
    </div>
  )
}
