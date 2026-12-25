import { compareNames } from '../utils/compareNames'
import { LocationLink } from './ui/LocationLink'
import { ConfigOriginBadge } from './ui/ConfigOriginBadge'
import { CompatibilityNotes } from './CompatibilityNotes'
import React, { useRef, useState } from 'react'
import { motion } from 'motion/react'
import { redactGitRemoteCredentials } from '@shared/gitUrl'
import {
  AlertTriangleIcon,
  CheckIcon,
  ChevronRightIcon,
  DownloadIcon,
  EyeOffIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GitBranchIcon,
  PuzzleIcon,
  RefreshCwIcon,
  SparklesIcon,
  TrashIcon,
  WandIcon
} from './icons/AnimatedIcons'
import {
  BuiltInAssetBadge,
  BuiltInAssetNotice,
  Collapsible,
  CopyUrlButton,
  FadeSlide,
  HideAllBuiltInButton,
  IconButton,
  InlineSyncIndicator,
  PasteUrlButton,
  RepoItemToggleButton,
  RepoUrlLink,
  TabularActions,
  TabularActiveCell,
  TabularHeaderBar,
  TabularOriginCell,
  TabularRow,
  Tooltip,
  configRowIconClass,
  tabularSubTabClass,
  useConfirmDelete,
  type TabularColumn
} from './ui'
import type {
  AppearanceStyle,
  CentralPluginSummary,
  ClonedPluginRepo,
  ConflictItem,
  DiscoveredHarnessAsset,
  PluginFormat,
  RepoUpdateCheckResult,
  SectionGroupsConfig
} from '@shared/ipc'
import { ViewDensityToggle, type ViewDensity } from './ViewDensityToggle'
import {
  StatusFilterToggle,
  filterByEnabledStatus,
  type EnabledStatusFilter
} from './StatusFilterToggle'
import { CollapseExpandAllButton } from './CollapseExpandAllButton'
import { HiddenDiscoveredDrawer } from './HiddenDiscoveredDrawer'
import { DeleteDiscoveredButton } from './DeleteDiscoveredAsset'
import {
  GroupedAssetSection,
  type GroupedSectionCollapseHandle
} from './GroupedAssetSection'
import {
  buildCollapsedAllByKeyMap,
  buildExpandedAllByKeyMap,
  hasAnyCollapsible
} from '../utils/collapseState'

const PLUGINS_TABULAR_COLUMNS: readonly TabularColumn[] = [
  { key: 'name', label: 'Plugin / Group', width: 'minmax(0, 1fr)' },
  { key: 'origin', label: 'Origin', width: '140px' },
  { key: 'harnesses', label: 'Harnesses', width: '124px' },
  { key: 'actions', label: 'Actions', width: '132px', align: 'right' },
  { key: 'active', label: 'Active', width: '64px', align: 'right' }
]

