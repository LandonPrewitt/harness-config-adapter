import React, { useCallback, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  EyeOff,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Plus,
  Puzzle,
  RefreshCw,
  Sparkles,
  Trash2,
  Wrench,
  X
} from 'lucide-react'
import type {
  CentralPluginSummary,
  ClonedPluginRepo,
  ConflictItem,
  DiscoveredHarnessAsset,
  PluginFormat,
  RepoUpdateCheckResult,
  SectionGroupsConfig
} from '@shared/ipc'
import { ViewDensityToggle, type ViewDensity } from './ViewDensityToggle'
import { CollapseExpandAllButton } from './CollapseExpandAllButton'
import { BuiltInBadge, HiddenDiscoveredDrawer } from './HiddenDiscoveredDrawer'
import {
  GroupedAssetSection,
  type GroupedSectionCollapseHandle,
  type GroupedSectionCollapseState
} from './GroupedAssetSection'
import {
  buildCollapsedAllByKeyMap,
  buildCollapsedAllInCollapsedMap,
  buildExpandedAllByKeyMap,
  buildExpandedAllInCollapsedMap,
  computeCollapseAllSummary,
  hasAnyExpandedByKey,
  hasAnyExpandedInCollapsedMap
} from '../utils/collapseState'

interface PluginsViewProps {
  centralPlugins: CentralPluginSummary[]
  disabledPlugins: CentralPluginSummary[]
  pluginRepos: ClonedPluginRepo[]
  discoveredPlugins: DiscoveredHarnessAsset[]
  conflicts: ConflictItem[]
  onOpenConflicts: () => void
  groupsConfig: SectionGroupsConfig
  onChangeGroups: (next: SectionGroupsConfig) => Promise<void>
  onFixPluginConfig: (pluginId: string) => Promise<void>
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  onTogglePluginEnabled: (pluginId: string, enabled: boolean) => Promise<void>
  onDeletePlugin: (pluginId: string) => Promise<void>
  onClonePluginRepo: (repoUrl: string) => Promise<void>
  onCheckPluginRepoUpdates: (slug: string) => Promise<RepoUpdateCheckResult>
  onPullPluginRepo: (slug: string) => Promise<void>
  onToggleRepoPlugin: (
    slug: string,
    relativePath: string,
    pluginName: string,
    enabled: boolean
  ) => Promise<void>
  onRemovePluginRepo: (slug: string) => Promise<void>
  onOpenPath: (targetPath: string) => Promise<void>
  onSetIgnored: (assetId: string, ignored: boolean) => Promise<void>
}

function formatBadgeTone(format: PluginFormat): string {
  switch (format) {
    case 'claude-code':
      return 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
    case 'antigravity':
      return 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/25'
    case 'gemini-cli':
      return 'bg-sky-500/15 text-sky-300 border border-sky-500/25'
    case 'opencode':
      return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
    default:
      return 'bg-slate-800 text-slate-300 border border-slate-700'
  }
}