interface PluginsViewProps {
  openDiscovered?: boolean
  centralPlugins: CentralPluginSummary[]
  disabledPlugins: CentralPluginSummary[]
  syncingIds?: ReadonlySet<string>
  pluginRepos: ClonedPluginRepo[]
  discoveredPlugins: DiscoveredHarnessAsset[]
  conflicts: ConflictItem[]
  onOpenConflicts: () => void
  groupsConfig: SectionGroupsConfig
  onChangeGroups: (next: SectionGroupsConfig) => Promise<void>
  onFixPluginConfig: (pluginId: string) => Promise<void>
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  appearanceStyle?: AppearanceStyle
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
  onSetIgnoredBatch?: (assetIds: string[], ignored: boolean) => Promise<void>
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
    { key: 'rules', label: 'Rules', tone: 'text-teal-300', items: c?.rules ?? [] },
    { key: 'hooks', label: 'Hooks', tone: 'text-fuchsia-300', items: c?.hooks ?? [] },
    { key: 'mcps', label: 'MCPs', tone: 'text-blue-300', items: c?.mcps ?? [] },
    { key: 'code', label: 'JS/TS', tone: 'text-emerald-300', items: c?.codeModules ?? [] }
  ].filter((s) => s.items.length > 0)

  if (sections.length === 0) {
    return (
      <div className="px-4 py-3 text-xs text-slate-500 bg-[#0b0e14]/80 border-t border-slate-800/70">
        No bundled contents detected.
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
  syncingIds,
  pluginRepos,
  openDiscovered,
  discoveredPlugins,
  conflicts,
  onOpenConflicts,
  groupsConfig,
  onChangeGroups,
  onFixPluginConfig,
  density,
  onDensityChange,
  appearanceStyle = 'classic',
  onTogglePluginEnabled,
  onDeletePlugin,
  onClonePluginRepo,
  onCheckPluginRepoUpdates,
  onPullPluginRepo,
  onToggleRepoPlugin,
  onRemovePluginRepo,
  onOpenPath,
  onSetIgnored,
  onSetIgnoredBatch
}) => {
  const confirmDelete = useConfirmDelete()
  const requestDeletePlugin = (
    plugin: CentralPluginSummary,
    trigger: HTMLButtonElement
  ): void => {
    const isRepo = plugin.origin === 'repo'
    confirmDelete(
      {
        title: isRepo ? 'Unlink plugin?' : 'Delete plugin?',
        description: isRepo ? (
          <>
            Remove <strong>{plugin.displayName}</strong> from your central plugins. It will remain
            in{' '}
            {plugin.repoSlug ? (
              <>
                the <strong>{plugin.repoSlug}</strong> repository
              </>
            ) : (
              'its cloned repository'
            )}
            .
          </>
        ) : (
          <>
            Permanently delete plugin <strong>{plugin.displayName}</strong> from your central
            plugins folder.
          </>
        ),
        confirmLabel: isRepo ? 'Unlink' : 'Delete',
        errorMessage: 'Failed to remove plugin',
        onConfirm: () => onDeletePlugin(plugin.id)
      },
      trigger
    )
  }

  const requestRemovePluginRepo = (repo: ClonedPluginRepo, trigger: HTMLButtonElement): void => {
    confirmDelete(
      {
        title: 'Remove cloned repository?',
        description: (
          <>
            Remove cloned plugin repository <strong>{repo.slug}</strong> and unlink its plugins
            from your central folder.
          </>
        ),
        confirmLabel: 'Remove',
        errorMessage: 'Failed to remove plugin repo',
        onConfirm: () => onRemovePluginRepo(repo.slug)
      },
      trigger
    )
  }

  const [subTab, setSubTab] = useState<'central' | 'repos' | 'discovered'>(
    openDiscovered ? 'discovered' : 'central'
  )
  const [statusFilter, setStatusFilter] = useState<EnabledStatusFilter>('all')
  const createGroupRef = useRef<(() => void) | null>(null)
  const collapseGroupsRef = useRef<GroupedSectionCollapseHandle | null>(null)
  const [repoUrl, setRepoUrl] = useState('')
  const [cloning, setCloning] = useState(false)
  const [repoStage, setRepoStage] = useState<
    Record<string, 'idle' | 'checking' | 'up-to-date' | 'updates-available' | 'pulling'>
  >({})
  const [expandedRepos, setExpandedRepos] = useState<Record<string, boolean>>({})
  const [expandedPlugins, setExpandedPlugins] = useState<Record<string, boolean>>({})
  const [fixingPluginId, setFixingPluginId] = useState<string | null>(null)
  const [hidingAllBuiltIn, setHidingAllBuiltIn] = useState(false)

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
      compareNames(a.displayName, b.displayName) ||
      a.id.localeCompare(b.id)
  )

  const filteredCentralPlugins = filterByEnabledStatus(
    allCentralPlugins,
    statusFilter,
    (plugin) => plugin.enabled
  )
  const remoteByRepoSlug = new Map(
    pluginRepos.map((repo) => [repo.slug, redactGitRemoteCredentials(repo.remoteUrl)])
  )
  const statusCounts = {
    all: allCentralPlugins.length,
    enabled: centralPlugins.length,
    disabled: disabledPlugins.length
  }

  const allPluginIds = allCentralPlugins.map((p) => p.id)
  const repoSlugs = pluginRepos.map((r) => r.slug)
  const hasCollapsible =
    subTab === 'central' && allCentralPlugins.length > 0
      ? hasAnyCollapsible([groupsConfig.groups.length, allPluginIds.length])
      : subTab === 'repos'
        ? hasAnyCollapsible([repoSlugs.length])
        : false

  const handleExpandAll = (): void => {
    if (subTab === 'central') {
      collapseGroupsRef.current?.expandAll()
      setExpandedPlugins(buildExpandedAllByKeyMap(allPluginIds))
    } else if (subTab === 'repos') {
      setExpandedRepos(buildExpandedAllByKeyMap(repoSlugs))
    }
  }

  const handleCollapseAll = (): void => {
    if (subTab === 'central') {
      collapseGroupsRef.current?.collapseAll()
      setExpandedPlugins(buildCollapsedAllByKeyMap())
    } else if (subTab === 'repos') {
      setExpandedRepos(buildCollapsedAllByKeyMap())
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
      compareNames(a.displayName, b.displayName)
    )
  const visibleDiscovered = sortedDiscovered.filter((p) => !p.ignored)
  const hiddenDiscovered = sortedDiscovered.filter((p) => p.ignored)
  const builtInVisible = visibleDiscovered.filter((p) => p.isBuiltIn)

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

  const isTabular = appearanceStyle === 'tabular'

  const renderTabularBundledContents = (plugin: CentralPluginSummary): React.ReactNode => {
    const c = plugin.contents
    const sections = [
      { key: 'skills', label: 'Skills', tone: 'text-violet-300', items: c?.skills ?? [] },
      { key: 'agents', label: 'Agents', tone: 'text-cyan-300', items: c?.agents ?? [] },
      { key: 'rules', label: 'Rules', tone: 'text-teal-300', items: c?.rules ?? [] },
      { key: 'hooks', label: 'Hooks', tone: 'text-fuchsia-300', items: c?.hooks ?? [] },
      { key: 'mcps', label: 'MCPs', tone: 'text-blue-300', items: c?.mcps ?? [] },
      { key: 'code', label: 'JS/TS', tone: 'text-emerald-300', items: c?.codeModules ?? [] }
    ].filter((s) => s.items.length > 0)

    if (sections.length === 0) {
      return <div className="text-[11px] text-slate-500">No bundled contents detected.</div>
    }

    return (
      <div className="space-y-2">
        {sections.map((sec) => (
          <div key={sec.key} className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.06em]">
              <span className={sec.tone}>{sec.label}</span>
              <span className="font-mono text-slate-500 tabular-nums">{sec.items.length}</span>
            </div>
            <div className="space-y-0.5">
              {sec.items.map((item) => (
                <div
                  key={item.name}
                  className="flex items-baseline justify-between gap-3 rounded-[5px] px-2 py-0.5 hover:bg-white/[0.04]"
                >
                  <span className="font-mono text-[11px] text-slate-200 shrink-0">{item.name}</span>
                  {item.detail && (
                    <span className="text-[10.5px] text-slate-500 truncate min-w-0">
                      {item.detail}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className={isTabular ? 'space-y-4' : 'space-y-5'}>
      {isTabular ? (
        <TabularHeaderBar
          title="Plugins"
          leftExtra={
            <div className="flex items-center gap-1 ml-1">
              <button
                type="button"
                onClick={() => setSubTab('central')}
                className={tabularSubTabClass(subTab === 'central')}
              >
                <PuzzleIcon size={13} />
                Central ({centralPlugins.length}/{allCentralPlugins.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('repos')}
                className={tabularSubTabClass(subTab === 'repos')}
              >
                <GitBranchIcon size={13} />
                Repos ({pluginRepos.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('discovered')}
                className={tabularSubTabClass(subTab === 'discovered')}
              >
                <SparklesIcon size={13} />
                Found ({visibleDiscovered.length})
              </button>
            </div>
          }
          controls={
            <>
              {subTab === 'central' && (
                <StatusFilterToggle
                  value={statusFilter}
                  onChange={setStatusFilter}
                  counts={statusCounts}
                />
              )}
              {hasCollapsible && (
                <CollapseExpandAllButton
                  onExpandAll={handleExpandAll}
                  onCollapseAll={handleCollapseAll}
                />
              )}
              <ViewDensityToggle value={density} onChange={onDensityChange} />
            </>
          }
          actions={
            subTab === 'central' ? (
              <IconButton
                variant="subtle"
                size="sm"
                tooltip="New group"
                onClick={() => createGroupRef.current?.()}
              >
                <FolderPlusIcon size={15} className="text-indigo-400" />
              </IconButton>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-semibold text-white">Plugins</h1>
            {subTab === 'central' && (
              <IconButton
                variant="subtle"
                size="md"
                tooltip="New group"
                onClick={() => createGroupRef.current?.()}
              >
                <FolderPlusIcon size={15} className="text-indigo-400" />
              </IconButton>
            )}
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSubTab('central')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  subTab === 'central'
                    ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <PuzzleIcon size={14} />
                Central ({centralPlugins.length}/{allCentralPlugins.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('repos')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  subTab === 'repos'
                    ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <GitBranchIcon size={14} />
                Repos ({pluginRepos.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('discovered')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  subTab === 'discovered'
                    ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
                }`}
              >
                <SparklesIcon size={14} />
                Found ({visibleDiscovered.length})
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {subTab === 'central' && (
                <StatusFilterToggle
                  value={statusFilter}
                  onChange={setStatusFilter}
                  counts={statusCounts}
                />
              )}
              {hasCollapsible && (
                <CollapseExpandAllButton
                  onExpandAll={handleExpandAll}
                  onCollapseAll={handleCollapseAll}
                />
              )}
              <ViewDensityToggle value={density} onChange={onDensityChange} />
            </div>
          </div>
        </>
      )}

      {subTab === 'central' ? (
        <FadeSlide key="central" direction="up" distance={4} duration={0.11} className="space-y-4">
            {allCentralPlugins.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2.5">
                <PuzzleIcon size={32} className="text-slate-600 mx-auto" />
                <div className="text-sm font-medium text-slate-300">No central plugins yet</div>
                <button
                  type="button"
                  onClick={() => setSubTab('repos')}
                  className="text-xs text-indigo-400 hover:text-indigo-300 hover:underline cursor-pointer"
                >
                  Clone a plugin repo
                </button>
              </div>
            ) : filteredCentralPlugins.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-8 text-center text-xs text-slate-400">
                No {statusFilter} plugins.
              </div>
            ) : (
              <GroupedAssetSection
                section="plugins"
                items={filteredCentralPlugins}
                getItemId={(plugin) => plugin.id}
                getSearchText={(item) => [item.displayName, item.description, item.repoSlug].join(" ")}
                config={groupsConfig}
                density={density}
                appearanceStyle={appearanceStyle}
                tabularColumns={PLUGINS_TABULAR_COLUMNS}
                normalLayout="grid"
                hideEmptyGroups={statusFilter !== 'all'}
                onChangeConfig={onChangeGroups}
                createTriggerRef={createGroupRef}
                collapseControlRef={collapseGroupsRef}
                renderItem={(plugin, { moveControl, dragProps, depth, gridTemplate }) => {
                  const pluginConflicts = conflictsByPluginId.get(plugin.id.toLowerCase()) ?? []
                  const harnessStates = plugin.enabled ? plugin.harnessStates ?? [] : []
                  const compatibilityNotes = harnessStates.filter((hs) => hs.status === 'unsupported')
                  const workStates = harnessStates.filter((hs) => hs.status !== 'unsupported')
                  const needsConfig = workStates.filter(
                    (h) => h.status === 'needs-setup' || h.status === 'outdated'
                  )
                  const isExpanded = Boolean(expandedPlugins[plugin.id])
                  const remote = plugin.origin === 'repo' && plugin.repoSlug
                    ? remoteByRepoSlug.get(plugin.repoSlug)
                    : undefined
                  const source = remote && (
                    <div className="flex min-w-0 items-center gap-1 font-mono text-[11px] text-slate-400">
                      <RepoUrlLink url={remote} className="min-w-0 break-all" />
                      <CopyUrlButton url={remote} size="xs" iconSize={13} className="shrink-0" />
                    </div>
                  )

                  const handleRowClick = (e: React.MouseEvent<HTMLDivElement>): void => {
                    dragProps.onClick?.(e)
                    if (e.shiftKey || e.ctrlKey || e.metaKey) return
                    if ((e.target as HTMLElement).closest('button, a, input')) return
                    togglePluginExpanded(plugin.id)
                  }

                  if (isTabular && gridTemplate) {
                    const configuredCount = workStates.filter((h) => h.status === 'configured').length
                    const conflictStates = workStates.filter((h) => h.status === 'conflict')

                    const harnessSummary = !plugin.enabled
                      ? { label: '—', tone: 'text-slate-600 hover:text-slate-400' }
                      : conflictStates.length > 0
                        ? {
                            label: `${conflictStates.length} conflict`,
                            tone: 'text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 px-1.5 py-0.5 rounded-[5px]'
                          }
                        : needsConfig.length > 0
                          ? {
                              label: `${needsConfig.length} setup`,
                              tone: 'text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 px-1.5 py-0.5 rounded-[5px]'
                            }
                          : workStates.length > 0
                            ? {
                                label: `${configuredCount}/${workStates.length} ready${
                                  compatibilityNotes.length > 0
                                    ? ` · ${compatibilityNotes.length}!`
                                    : ''
                                }`,
                                tone: 'text-emerald-300/90 bg-emerald-500/10 hover:bg-emerald-500/20 px-1.5 py-0.5 rounded-[5px]'
                              }
                            : compatibilityNotes.length > 0
                              ? {
                                  label: `${compatibilityNotes.length} ${
                                    compatibilityNotes.length === 1 ? 'note' : 'notes'
                                  }`,
                                  tone: 'text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 px-1.5 py-0.5 rounded-[5px]'
                                }
                              : {
                                  label: 'details',
                                  tone: 'text-slate-500 hover:text-indigo-300 hover:bg-white/[0.04] px-1 py-0.5 rounded-[5px]'
                                }

                    return (
                      <TabularRow
                        gridTemplate={gridTemplate}
                        dragProps={dragProps}
                        enabled={plugin.enabled}
                        expanded={isExpanded}
                        density={density}
                        interactive
                        onClick={handleRowClick}
                        expandedContent={() =>
                          <div
                            inert={!isExpanded}
                            style={{ paddingLeft: `${36 + depth * 16}px` }}
                            className="bg-[#090b10] border-t border-white/[0.06] pr-3.5 py-2.5 space-y-2.5"
                          >
                            {source && density !== 'expanded' && <div>{source}</div>}
                            {workStates.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {workStates.map((hs) => (
                                  <Tooltip key={hs.harnessId} content={hs.reason}>
                                    <span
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
                                      {hs.status === 'configured' && <CheckIcon size={10} />}
                                      {(hs.status === 'needs-setup' ||
                                        hs.status === 'outdated' ||
                                        hs.status === 'conflict') && (
                                        <AlertTriangleIcon size={10} />
                                      )}
                                      {hs.harnessName}
                                      {{
                                        'needs-setup': ' · Setup',
                                        outdated: ' · Outdated',
                                        conflict: ' · Conflict',
                                        skipped: ' · Skipped',
                                        cleanup: ' · Cleanup',
                                        configured: ''
                                      }[hs.status]}
                                    </span>
                                  </Tooltip>
                                ))}
                                {needsConfig.length > 0 && (
                                  <IconButton
                                    size="xs"
                                    variant="primary"
                                    disabled={fixingPluginId === plugin.id}
                                    tooltip={
                                      fixingPluginId === plugin.id
                                        ? 'Fixing…'
                                        : 'Fix & configure harnesses'
                                    }
                                    onClick={() => void handleFixPlugin(plugin.id)}
                                  >
                                    <WandIcon size={12} animate={fixingPluginId === plugin.id} />
                                  </IconButton>
                                )}
                              </div>
                            )}
                            {compatibilityNotes.length > 0 && (
                              <CompatibilityNotes notes={compatibilityNotes} />
                            )}
                            {renderTabularBundledContents(plugin)}
                          </div>
                        }
                      >
                        <div
                          style={{ paddingLeft: depth * 16 }}
                          className={`flex ${
                            density === 'compact' ? 'items-center' : 'items-start'
                          } gap-1.5 min-w-0`}
                        >
                          <motion.button
                            type="button"
                            aria-label={`Toggle ${plugin.displayName} details`}
                            aria-expanded={isExpanded}
                            onClick={(e) => {
                              e.stopPropagation()
                              togglePluginExpanded(plugin.id)
                            }}
                            animate={{ rotate: isExpanded ? 90 : 0 }}
                            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                            className={`inline-flex shrink-0 cursor-pointer rounded text-slate-500 hover:text-slate-300 focus-visible:outline-indigo-400 ${
                              density === 'compact' ? '' : 'mt-0.5'
                            }`}
                          >
                            <ChevronRightIcon size={13} />
                          </motion.button>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              <span className="text-xs font-medium text-slate-50 truncate">
                                {plugin.displayName}
                              </span>
                              {plugin.version && (
                                <span className="text-[10px] font-mono text-slate-500 shrink-0">
                                  v{plugin.version}
                                </span>
                              )}
                              {density !== 'compact' && (
                                <div className="hidden md:inline-flex items-center gap-1 shrink-0">
                                  {renderComponentBadges(plugin)}
                                </div>
                              )}
                              {pluginConflicts.length > 0 && (
                                <Tooltip
                                  content={`Conflict in ${pluginConflicts.map((c) => c.harnessName).join(', ')} — resolve`}
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onOpenConflicts()
                                    }}
                                    className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 shrink-0 cursor-pointer transition-colors"
                                  >
                                    <AlertTriangleIcon size={10} />
                                    {pluginConflicts.length === 1
                                      ? pluginConflicts[0].harnessName
                                      : `${pluginConflicts.length} conflicts`}
                                  </button>
                                </Tooltip>
                              )}
                              {density === 'compact' && plugin.description && (
                                <span className="text-[10.5px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                                  — {plugin.description}
                                </span>
                              )}
                            </div>
                            {density !== 'compact' && plugin.description && (
                              <p
                                className={`text-[10.5px] text-slate-500 leading-snug ${
                                  density === 'expanded' ? 'mt-0.5' : 'truncate'
                                }`}
                              >
                                {plugin.description}
                              </p>
                            )}
                            {density === 'expanded' && (
                              <div className="mt-1 space-y-1">
                                {source}
                                <div className="text-[10.5px] font-mono text-slate-500 break-all">
                                  <LocationLink path={plugin.pluginPath} hideCopy wrap />
                                </div>
                              </div>
                            )}
                          </div>
                        </div>

                        <TabularOriginCell
                          enabled={plugin.enabled}
                          origin={plugin.origin}
                          repoSlug={plugin.repoSlug}
                        />

                        <div className="min-w-0 overflow-hidden">
                          <Tooltip
                            content="Toggle harness & contents details"
                            className="max-w-full min-w-0"
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                togglePluginExpanded(plugin.id)
                              }}
                              className={`block font-mono text-[10.5px] transition-colors cursor-pointer whitespace-nowrap truncate max-w-full ${harnessSummary.tone}`}
                            >
                              {harnessSummary.label}
                            </button>
                          </Tooltip>
                        </div>

                        <TabularActions softShow={isExpanded}>
                          {plugin.enabled && needsConfig.length > 0 && (
                            <IconButton
                              size="xs"
                              variant="primary"
                              disabled={fixingPluginId === plugin.id}
                              tooltip={
                                fixingPluginId === plugin.id
                                  ? 'Configuring…'
                                  : `Fix ${needsConfig.map((h) => h.harnessName).join(', ')}`
                              }
                              onClick={() => void handleFixPlugin(plugin.id)}
                            >
                              <WandIcon size={12} animate={fixingPluginId === plugin.id} />
                            </IconButton>
                          )}
                          {moveControl}
                          <CopyUrlButton
                            url={plugin.pluginPath}
                            tooltip={`Copy path: ${plugin.pluginPath}`}
                            copiedTooltip="Copied path"
                            size="xs"
                            iconSize={13}
                          />
                          <IconButton
                            size="xs"
                            tooltip="Open plugin folder"
                            onClick={() => void onOpenPath(plugin.pluginPath)}
                          >
                            <FolderOpenIcon size={13} />
                          </IconButton>
                          <IconButton
                            size="xs"
                            variant="danger"
                            tooltip={
                              plugin.origin === 'repo'
                                ? 'Unlink from central'
                                : 'Delete plugin'
                            }
                            aria-label={
                              plugin.origin === 'repo'
                                ? `Unlink ${plugin.displayName}`
                                : `Delete ${plugin.displayName}`
                            }
                            onClick={(e) => requestDeletePlugin(plugin, e.currentTarget)}
                          >
                            <TrashIcon size={13} />
                          </IconButton>
                        </TabularActions>

                        <TabularActiveCell
                          checked={plugin.enabled}
                          syncing={syncingIds?.has(plugin.id)}
                          tooltip={plugin.enabled ? 'Disable plugin' : 'Enable plugin'}
                          ariaLabel={`Toggle ${plugin.displayName}`}
                          onToggle={() => void onTogglePluginEnabled(plugin.id, !plugin.enabled)}
                        />
                      </TabularRow>
                    )
                  }
                  if (density === 'compact') {
                    return (
                      <div className={plugin.enabled ? '' : 'opacity-65 hover:opacity-95'}>
                        <div
                          {...dragProps}
                          onClick={handleRowClick}
                          className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-slate-900/40 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <motion.button
                              type="button"
                              aria-label={`Toggle ${plugin.displayName} details`}
                              aria-expanded={isExpanded}
                              onClick={() => togglePluginExpanded(plugin.id)}
                              animate={{ rotate: isExpanded ? 90 : 0 }}
                              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                              className="inline-flex shrink-0 cursor-pointer rounded text-slate-400 focus-visible:outline-indigo-400"
                            >
                              <ChevronRightIcon size={14} />
                            </motion.button>
                            <PuzzleIcon size={14} className={configRowIconClass(plugin.enabled)} />
                            <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                              {plugin.displayName}
                            </span>
                            <ConfigOriginBadge asset={plugin} compact />
                            <div className="hidden md:flex items-center gap-1 shrink-0">
                              {renderComponentBadges(plugin)}
                            </div>
                            {pluginConflicts.length > 0 && (
                              <Tooltip
                                content={`Conflict in ${pluginConflicts.map((c) => c.harnessName).join(', ')} — resolve`}
                              >
                                <button
                                  type="button"
                                  onClick={onOpenConflicts}
                                  className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 shrink-0 cursor-pointer transition-colors"
                                >
                                  <AlertTriangleIcon size={11} />
                                  {pluginConflicts.length === 1
                                    ? pluginConflicts[0].harnessName
                                    : `${pluginConflicts.length} conflicts`}
                                </button>
                              </Tooltip>
                            )}
                            {plugin.enabled && needsConfig.length > 0 && (
                              <IconButton
                                size="xs"
                                variant="primary"
                                disabled={fixingPluginId === plugin.id}
                                tooltip={
                                  fixingPluginId === plugin.id
                                    ? 'Configuring…'
                                    : `Fix ${needsConfig.map((h) => h.harnessName).join(', ')}`
                                }
                                onClick={() => void handleFixPlugin(plugin.id)}
                              >
                                <WandIcon size={12} animate={fixingPluginId === plugin.id} />
                              </IconButton>
                            )}
                            {plugin.description && (
                              <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                                — {plugin.description}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {moveControl}
                            <IconButton
                              size="xs"
                              tooltip="Open plugin folder"
                              onClick={() => void onOpenPath(plugin.pluginPath)}
                            >
                              <FolderOpenIcon size={14} />
                            </IconButton>
                            <IconButton
                              size="xs"
                              variant="danger"
                              tooltip={
                                plugin.origin === 'repo'
                                  ? 'Unlink from central'
                                  : 'Delete plugin'
                              }
                              aria-label={
                                plugin.origin === 'repo'
                                  ? `Unlink ${plugin.displayName}`
                                  : `Delete ${plugin.displayName}`
                              }
                              onClick={(e) => requestDeletePlugin(plugin, e.currentTarget)}
                            >
                              <TrashIcon size={14} />
                            </IconButton>
                            <InlineSyncIndicator syncing={syncingIds?.has(plugin.id)} className="ml-0.5" />
                            <Tooltip
                              content={plugin.enabled ? 'Disable plugin' : 'Enable plugin'}
                            >
                              <button
                                type="button"
                                role="switch"
                                aria-checked={plugin.enabled}
                                aria-label={`Toggle ${plugin.displayName}`}
                                onClick={() =>
                                  void onTogglePluginEnabled(plugin.id, !plugin.enabled)
                                }
                                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ml-1 ${
                                  plugin.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                                }`}
                              >
                                <motion.span
                                  initial={false}
                                  animate={{ x: plugin.enabled ? 18 : 4 }}
                                  transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                                  className="inline-block h-3.5 w-3.5 rounded-full bg-white"
                                />
                              </button>
                            </Tooltip>
                          </div>
                        </div>
                        <Collapsible open={isExpanded}>
                          {() => (
                            <>
                              {source && (
                                <div inert={!isExpanded} className="px-3.5 py-2">{source}</div>
                              )}
                              {compatibilityNotes.length > 0 && (
                                <div inert={!isExpanded} className="px-3.5 py-2">
                                  <CompatibilityNotes notes={compatibilityNotes} />
                                </div>
                              )}
                              {renderBundledContentsPanel(plugin)}
                            </>
                          )}
                        </Collapsible>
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
                            <PuzzleIcon size={16} className={configRowIconClass(plugin.enabled)} />
                            <span className="text-sm font-semibold text-white truncate">
                              {plugin.displayName}
                            </span>
                            {plugin.version && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                v{plugin.version}
                              </span>
                            )}
                            <ConfigOriginBadge asset={plugin} />
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <InlineSyncIndicator syncing={syncingIds?.has(plugin.id)} />
                            <Tooltip
                              content={plugin.enabled ? 'Disable plugin' : 'Enable plugin'}
                            >
                              <button
                                type="button"
                                role="switch"
                                aria-checked={plugin.enabled}
                                aria-label={`Toggle ${plugin.displayName}`}
                                onClick={() =>
                                  void onTogglePluginEnabled(plugin.id, !plugin.enabled)
                                }
                                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                                  plugin.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                                }`}
                              >
                                <motion.span
                                  initial={false}
                                  animate={{ x: plugin.enabled ? 18 : 4 }}
                                  transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                                  className="inline-block h-3.5 w-3.5 rounded-full bg-white"
                                />
                              </button>
                            </Tooltip>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {renderComponentBadges(plugin)}
                          {pluginConflicts.length > 0 && (
                            <Tooltip
                              content={`Conflict in ${pluginConflicts.map((c) => c.harnessName).join(', ')} — resolve`}
                            >
                              <button
                                type="button"
                                onClick={onOpenConflicts}
                                className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 shrink-0 cursor-pointer transition-colors"
                              >
                                <AlertTriangleIcon size={11} />
                                {pluginConflicts.length === 1
                                  ? pluginConflicts[0].harnessName
                                  : `${pluginConflicts.length} conflicts`}
                              </button>
                            </Tooltip>
                          )}
                        </div>

                        {plugin.description && (
                          <p
                            className={`text-xs text-slate-400 ${
                              density === 'expanded' ? '' : 'line-clamp-2'
                            }`}
                          >
                            {plugin.description}
                          </p>
                        )}

                        {workStates.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {workStates.map((hs) => (
                              <Tooltip key={hs.harnessId} content={hs.reason}>
                                <span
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
                                  {hs.status === 'configured' && <CheckIcon size={11} />}
                                  {(hs.status === 'needs-setup' ||
                                    hs.status === 'outdated' ||
                                    hs.status === 'conflict') && (
                                    <AlertTriangleIcon size={11} />
                                  )}
                                  {hs.harnessName}
                                  {{
                                    'needs-setup': ' · Setup',
                                    outdated: ' · Outdated',
                                    conflict: ' · Conflict',
                                    skipped: ' · Skipped',
                                    cleanup: ' · Cleanup',
                                    configured: ''
                                  }[hs.status]}
                                </span>
                              </Tooltip>
                            ))}
                            {needsConfig.length > 0 && (
                              <IconButton
                                size="xs"
                                variant="primary"
                                disabled={fixingPluginId === plugin.id}
                                tooltip={
                                  fixingPluginId === plugin.id
                                    ? 'Fixing…'
                                    : 'Fix & configure harnesses'
                                }
                                onClick={() => void handleFixPlugin(plugin.id)}
                              >
                                <WandIcon size={12} animate={fixingPluginId === plugin.id} />
                              </IconButton>
                            )}
                          </div>
                        )}
                        <CompatibilityNotes notes={compatibilityNotes} />

                        {source}
                        {density === 'expanded' && (
                          <div className="text-[11px] font-mono text-slate-500 break-all">
                            <LocationLink path={plugin.pluginPath} wrap />
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => togglePluginExpanded(plugin.id)}
                          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-300/90 hover:text-indigo-200 cursor-pointer pt-1"
                        >
                          <motion.span
                            animate={{ rotate: isExpanded ? 90 : 0 }}
                            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                            className="inline-flex"
                          >
                            <ChevronRightIcon size={14} />
                          </motion.span>
                          Contents
                        </button>

                        <Collapsible open={isExpanded}>
                          {() => <div className="-mx-4 mt-2">{renderBundledContentsPanel(plugin)}</div>}
                        </Collapsible>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-800/70">
                        <span className="text-[11px] font-mono text-slate-500 truncate">
                          {plugin.id}
                        </span>
                        <div className="flex items-center gap-1">
                          {moveControl}
                          <IconButton
                            size="xs"
                            tooltip="Open plugin folder"
                            onClick={() => void onOpenPath(plugin.pluginPath)}
                          >
                            <FolderOpenIcon size={14} />
                          </IconButton>
                          <IconButton
                            size="xs"
                            variant="danger"
                            tooltip={
                              plugin.origin === 'repo'
                                ? 'Unlink from central'
                                : 'Delete plugin'
                            }
                            aria-label={
                              plugin.origin === 'repo'
                                ? `Unlink ${plugin.displayName}`
                                : `Delete ${plugin.displayName}`
                            }
                            onClick={(e) => requestDeletePlugin(plugin, e.currentTarget)}
                          >
                            <TrashIcon size={14} />
                          </IconButton>
                        </div>
                      </div>
                    </div>
                  )
                }}
              />
            )}
          </FadeSlide>
        ) : subTab === 'repos' ? (
          <FadeSlide key="repos" direction="up" distance={4} duration={0.11} className="space-y-4">
            {/* Clone bar */}
            <form
              onSubmit={(e) => void handleClone(e)}
              className="rounded-xl border border-slate-800 bg-[#0e121c] p-3.5 flex items-center gap-2.5"
            >
              <input
                type="text"
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://github.com/owner/plugins.git"
                className="flex-1 min-w-[220px] rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
              />
              <PasteUrlButton onPaste={setRepoUrl} disabled={cloning} iconSize={15} />
              <IconButton
                type="submit"
                variant="primary"
                size="md"
                disabled={cloning || !repoUrl.trim()}
                tooltip={cloning ? 'Cloning…' : 'Clone plugin repo'}
              >
                {cloning ? <RefreshCwIcon size={15} animate /> : <DownloadIcon size={15} />}
              </IconButton>
            </form>

            {/* Cloned plugin repos list */}
            {pluginRepos.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
                <GitBranchIcon size={32} className="text-slate-600 mx-auto" />
                <div className="text-sm font-medium text-slate-300">No cloned repos yet</div>
              </div>
            ) : (
              <div className="space-y-3">
                {pluginRepos.map((repo) => {
                  const remote = remoteByRepoSlug.get(repo.slug)
                  const isCollapsed = !expandedRepos[repo.slug]
                  const enabledInRepo = repo.plugins.filter((p) => p.enabled).length
                  const stage = repoStage[repo.slug] ?? 'idle'
                  const busy = stage === 'checking' || stage === 'pulling'
                  const hasUpdates = stage === 'updates-available'
                  const upToDate = stage === 'up-to-date'

                  const updateTooltip =
                    stage === 'checking'
                      ? 'Checking for updates…'
                      : stage === 'pulling'
                        ? 'Downloading updates…'
                        : hasUpdates
                          ? 'Download updates'
                          : upToDate
                            ? 'Up to date'
                            : 'Check for updates'

                  return (
                    <div
                      key={repo.slug}
                      className="rounded-xl border border-slate-800 bg-[#0e121c] overflow-hidden"
                    >
                      <div
                        className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#111622] transition-colors ${
                          isCollapsed ? '' : 'border-b border-slate-800/80'
                        }`}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() =>
                            setExpandedRepos((prev) => ({
                              ...prev,
                              [repo.slug]: !prev[repo.slug]
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setExpandedRepos((prev) => ({
                                ...prev,
                                [repo.slug]: !prev[repo.slug]
                              }))
                            }
                          }}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                        >
                          <motion.span
                            animate={{ rotate: isCollapsed ? 0 : 90 }}
                            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                            className="text-slate-400 group-hover:text-slate-200 shrink-0 inline-flex"
                          >
                            <ChevronRightIcon size={16} />
                          </motion.span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-white">{repo.slug}</span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                                {repo.branch} @ {repo.commitShort || 'HEAD'}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                                {enabledInRepo}/{repo.plugins.length}
                              </span>
                            </div>
                            {remote && (
                              <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                                <RepoUrlLink url={remote} className="truncate" />
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {remote && <CopyUrlButton url={remote} size="sm" iconSize={15} />}
                          <IconButton
                            size="sm"
                            variant={hasUpdates ? 'primary' : upToDate ? 'success' : 'subtle'}
                            disabled={busy}
                            tooltip={updateTooltip}
                            onClick={() => void handleCheckOrPull(repo.slug)}
                          >
                            {hasUpdates ? (
                              <DownloadIcon size={15} />
                            ) : upToDate ? (
                              <CheckIcon size={15} />
                            ) : (
                              <RefreshCwIcon size={15} animate={busy} />
                            )}
                          </IconButton>
                          <IconButton
                            size="sm"
                            variant="danger"
                            tooltip="Remove cloned repo"
                            aria-label={`Remove cloned repo ${repo.slug}`}
                            onClick={(e) => requestRemovePluginRepo(repo, e.currentTarget)}
                          >
                            <TrashIcon size={15} />
                          </IconButton>
                        </div>
                      </div>

                      <Collapsible open={!isCollapsed}>
                        {() => (
                          <div className="p-4">
                            {repo.plugins.length === 0 ? (
                              <div className="text-xs text-slate-500">
                                No plugin manifests found.
                              </div>
                            ) : (
                              <div className="space-y-2">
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
                                          <LocationLink path={plugin.relativePath} basePath={repo.repoPath} />
                                        </span>
                                      </div>
                                      {plugin.description && (
                                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                                          {plugin.description}
                                        </p>
                                      )}
                                    </div>
                                    <RepoItemToggleButton
                                      enabled={plugin.enabled}
                                      removeTooltip="Remove from central plugins"
                                      addTooltip="Add to central plugins"
                                      addingTooltip="Adding to central plugins…"
                                      removingTooltip="Removing from central plugins…"
                                      onClick={() =>
                                        onToggleRepoPlugin(
                                          repo.slug,
                                          plugin.relativePath,
                                          plugin.pluginName,
                                          !plugin.enabled
                                        )
                                      }
                                    />
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </Collapsible>
                    </div>
                  )
                })}
              </div>
            )}
          </FadeSlide>
        ) : (
          <FadeSlide key="discovered" direction="up" distance={4} duration={0.11} className="space-y-4">
            {builtInVisible.length >= 2 && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-500/20 bg-sky-500/5 px-3.5 py-2">
                <span className="text-xs text-sky-200/90">
                  {builtInVisible.length} built-in harness plugin items detected — recommended to hide instead of centralizing.
                </span>
                <HideAllBuiltInButton
                  count={builtInVisible.length}
                  busy={hidingAllBuiltIn}
                  onClick={async () => {
                    setHidingAllBuiltIn(true)
                    try {
                      const ids = builtInVisible.map((a) => a.id)
                      if (onSetIgnoredBatch) {
                        await onSetIgnoredBatch(ids, true)
                      } else {
                        for (const id of ids) await onSetIgnored(id, true)
                      }
                    } finally {
                      setHidingAllBuiltIn(false)
                    }
                  }}
                />
              </div>
            )}
            {visibleDiscovered.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
                <PuzzleIcon size={32} className="text-slate-600 mx-auto" />
                <div className="text-sm font-medium text-slate-300">
                  {hiddenDiscovered.length > 0
                    ? 'All discovered plugins are hidden'
                    : 'No unmanaged plugins found'}
                </div>
              </div>
            ) : density === 'compact' ? (
              <div className="rounded-xl border border-slate-800 bg-[#0e121c] divide-y divide-slate-800/70 overflow-hidden">
                {visibleDiscovered.map((asset) => (
                  <div
                    key={asset.id}
                    className={`px-3.5 py-2 flex items-center justify-between gap-3 transition-colors ${
                      asset.isBuiltIn ? 'bg-sky-950/15 hover:bg-sky-950/25' : 'hover:bg-slate-900/40'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <PuzzleIcon size={14} className="text-indigo-400 shrink-0" />
                      <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                        {asset.displayName}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 shrink-0">
                        {asset.harnessName}
                      </span>
                      {asset.isBuiltIn && (
                        <BuiltInAssetBadge
                          harnessName={asset.harnessName}
                          reason={asset.builtInReason}
                        />
                      )}
                      <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                        — {asset.description}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <IconButton
                        size="xs"
                        variant={asset.isBuiltIn ? 'info' : 'ghost'}
                        active={Boolean(asset.isBuiltIn)}
                        tooltip={
                          asset.isBuiltIn
                            ? 'Hide from Discover (recommended for built-in)'
                            : 'Ignore (keep local)'
                        }
                        onClick={() => void onSetIgnored(asset.id, true)}
                      >
                        <EyeOffIcon size={14} />
                      </IconButton>
                      <DeleteDiscoveredButton asset={asset} size="xs" />
                      <IconButton
                        size="xs"
                        tooltip="Open folder"
                        onClick={() => void onOpenPath(asset.sourcePath)}
                      >
                        <FolderOpenIcon size={14} />
                      </IconButton>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={density === 'expanded' ? 'space-y-3.5' : 'space-y-3'}>
                {visibleDiscovered.map((asset) => (
                  <div
                    key={asset.id}
                    className={`rounded-xl border ${
                      density === 'expanded' ? 'p-5' : 'p-4'
                    } flex flex-wrap items-center justify-between gap-4 transition-colors ${
                      asset.isBuiltIn
                        ? 'border-sky-500/25 bg-[#0e1420] hover:border-sky-500/40'
                        : 'border-slate-800 bg-[#0e121c] hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <PuzzleIcon size={16} className="text-indigo-400 shrink-0" />
                        <span className="text-sm font-semibold text-white">
                          {asset.displayName}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                          {asset.harnessName}
                        </span>
                        {asset.isBuiltIn && (
                          <BuiltInAssetBadge
                            harnessName={asset.harnessName}
                            reason={asset.builtInReason}
                          />
                        )}
                      </div>
                      {asset.isBuiltIn && (
                        <BuiltInAssetNotice
                          harnessName={asset.harnessName}
                          reason={asset.builtInReason}
                        />
                      )}
                      <p className="text-xs text-slate-400">{asset.description}</p>
                      <div
                        className={`text-[11px] font-mono text-slate-500 ${
                          density === 'expanded' ? 'break-all' : 'truncate'
                        }`}
                      >
                        <LocationLink path={asset.sourcePath} />
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <IconButton
                        size="md"
                        variant={asset.isBuiltIn ? 'info' : 'ghost'}
                        active={Boolean(asset.isBuiltIn)}
                        tooltip={
                          asset.isBuiltIn
                            ? 'Hide from Discover (recommended for built-in)'
                            : 'Ignore (keep local)'
                        }
                        onClick={() => void onSetIgnored(asset.id, true)}
                      >
                        <EyeOffIcon size={15} />
                      </IconButton>
                      <DeleteDiscoveredButton asset={asset} />
                      <IconButton
                        size="md"
                        variant="subtle"
                        tooltip="Open folder"
                        onClick={() => void onOpenPath(asset.sourcePath)}
                      >
                        <FolderOpenIcon size={15} />
                      </IconButton>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <HiddenDiscoveredDrawer
              items={hiddenDiscovered}
              onRestore={(itemId) => onSetIgnored(itemId, false)}
              onOpenPath={onOpenPath}
            />
          </FadeSlide>
        )}
    </div>
  )
}