function renderComponentBadges(plugin: {
  hasSkills: boolean
  skillCount: number
  hasAgents: boolean
  agentCount: number
  hasRules: boolean
  hasHooks: boolean
  hasMcp: boolean
  hasCodePlugin: boolean
}): React.ReactNode {
  const pills: Array<{ label: string; tone: string }> = []
  if (plugin.hasSkills) {
    pills.push({
      label: plugin.skillCount > 1 ? `${plugin.skillCount} skills` : 'skills',
      tone: 'bg-violet-500/15 text-violet-300 border border-violet-500/25'
    })
  }
  if (plugin.hasAgents) {
    pills.push({
      label: plugin.agentCount > 1 ? `${plugin.agentCount} agents` : 'agents',
      tone: 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/25'
    })
  }
  if (plugin.hasRules) {
    pills.push({
      label: 'rules',
      tone: 'bg-teal-500/15 text-teal-300 border border-teal-500/25'
    })
  }
  if (plugin.hasHooks) {
    pills.push({
      label: 'hooks',
      tone: 'bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/25'
    })
  }
  if (plugin.hasMcp) {
    pills.push({
      label: 'MCP',
      tone: 'bg-blue-500/15 text-blue-300 border border-blue-500/25'
    })
  }
  if (plugin.hasCodePlugin) {
    pills.push({
      label: 'JS/TS',
      tone: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
    })
  }

  return pills.map((p) => (
    <span key={p.label} className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${p.tone}`}>
      {p.label}
    </span>
  ))
}

function renderBundledContentsPanel(plugin: CentralPluginSummary): React.ReactNode {
  const c = plugin.contents
  const sections: Array<{
    key: string
    label: string
    tone: string
    items: Array<{ name: string; detail?: string }>
  }> = [
    { key: 'skills', label: 'Skills', tone: 'text-violet-300', items: c?.skills ?? [] },
    { key: 'agents', label: 'Agents', tone: 'text-cyan-300', items: c?.agents ?? [] },
    { key: 'rules', label: 'Rules & Instructions', tone: 'text-teal-300', items: c?.rules ?? [] },
    { key: 'hooks', label: 'Hooks', tone: 'text-fuchsia-300', items: c?.hooks ?? [] },
    { key: 'mcps', label: 'MCP Servers', tone: 'text-blue-300', items: c?.mcps ?? [] },
    { key: 'code', label: 'JS/TS Modules', tone: 'text-emerald-300', items: c?.codeModules ?? [] }
  ].filter((s) => s.items.length > 0)

  if (sections.length === 0) {
    return (
      <div className="px-4 py-3 text-xs text-slate-500 bg-[#0b0e14]/80 border-t border-slate-800/70">
        No bundled skills, agents, rules, hooks, MCP servers, or code modules detected inside this plugin.
      </div>
    )
  }

  return (
    <div className="px-4 py-3 bg-[#0b0e14]/80 border-t border-slate-800/70 grid grid-cols-1 md:grid-cols-2 gap-3">
      {sections.map((sec) => (
        <div
          key={sec.key}
          className="rounded-lg border border-slate-800/80 bg-[#0e121c] p-2.5 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[10px] font-semibold uppercase tracking-wider ${sec.tone}`}>
              {sec.label}
            </span>
            <span className="text-[10px] font-mono text-slate-500">{sec.items.length}</span>
          </div>
          <div className="space-y-1">
            {sec.items.map((item) => (
              <div key={item.name} className="text-xs flex flex-col">
                <span className="font-mono text-[11px] text-slate-100">{item.name}</span>
                {item.detail && (
                  <span className="text-[11px] text-slate-400 line-clamp-2">{item.detail}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export const PluginsView: React.FC<PluginsViewProps> = ({
  centralPlugins,
  disabledPlugins,
  pluginRepos,
  discoveredPlugins,
  conflicts,
  onOpenConflicts,
  groupsConfig,
  onChangeGroups,
  onFixPluginConfig,
  density,
  onDensityChange,
  onTogglePluginEnabled,
  onDeletePlugin,
  onClonePluginRepo,
  onCheckPluginRepoUpdates,
  onPullPluginRepo,
  onToggleRepoPlugin,
  onRemovePluginRepo,
  onOpenPath,
  onSetIgnored
}) => {
  const [subTab, setSubTab] = useState<'central' | 'repos' | 'discovered'>('central')
  const createGroupRef = useRef<(() => void) | null>(null)
  const collapseGroupsRef = useRef<GroupedSectionCollapseHandle | null>(null)
  const [groupsAnyExpanded, setGroupsAnyExpanded] = useState(false)
  const handleGroupsCollapseStateChange = useCallback(
    (state: GroupedSectionCollapseState) => {
      setGroupsAnyExpanded(state.anyExpanded)
    },
    []
  )
  const [repoUrl, setRepoUrl] = useState('')
  const [cloning, setCloning] = useState(false)
  const [repoStage, setRepoStage] = useState<
    Record<string, 'idle' | 'checking' | 'up-to-date' | 'updates-available' | 'pulling'>
  >({})
  const [collapsedRepos, setCollapsedRepos] = useState<Record<string, boolean>>({})
  const [expandedPlugins, setExpandedPlugins] = useState<Record<string, boolean>>({})
  const [fixingPluginId, setFixingPluginId] = useState<string | null>(null)

  const togglePluginExpanded = (pluginId: string): void => {
    setExpandedPlugins((prev) => ({ ...prev, [pluginId]: !prev[pluginId] }))
  }

  const handleFixPlugin = async (pluginId: string): Promise<void> => {
    setFixingPluginId(pluginId)
    try {
      await onFixPluginConfig(pluginId)
    } finally {
      setFixingPluginId(null)
    }
  }

  const allCentralPlugins = [
    ...centralPlugins.map((p) => ({ ...p, enabled: true })),
    ...disabledPlugins.map((p) => ({ ...p, enabled: false }))
  ].sort(
    (a, b) =>
      a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' }) ||
      a.id.localeCompare(b.id)
  )

  const allPluginIds = allCentralPlugins.map((p) => p.id)
  const repoSlugs = pluginRepos.map((r) => r.slug)
  const collapseSummary =
    subTab === 'central' && allCentralPlugins.length > 0
      ? computeCollapseAllSummary([
          { count: groupsConfig.groups.length, anyExpanded: groupsAnyExpanded },
          {
            count: allPluginIds.length,
            anyExpanded: hasAnyExpandedByKey(allPluginIds, expandedPlugins)
          }
        ])
      : subTab === 'repos'
        ? computeCollapseAllSummary([
            {
              count: repoSlugs.length,
              anyExpanded: hasAnyExpandedInCollapsedMap(repoSlugs, collapsedRepos)
            }
          ])
        : { hasCollapsible: false, anyExpanded: false }

  const handleToggleCollapseAll = (): void => {
    if (subTab === 'central') {
      if (collapseSummary.anyExpanded) {
        collapseGroupsRef.current?.collapseAll()
        setExpandedPlugins(buildCollapsedAllByKeyMap())
      } else {
        collapseGroupsRef.current?.expandAll()
        setExpandedPlugins(buildExpandedAllByKeyMap(allPluginIds))
      }
    } else if (subTab === 'repos') {
      if (collapseSummary.anyExpanded) {
        setCollapsedRepos(buildCollapsedAllInCollapsedMap(repoSlugs))
      } else {
        setCollapsedRepos(buildExpandedAllInCollapsedMap())
      }
    }
  }

  const conflictsByPluginId = new Map<string, ConflictItem[]>()
  for (const conflict of conflicts) {
    const key = conflict.assetId.toLowerCase()
    const list = conflictsByPluginId.get(key) ?? []
    list.push(conflict)
    conflictsByPluginId.set(key, list)
  }

  const sortedDiscovered = discoveredPlugins
    .slice()
    .sort((a, b) =>
      a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' })
    )
  const visibleDiscovered = sortedDiscovered.filter((p) => !p.ignored && !p.isBuiltIn)
  const hiddenDiscovered = sortedDiscovered.filter((p) => p.ignored || p.isBuiltIn)

  const handleClone = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!repoUrl.trim()) return
    setCloning(true)
    try {
      await onClonePluginRepo(repoUrl.trim())
      setRepoUrl('')
    } finally {
      setCloning(false)
    }
  }

  const handleCheckOrPull = async (slug: string): Promise<void> => {
    const current = repoStage[slug] ?? 'idle'
    if (current === 'updates-available') {
      setRepoStage((prev) => ({ ...prev, [slug]: 'pulling' }))
      try {
        await onPullPluginRepo(slug)
        setRepoStage((prev) => ({ ...prev, [slug]: 'up-to-date' }))
      } catch {
        setRepoStage((prev) => ({ ...prev, [slug]: 'updates-available' }))
      }
      return
    }

    setRepoStage((prev) => ({ ...prev, [slug]: 'checking' }))
    try {
      const check = await onCheckPluginRepoUpdates(slug)
      setRepoStage((prev) => ({
        ...prev,
        [slug]: check.hasUpdates ? 'updates-available' : 'up-to-date'
      }))
    } catch {
      setRepoStage((prev) => ({ ...prev, [slug]: 'idle' }))
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Plugins</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Clone plugin repos, toggle plugins centrally, and automatically adapt manifests across
            Claude Code, Antigravity, Gemini CLI, OpenCode, and more.
          </p>
        </div>
        {subTab === 'central' && (
          <button
            type="button"
            onClick={() => createGroupRef.current?.()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5 text-indigo-400" />
            New Group
          </button>
        )}
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSubTab('central')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              subTab === 'central'
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
            }`}
          >
            <Puzzle className="w-3.5 h-3.5" />
            Central Plugins ({centralPlugins.length}/{allCentralPlugins.length})
          </button>
          <button
            onClick={() => setSubTab('repos')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              subTab === 'repos'
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
            }`}
          >
            <FolderGit2 className="w-3.5 h-3.5" />
            Cloned Plugin Repos ({pluginRepos.length})
          </button>
          <button
            onClick={() => setSubTab('discovered')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              subTab === 'discovered'
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Found in Harnesses ({visibleDiscovered.length})
          </button>
        </div>
        <div className="flex items-center gap-2">
          {collapseSummary.hasCollapsible && (
            <CollapseExpandAllButton
              anyExpanded={collapseSummary.anyExpanded}
              onToggle={handleToggleCollapseAll}
            />
          )}
          <ViewDensityToggle value={density} onChange={onDensityChange} />
        </div>
      </div>

      {subTab === 'central' ? (
        <div className="space-y-4">
          {allCentralPlugins.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-3">
              <Puzzle className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-200">No central plugins yet</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Switch to{' '}
                <button
                  onClick={() => setSubTab('repos')}
                  className="text-indigo-400 hover:underline cursor-pointer"
                >
                  Cloned Plugin Repos
                </button>{' '}
                to shallow-clone a Git plugin repo and add plugins to your central library, or drop
                a plugin folder into <span className="font-mono text-slate-300">~/.agents/plugins/</span>.
              </p>
            </div>
          ) : (
            <GroupedAssetSection
              section="plugins"
              items={allCentralPlugins}
              getItemId={(plugin) => plugin.id}
              config={groupsConfig}
              density={density}
              normalLayout="grid"
              onChangeConfig={onChangeGroups}
              createTriggerRef={createGroupRef}
              collapseControlRef={collapseGroupsRef}
              onGroupsCollapseStateChange={handleGroupsCollapseStateChange}
              renderItem={(plugin, { moveControl, dragProps }) => {
                const pluginConflicts = conflictsByPluginId.get(plugin.id.toLowerCase()) ?? []
                const needsConfig = (plugin.harnessStates ?? []).filter(
                  (h) => h.status === 'needs-setup' || h.status === 'outdated'
                )
                const isExpanded = Boolean(expandedPlugins[plugin.id])
                if (density === 'compact') {
                  return (
                    <div
                      {...dragProps}
                      className={plugin.enabled ? '' : 'opacity-65 hover:opacity-95'}
                    >
                      <div
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest('button')) return
                          togglePluginExpanded(plugin.id)
                        }}
                        className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-slate-900/40 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          )}
                          <Puzzle className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                          <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                            {plugin.displayName}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${formatBadgeTone(plugin.format)}`}
                          >
                            {plugin.format}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${
                              !plugin.enabled
                                ? 'bg-slate-800 text-slate-400'
                                : plugin.origin === 'repo'
                                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/25'
                                  : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {!plugin.enabled
                              ? 'disabled'
                              : plugin.origin === 'repo'
                                ? plugin.repoSlug
                                : 'local'}
                          </span>
                          <div className="hidden md:flex items-center gap-1 shrink-0">
                            {renderComponentBadges(plugin)}
                          </div>
                          {pluginConflicts.length > 0 && (
                            <button
                              type="button"
                              onClick={onOpenConflicts}
                              title={`Conflict in ${pluginConflicts.map((c) => c.harnessName).join(', ')}`}
                              className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 shrink-0 cursor-pointer"
                            >
                              <AlertTriangle className="w-2.5 h-2.5" />
                              {pluginConflicts.length === 1
                                ? `Conflict (${pluginConflicts[0].harnessName})`
                                : `${pluginConflicts.length} conflicts`}
                            </button>
                          )}
                          {plugin.enabled && needsConfig.length > 0 && (
                            <button
                              type="button"
                              disabled={fixingPluginId === plugin.id}
                              onClick={() => void handleFixPlugin(plugin.id)}
                              title={needsConfig.map((h) => `${h.harnessName}: ${h.reason}`).join('\n')}
                              className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-200 border border-indigo-400/40 shrink-0 cursor-pointer disabled:opacity-50"
                            >
                              <Wrench className="w-2.5 h-2.5" />
                              {fixingPluginId === plugin.id
                                ? 'Configuring...'
                                : needsConfig.length === 1
                                  ? `Fix ${needsConfig[0].harnessName}`
                                  : `Fix ${needsConfig.length} harnesses`}
                            </button>
                          )}
                          {plugin.description && (
                            <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                              — {plugin.description}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {moveControl}
                          <button
                            onClick={() => void onOpenPath(plugin.pluginPath)}
                            title="Open plugin folder"
                            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => void onDeletePlugin(plugin.id)}
                            title={
                              plugin.origin === 'repo'
                                ? 'Unlink from central plugins'
                                : 'Delete plugin'
                            }
                            className="p-1 rounded hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={plugin.enabled}
                            onClick={() => void onTogglePluginEnabled(plugin.id, !plugin.enabled)}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ml-1 ${
                              plugin.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                plugin.enabled ? 'translate-x-4.5' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                      {isExpanded && renderBundledContentsPanel(plugin)}
                    </div>
                  )
                }

                return (
                  <div
                    {...dragProps}
                    className={`rounded-xl border ${
                      density === 'expanded' ? 'p-5' : 'p-4'
                    } flex flex-col justify-between gap-3 transition-all ${
                      plugin.enabled
                        ? 'border-slate-800 bg-[#0e121c] hover:border-slate-700'
                        : 'border-slate-800/60 bg-[#0b0e14] opacity-65 hover:opacity-90'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <Puzzle className="w-4 h-4 text-indigo-400 shrink-0" />
                          <span className="text-sm font-semibold text-white truncate">
                            {plugin.displayName}
                          </span>
                          {plugin.version && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                              v{plugin.version}
                            </span>
                          )}
                          <span
                            className={`text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0 ${formatBadgeTone(plugin.format)}`}
                          >
                            {plugin.format}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                              !plugin.enabled
                                ? 'bg-slate-800 text-slate-400'
                                : plugin.origin === 'repo'
                                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/25'
                                  : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {!plugin.enabled
                              ? 'disabled'
                              : plugin.origin === 'repo'
                                ? `repo: ${plugin.repoSlug}`
                                : 'local'}
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={plugin.enabled}
                          title={
                            plugin.enabled
                              ? 'Disable plugin across all harnesses'
                              : 'Enable plugin'
                          }
                          onClick={() => void onTogglePluginEnabled(plugin.id, !plugin.enabled)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                            plugin.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                              plugin.enabled ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {renderComponentBadges(plugin)}
                        {pluginConflicts.length > 0 && (
                          <button
                            type="button"
                            onClick={onOpenConflicts}
                            title={`Conflict in ${pluginConflicts.map((c) => c.harnessName).join(', ')} — click to resolve`}
                            className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 shrink-0 cursor-pointer"
                          >
                            <AlertTriangle className="w-2.5 h-2.5" />
                            {pluginConflicts.length === 1
                              ? `Conflict (${pluginConflicts[0].harnessName})`
                              : `${pluginConflicts.length} conflicts`}
                          </button>
                        )}
                      </div>

                      <p
                        className={`text-xs text-slate-400 ${
                          density === 'expanded' ? '' : 'line-clamp-2'
                        }`}
                      >
                        {plugin.description || 'No description in plugin manifest.'}
                      </p>

                      {plugin.enabled && plugin.harnessStates && plugin.harnessStates.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {plugin.harnessStates.map((hs) => (
                            <span
                              key={hs.harnessId}
                              title={hs.reason}
                              className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                                hs.status === 'configured'
                                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                                  : hs.status === 'needs-setup' || hs.status === 'outdated'
                                    ? 'bg-amber-500/15 text-amber-200 border-amber-500/35'
                                    : hs.status === 'conflict'
                                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                                      : 'bg-slate-800/80 text-slate-400 border-slate-700'
                              }`}
                            >
                              {hs.status === 'configured' && <Check className="w-2.5 h-2.5" />}
                              {(hs.status === 'needs-setup' || hs.status === 'outdated' || hs.status === 'conflict') && (
                                <AlertTriangle className="w-2.5 h-2.5" />
                              )}
                              {hs.harnessName}
                              {hs.status === 'needs-setup'
                                ? ' · Not configured'
                                : hs.status === 'outdated'
                                  ? ' · Needs update'
                                  : hs.status === 'conflict'
                                    ? ' · Conflict'
                                    : hs.status === 'unsupported'
                                      ? ' · Skipped'
                                      : ''}
                            </span>
                          ))}
                          {plugin.harnessStates.some(
                            (hs) => hs.status === 'needs-setup' || hs.status === 'outdated'
                          ) && (
                            <button
                              type="button"
                              disabled={fixingPluginId === plugin.id}
                              onClick={() => void handleFixPlugin(plugin.id)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Wrench className="w-2.5 h-2.5" />
                              {fixingPluginId === plugin.id ? 'Fixing...' : 'Fix & Configure'}
                            </button>
                          )}
                        </div>
                      )}

                      {density === 'expanded' && (
                        <div className="text-[11px] font-mono text-slate-500 break-all">
                          {plugin.pluginPath}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => togglePluginExpanded(plugin.id)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-300/90 hover:text-indigo-200 cursor-pointer pt-1"
                      >
                        {expandedPlugins[plugin.id] ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        {expandedPlugins[plugin.id] ? 'Hide bundled contents' : 'View bundled contents'}
                      </button>

                      {expandedPlugins[plugin.id] && (
                        <div className="-mx-4 mt-2">{renderBundledContentsPanel(plugin)}</div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-800/70">
                      <span className="text-[11px] font-mono text-slate-500 truncate">
                        {plugin.id}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {moveControl}
                        <button
                          onClick={() => void onOpenPath(plugin.pluginPath)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          Open
                        </button>
                        <button
                          onClick={() => void onDeletePlugin(plugin.id)}
                          title={
                            plugin.origin === 'repo'
                              ? 'Unlink from central plugins'
                              : 'Delete plugin'
                          }
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              }}
            />
          )}
        </div>
      ) : subTab === 'repos' ? (
        <div className="space-y-4">
          {/* Clone bar */}
          <form
            onSubmit={(e) => void handleClone(e)}
            className="rounded-xl border border-slate-800 bg-[#0e121c] p-4 flex flex-wrap items-center gap-2.5"
          >
            <input
              type="text"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/claude-plugins.git (or SSH git@...)"
              className="flex-1 min-w-[260px] rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={cloning || !repoUrl.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white transition-colors cursor-pointer"
            >
              {cloning ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Cloning...
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  Shallow Clone Plugin Repo
                </>
              )}
            </button>
          </form>

          {/* Cloned plugin repos list */}
          {pluginRepos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
              <FolderGit2 className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-200">
                No cloned plugin repositories yet
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Paste any Git URL above. We shallow-clone it into{' '}
                <span className="font-mono text-slate-300">.plugin-sources/</span>, auto-discover
                Claude Code, Antigravity, Gemini CLI, and OpenCode plugins, and let you toggle
                individual plugins into Central Plugins.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {pluginRepos.map((repo) => {
                const isCollapsed = Boolean(collapsedRepos[repo.slug])
                const enabledInRepo = repo.plugins.filter((p) => p.enabled).length
                const stage = repoStage[repo.slug] ?? 'idle'
                const busy = stage === 'checking' || stage === 'pulling'
                const hasUpdates = stage === 'updates-available'
                const upToDate = stage === 'up-to-date'

                return (
                  <div
                    key={repo.slug}
                    className="rounded-xl border border-slate-800 bg-[#0e121c] overflow-hidden"
                  >
                    <div
                      className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#111622] ${
                        isCollapsed ? '' : 'border-b border-slate-800/80'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedRepos((prev) => ({ ...prev, [repo.slug]: !prev[repo.slug] }))
                        }
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                      >
                        <span className="text-slate-400 group-hover:text-slate-200 shrink-0">
                          {isCollapsed ? (
                            <ChevronRight className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-white">{repo.slug}</span>
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                              {repo.branch} @ {repo.commitShort || 'HEAD'}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                              {enabledInRepo}/{repo.plugins.length} in central
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                            {repo.remoteUrl}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => void handleCheckOrPull(repo.slug)}
                          disabled={busy}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                            hasUpdates
                              ? 'bg-indigo-500 hover:bg-indigo-400 text-white border-indigo-400 shadow-sm shadow-indigo-500/20'
                              : upToDate
                                ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/25'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                          }`}
                        >
                          {hasUpdates ? (
                            <Download className="w-3.5 h-3.5" />
                          ) : upToDate ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                          )}
                          {stage === 'checking'
                            ? 'Checking...'
                            : stage === 'pulling'
                              ? 'Downloading...'
                              : hasUpdates
                                ? 'Download Updates'
                                : upToDate
                                  ? 'Up to Date'
                                  : 'Check for Updates'}
                        </button>
                        <button
                          onClick={() => void onRemovePluginRepo(repo.slug)}
                          title="Remove cloned plugin repo"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="p-4">
                        {repo.plugins.length === 0 ? (
                          <div className="text-xs text-slate-500">
                            No plugin manifests (<span className="font-mono">plugin.json</span>,{' '}
                            <span className="font-mono">.claude-plugin/plugin.json</span>,{' '}
                            <span className="font-mono">gemini-extension.json</span>, or OpenCode
                            plugin entries) discovered in this repository.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="text-[11px] text-slate-400 pb-1">
                              Choose which plugins from this repo to add to your{' '}
                              <span className="text-slate-200 font-medium">Central Plugins</span>{' '}
                              (and adapt/sync to your harnesses):
                            </div>
                            {repo.plugins.map((plugin) => (
                              <div
                                key={`${repo.slug}:${plugin.relativePath}`}
                                className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                                  plugin.enabled
                                    ? 'border-emerald-500/25 bg-emerald-950/15'
                                    : 'border-slate-800/80 bg-[#0b0e14] hover:border-slate-700'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-medium text-slate-100 whitespace-nowrap shrink-0">
                                      {plugin.displayName}
                                    </span>
                                    <span
                                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full shrink-0 ${formatBadgeTone(plugin.format)}`}
                                    >
                                      {plugin.format}
                                    </span>
                                    {renderComponentBadges(plugin)}
                                    <span className="text-[10px] font-mono text-slate-500 truncate">
                                      {plugin.relativePath}
                                    </span>
                                  </div>
                                  {plugin.description && (
                                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                      {plugin.description}
                                    </p>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onToggleRepoPlugin(
                                      repo.slug,
                                      plugin.relativePath,
                                      plugin.pluginName,
                                      !plugin.enabled
                                    )
                                  }
                                  title={
                                    plugin.enabled
                                      ? 'Remove from Central Plugins and clean up synced harness copies'
                                      : 'Add to Central Plugins and sync to enabled harnesses'
                                  }
                                  className={`group inline-flex items-center justify-center gap-1.5 min-w-[118px] px-3 py-1.5 rounded-lg text-[11px] font-medium shrink-0 transition-colors cursor-pointer ${
                                    plugin.enabled
                                      ? 'bg-emerald-500/15 hover:bg-rose-500/20 text-emerald-300 hover:text-rose-200 border border-emerald-500/30 hover:border-rose-500/35'
                                      : 'bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 border border-indigo-500/30'
                                  }`}
                                >
                                  {plugin.enabled ? (
                                    <>
                                      <span className="inline-flex items-center gap-1.5 group-hover:hidden">
                                        <Check className="w-3.5 h-3.5" />
                                        In Central
                                      </span>
                                      <span className="hidden group-hover:inline-flex items-center gap-1.5">
                                        <X className="w-3.5 h-3.5" />
                                        Remove
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="w-3.5 h-3.5" />
                                      Add to Central
                                    </>
                                  )}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {visibleDiscovered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
              <Puzzle className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-200">
                {hiddenDiscovered.length > 0
                  ? 'All discovered plugin folders are built-in or hidden'
                  : 'No unmanaged harness plugins detected'}
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {hiddenDiscovered.length > 0
                  ? 'Expand Hidden & Built-in below if you want to inspect or restore them.'
                  : 'Unmanaged plugin folders found in your detected harnesses will appear here automatically.'}
              </p>
            </div>
          ) : density === 'compact' ? (
            <div className="rounded-xl border border-slate-800 bg-[#0e121c] divide-y divide-slate-800/70 overflow-hidden">
              {visibleDiscovered.map((asset) => (
                <div
                  key={asset.id}
                  className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-slate-900/40 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Puzzle className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                      {asset.displayName}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 shrink-0">
                      {asset.harnessName}
                    </span>
                    <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                      — {asset.description}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => void onSetIgnored(asset.id, true)}
                      title="Ignore (keep local in harness)"
                      className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => void onOpenPath(asset.sourcePath)}
                      title="Open in Explorer"
                      className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className={density === 'expanded' ? 'space-y-3.5' : 'space-y-3'}>
              {visibleDiscovered.map((asset) => (
                <div
                  key={asset.id}
                  className={`rounded-xl border border-slate-800 bg-[#0e121c] ${
                    density === 'expanded' ? 'p-5' : 'p-4'
                  } flex flex-wrap items-center justify-between gap-4 hover:border-slate-700 transition-colors`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Puzzle className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span className="text-sm font-semibold text-white">{asset.displayName}</span>
                      {asset.isBuiltIn ? (
                        <BuiltInBadge harnessName={asset.harnessName} />
                      ) : (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                          {asset.harnessName}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400">{asset.description}</p>
                    <div
                      className={`text-[11px] font-mono text-slate-500 ${
                        density === 'expanded' ? 'break-all' : 'truncate'
                      }`}
                    >
                      {asset.sourcePath}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => void onSetIgnored(asset.id, true)}
                      title="Ignore (keep local in harness)"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      Ignore
                    </button>
                    <button
                      onClick={() => void onOpenPath(asset.sourcePath)}
                      title="Open in Explorer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Open Folder
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <HiddenDiscoveredDrawer
            items={hiddenDiscovered}
            onRestore={(id) => onSetIgnored(id, false)}
            onOpenPath={onOpenPath}
          />
        </div>
      )}
    </div>
  )
}
