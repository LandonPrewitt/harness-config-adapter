import { compareNames } from '../utils/compareNames'
import { LocationLink } from './ui/LocationLink'
import React, { useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import type {
  AgentFileSummary,
  AppearanceStyle,
  DiscoveredHarnessAsset,
  SectionGroupsConfig,
  TransferMode
} from '@shared/ipc'
import {
  BotIcon,
  CheckIcon,
  CopyIcon,
  EyeOffIcon,
  FolderInputIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  PencilIcon,
  PlusIcon,
  SparklesIcon,
  TrashIcon,
  WandIcon,
  XIcon
} from './icons/AnimatedIcons'
import {
  AnimatedModal,
  BuiltInAssetBadge,
  BuiltInAssetNotice,
  CopyUrlButton,
  FadeSlide,
  HideAllBuiltInButton,
  IconButton,
  InlineSyncIndicator,
  TabularActions,
  TabularActiveCell,
  TabularHeaderBar,
  TabularRow,
  Tooltip,
  configRowIconClass,
  useConfirmDelete,
  type TabularColumn
} from './ui'
import { ViewDensityToggle, type ViewDensity } from './ViewDensityToggle'
import {
  StatusFilterToggle,
  filterByEnabledStatus,
  type EnabledStatusFilter
} from './StatusFilterToggle'
import { CollapseExpandAllButton } from './CollapseExpandAllButton'
import { HiddenDiscoveredDrawer } from './HiddenDiscoveredDrawer'
import { DeleteDiscoveredButton } from './DeleteDiscoveredAsset'
import { MarkdownEditorModal } from './MarkdownEditorModal'
import {
  GroupedAssetSection,
  type GroupedSectionCollapseHandle
} from './GroupedAssetSection'
import { hasAnyCollapsible } from '../utils/collapseState'

const AGENTS_TABULAR_COLUMNS: readonly TabularColumn[] = [
  { key: 'name', label: 'Agent / Group', width: 'minmax(0, 1fr)' },
  { key: 'actions', label: 'Actions', width: '142px', align: 'right' },
  { key: 'active', label: 'Active', width: '64px', align: 'right' }
]

interface AgentsViewProps {
  agents: AgentFileSummary[]
  syncingIds?: ReadonlySet<string>
  discoveredAgents: DiscoveredHarnessAsset[]
  groupsConfig: SectionGroupsConfig
  onChangeGroups: (next: SectionGroupsConfig) => Promise<void>
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  appearanceStyle?: AppearanceStyle
  onCreate: (input: { name: string; description: string; content: string }) => Promise<void>
  onNewInBuilder?: () => void
  onEditInBuilder?: (id: string) => void
  onRead: (id: string) => Promise<string>
  onSave: (id: string, content: string) => Promise<void>
  onToggle: (id: string, enabled: boolean) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onImportDiscovered: (assetId: string, mode?: TransferMode) => Promise<void>
  onReplaceDuplicate: (assetId: string) => Promise<void>
  onSetDiscoveredIgnored: (assetId: string, ignored: boolean) => Promise<void>
  onSetDiscoveredIgnoredBatch?: (assetIds: string[], ignored: boolean) => Promise<void>
  onOpenPath: (targetPath: string) => Promise<void>
}

export const AgentsView: React.FC<AgentsViewProps> = ({
  agents,
  syncingIds,
  discoveredAgents,
  groupsConfig,
  onChangeGroups,
  density,
  onDensityChange,
  appearanceStyle = 'classic',
  onCreate,
  onNewInBuilder,
  onEditInBuilder,
  onRead,
  onSave,
  onToggle,
  onDelete,
  onImportDiscovered,
  onReplaceDuplicate,
  onSetDiscoveredIgnored,
  onSetDiscoveredIgnoredBatch,
  onOpenPath
}) => {
  const confirmDelete = useConfirmDelete()
  const requestDeleteAgent = (item: AgentFileSummary, trigger: HTMLButtonElement): void => {
    confirmDelete(
      {
        title: 'Delete agent?',
        description: (
          <>
            Permanently delete agent <strong>{item.name}</strong>
            {item.name !== item.filename && (
              <>
                {' '}
                (<span className="font-mono text-xs text-slate-200">{item.filename}</span>)
              </>
            )}{' '}
            from your central agents folder.
          </>
        ),
        confirmLabel: 'Delete',
        errorMessage: 'Failed to delete agent',
        onConfirm: () => onDelete(item.id)
      },
      trigger
    )
  }

  const sorted = agents
    .slice()
    .sort(
      (a, b) =>
        compareNames(a.name, b.name) ||
        a.id.localeCompare(b.id)
    )
  const visibleDiscovered = discoveredAgents.filter((a) => !a.ignored)
  const hiddenDiscovered = discoveredAgents.filter((a) => a.ignored)
  const builtInVisible = visibleDiscovered.filter((a) => a.isBuiltIn)
  const createGroupRef = useRef<(() => void) | null>(null)
  const collapseGroupsRef = useRef<GroupedSectionCollapseHandle | null>(null)
  const hasCollapsible = hasAnyCollapsible([groupsConfig.groups.length])
  const handleExpandAll = (): void => {
    collapseGroupsRef.current?.expandAll()
  }
  const handleCollapseAll = (): void => {
    collapseGroupsRef.current?.collapseAll()
  }

  const [showCreate, setShowCreate] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [newContent, setNewContent] = useState('')

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingBody, setEditingBody] = useState('')
  const [saving, setSaving] = useState(false)

  const [importingId, setImportingId] = useState<string | null>(null)
  const [replacingId, setReplacingId] = useState<string | null>(null)
  const [hidingAllBuiltIn, setHidingAllBuiltIn] = useState(false)
  const [statusFilter, setStatusFilter] = useState<EnabledStatusFilter>('all')

  const enabledCount = sorted.filter((a) => a.enabled).length
  const statusCounts = {
    all: sorted.length,
    enabled: enabledCount,
    disabled: sorted.length - enabledCount
  }
  const filteredAgents = filterByEnabledStatus(sorted, statusFilter, (agent) => agent.enabled)

  const handleCreate = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!newName.trim()) return
    await onCreate({ name: newName, description: newDesc, content: newContent })
    setNewName('')
    setNewDesc('')
    setNewContent('')
    setShowCreate(false)
  }

  const handleEdit = async (id: string): Promise<void> => {
    const body = await onRead(id)
    setEditingId(id)
    setEditingBody(body)
  }

  const handleSave = async (): Promise<void> => {
    if (!editingId) return
    setSaving(true)
    try {
      await onSave(editingId, editingBody)
      setEditingId(null)
    } finally {
      setSaving(false)
    }
  }

  const isTabular = appearanceStyle === 'tabular'

  return (
    <div className={isTabular ? 'space-y-4' : 'space-y-5'}>
      {isTabular ? (
        <TabularHeaderBar
          title="Agents"
          leftExtra={
            <Tooltip content={`${enabledCount} of ${sorted.length} enabled`}>
              <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-white/[0.05] text-slate-400 border border-white/[0.08] tabular-nums">
                {enabledCount}/{sorted.length}
              </span>
            </Tooltip>
          }
          controls={
            <>
              <StatusFilterToggle
                value={statusFilter}
                onChange={setStatusFilter}
                counts={statusCounts}
              />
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
            <>
              <IconButton
                variant="subtle"
                size="sm"
                tooltip="New group"
                onClick={() => createGroupRef.current?.()}
              >
                <FolderPlusIcon size={15} className="text-indigo-400" />
              </IconButton>
              <IconButton
                variant="primary"
                size="sm"
                tooltip="New agent"
                onClick={() => (onNewInBuilder ? onNewInBuilder() : setShowCreate(true))}
              >
                <PlusIcon size={15} />
              </IconButton>
            </>
          }
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-white">Agents</h1>
            <Tooltip content={`${enabledCount} of ${sorted.length} enabled`}>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-800/80 text-slate-300 border border-slate-700/70">
                {enabledCount}/{sorted.length}
              </span>
            </Tooltip>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusFilterToggle
              value={statusFilter}
              onChange={setStatusFilter}
              counts={statusCounts}
            />
            {hasCollapsible && (
              <CollapseExpandAllButton
                onExpandAll={handleExpandAll}
                onCollapseAll={handleCollapseAll}
              />
            )}
            <ViewDensityToggle value={density} onChange={onDensityChange} />
            <IconButton
              variant="subtle"
              size="md"
              tooltip="New group"
              onClick={() => createGroupRef.current?.()}
            >
              <FolderPlusIcon size={16} className="text-indigo-400" />
            </IconButton>
            <IconButton
              variant="primary"
              size="md"
              tooltip="New agent"
              onClick={() => (onNewInBuilder ? onNewInBuilder() : setShowCreate(true))}
            >
              <PlusIcon size={16} />
            </IconButton>
          </div>
        </div>
      )}

      <GroupedAssetSection
        section="agents"
        items={filteredAgents}
        getItemId={(item) => item.id}
        getSearchText={(item) => [item.name, item.description, item.filename].join(" ")}
        config={groupsConfig}
        density={density}
        appearanceStyle={appearanceStyle}
        tabularColumns={AGENTS_TABULAR_COLUMNS}
        normalLayout="grid"
        hideEmptyGroups={statusFilter !== 'all'}
        onChangeConfig={onChangeGroups}
        createTriggerRef={createGroupRef}
        collapseControlRef={collapseGroupsRef}
        renderItem={(item, { moveControl, dragProps, depth, gridTemplate }) => {
          if (isTabular && gridTemplate) {
            return (
              <TabularRow
                gridTemplate={gridTemplate}
                dragProps={dragProps}
                enabled={item.enabled}
                density={density}
              >
                <div
                  style={{ paddingLeft: depth * 16 }}
                  className={`flex ${
                    density === 'compact' ? 'items-center' : 'items-start'
                  } gap-2 min-w-0`}
                >
                  <BotIcon
                    size={13}
                    className={`${configRowIconClass(item.enabled)} ${
                      density === 'compact' ? '' : 'mt-0.5'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-medium text-slate-50 truncate">
                        {item.name}
                      </span>
                      <span className="text-[10.5px] font-mono text-slate-500 shrink-0">
                        {item.filename}
                      </span>
                      {density === 'compact' && item.description && (
                        <span className="text-[10.5px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                          — {item.description}
                        </span>
                      )}
                    </div>
                    {density !== 'compact' && item.description && (
                      <p
                        className={`text-[10.5px] text-slate-500 leading-snug ${
                          density === 'expanded' ? 'mt-0.5' : 'truncate'
                        }`}
                      >
                        {item.description}
                      </p>
                    )}
                    {density === 'expanded' && (
                      <div className="text-[10.5px] font-mono text-slate-500 mt-1 break-all">
                        <LocationLink path={item.filePath} hideCopy wrap />
                      </div>
                    )}
                  </div>
                </div>

                <TabularActions>
                  {moveControl}
                  <CopyUrlButton
                    url={item.filePath}
                    tooltip={`Copy path: ${item.filePath}`}
                    copiedTooltip="Copied path"
                    size="xs"
                    iconSize={13}
                  />
                  {onEditInBuilder && (
                    <IconButton
                      size="xs"
                      tooltip="Edit in Agent Builder"
                      onClick={() => onEditInBuilder(item.id)}
                    >
                      <WandIcon size={13} className="text-indigo-400" />
                    </IconButton>
                  )}
                  <IconButton
                    size="xs"
                    tooltip="Edit raw Markdown"
                    onClick={() => void handleEdit(item.id)}
                  >
                    <PencilIcon size={13} />
                  </IconButton>
                  <IconButton
                    size="xs"
                    variant="danger"
                    tooltip="Delete agent"
                    aria-label={`Delete ${item.name}`}
                    onClick={(e) => requestDeleteAgent(item, e.currentTarget)}
                  >
                    <TrashIcon size={13} />
                  </IconButton>
                </TabularActions>

                <TabularActiveCell
                  checked={item.enabled}
                  syncing={syncingIds?.has(item.id)}
                  tooltip={item.enabled ? 'Disable' : 'Enable'}
                  ariaLabel={`Toggle ${item.name}`}
                  onToggle={() => void onToggle(item.id, !item.enabled)}
                />
              </TabularRow>
            )
          }
          if (density === 'compact') {
            return (
              <div
                {...dragProps}
                className={`px-3.5 py-2 flex items-center justify-between gap-3 transition-opacity ${
                  item.enabled ? '' : 'opacity-60 hover:opacity-90'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <BotIcon size={14} className={configRowIconClass(item.enabled)} />
                  <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                    {item.name}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">
                    {item.filename}
                  </span>
                  {!item.enabled && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-400 shrink-0">
                      Disabled
                    </span>
                  )}
                  {item.description && (
                    <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                      — {item.description}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {moveControl}
                  {onEditInBuilder && (
                    <IconButton
                      size="xs"
                      tooltip="Edit in Agent Builder"
                      onClick={() => onEditInBuilder(item.id)}
                    >
                      <WandIcon size={14} className="text-indigo-400" />
                    </IconButton>
                  )}
                  <IconButton
                    size="xs"
                    tooltip="Edit raw Markdown"
                    onClick={() => void handleEdit(item.id)}
                  >
                    <PencilIcon size={14} />
                  </IconButton>
                  <IconButton
                    size="xs"
                    variant="danger"
                    tooltip="Delete agent"
                    aria-label={`Delete ${item.name}`}
                    onClick={(e) => requestDeleteAgent(item, e.currentTarget)}
                  >
                    <TrashIcon size={14} />
                  </IconButton>
                  <InlineSyncIndicator syncing={syncingIds?.has(item.id)} className="ml-0.5" />
                  <Tooltip content={item.enabled ? 'Disable' : 'Enable'}>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={item.enabled}
                      onClick={() => void onToggle(item.id, !item.enabled)}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ml-1 ${
                        item.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          item.enabled ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </Tooltip>
                </div>
              </div>
            )
          }

          return (
            <div
              {...dragProps}
              className={`rounded-xl border ${density === 'expanded' ? 'p-5' : 'p-4'} flex flex-col justify-between gap-3 transition-all ${
                item.enabled
                  ? 'border-slate-800 bg-[#0e121c] hover:border-slate-700'
                  : 'border-slate-800/60 bg-[#0b0e14] opacity-65 hover:opacity-90'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <BotIcon size={16} className={configRowIconClass(item.enabled)} />
                    <span className="text-sm font-semibold text-white truncate">{item.name}</span>
                    {!item.enabled && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 shrink-0">
                        Disabled
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <InlineSyncIndicator syncing={syncingIds?.has(item.id)} />
                    <Tooltip content={item.enabled ? 'Disable' : 'Enable'}>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.enabled}
                        onClick={() => void onToggle(item.id, !item.enabled)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          item.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                            item.enabled ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </Tooltip>
                  </div>
                </div>
                {item.description && (
                  <p
                    className={`text-xs text-slate-400 mt-1.5 ${
                      density === 'expanded' ? '' : 'line-clamp-2'
                    }`}
                  >
                    {item.description}
                  </p>
                )}
                {density === 'expanded' && (
                  <div className="text-[11px] font-mono text-slate-500 mt-2 break-all">
                    <LocationLink path={item.filePath} wrap />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800/70">
                <span className="text-[11px] font-mono text-slate-500 truncate">{item.filename}</span>
                <div className="flex items-center gap-1">
                  {moveControl}
                  {onEditInBuilder && (
                    <IconButton
                      size="sm"
                      tooltip="Edit in Agent Builder"
                      onClick={() => onEditInBuilder(item.id)}
                    >
                      <WandIcon size={14} className="text-indigo-400" />
                    </IconButton>
                  )}
                  <IconButton
                    size="sm"
                    tooltip="Edit raw Markdown"
                    onClick={() => void handleEdit(item.id)}
                  >
                    <PencilIcon size={14} />
                  </IconButton>
                  <IconButton
                    size="sm"
                    variant="danger"
                    tooltip="Delete agent"
                    aria-label={`Delete ${item.name}`}
                    onClick={(e) => requestDeleteAgent(item, e.currentTarget)}
                  >
                    <TrashIcon size={14} />
                  </IconButton>
                </div>
              </div>
            </div>
          )
        }}
      />

      {sorted.length === 0 && groupsConfig.groups.length === 0 && (
        <FadeSlide>
          <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
            <BotIcon size={28} className="text-slate-600 mx-auto" />
            <div className="text-sm font-medium text-slate-300">No central agents</div>
          </div>
        </FadeSlide>
      )}

      {sorted.length > 0 && filteredAgents.length === 0 && (
        <FadeSlide>
          <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-8 text-center text-xs text-slate-400">
            No {statusFilter} agents.
          </div>
        </FadeSlide>
      )}

      <AnimatePresence>
        {visibleDiscovered.length > 0 && (
          <FadeSlide key="discovered-agents" className="space-y-3 pt-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SparklesIcon size={16} className="text-indigo-400" />
                <h2 className="scroll-mt-4 text-sm font-semibold text-white" data-discovered-section>
                  Found in Harnesses ({visibleDiscovered.length})
                </h2>
              </div>
              <HideAllBuiltInButton
                count={builtInVisible.length}
                busy={hidingAllBuiltIn}
                onClick={async () => {
                  setHidingAllBuiltIn(true)
                  try {
                    const ids = builtInVisible.map((a) => a.id)
                    if (onSetDiscoveredIgnoredBatch) {
                      await onSetDiscoveredIgnoredBatch(ids, true)
                    } else {
                      for (const id of ids) await onSetDiscoveredIgnored(id, true)
                    }
                  } finally {
                    setHidingAllBuiltIn(false)
                  }
                }}
              />
            </div>
            <div className="space-y-2.5">
              {visibleDiscovered.map((asset) => (
                <div
                  key={asset.id}
                  className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4 transition-colors ${
                    asset.isBuiltIn
                      ? 'border-sky-500/25 bg-[#0e1420] hover:border-sky-500/40'
                      : 'border-indigo-500/25 bg-[#101522] hover:border-indigo-500/40'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white">{asset.displayName}</span>
                      <span className="text-[11px] font-mono text-slate-400">{asset.assetId}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                        {asset.harnessName}
                      </span>
                      {asset.isBuiltIn && (
                        <BuiltInAssetBadge
                          harnessName={asset.harnessName}
                          reason={asset.builtInReason}
                        />
                      )}
                      {asset.alreadyInCentral && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                          <CopyIcon size={12} />
                          Duplicate
                        </span>
                      )}
                    </div>
                    {asset.isBuiltIn && (
                      <BuiltInAssetNotice
                        harnessName={asset.harnessName}
                        reason={asset.builtInReason}
                      />
                    )}
                    {asset.description && (
                      <p className="text-xs text-slate-400">{asset.description}</p>
                    )}
                    <div className="text-[11px] font-mono text-slate-500 truncate">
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
                          : 'Ignore (keep local in harness)'
                      }
                      onClick={() => void onSetDiscoveredIgnored(asset.id, true)}
                    >
                      <EyeOffIcon size={15} />
                    </IconButton>
                    <DeleteDiscoveredButton asset={asset} />
                    <IconButton
                      size="md"
                      variant="subtle"
                      tooltip="Open file"
                      onClick={() => void onOpenPath(asset.sourcePath)}
                    >
                      <FolderOpenIcon size={15} />
                    </IconButton>
                    {asset.canReplace && (
                      <IconButton
                        size="md"
                        variant="subtle"
                        disabled={replacingId === asset.id}
                        tooltip={
                          replacingId === asset.id
                            ? 'Removing duplicate…'
                            : 'Remove duplicate'
                        }
                        className="border-cyan-500/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 hover:border-cyan-500/40"
                        onClick={async () => {
                          setReplacingId(asset.id)
                          try {
                            await onReplaceDuplicate(asset.id)
                          } finally {
                            setReplacingId(null)
                          }
                        }}
                      >
                        <TrashIcon size={15} animate={replacingId === asset.id} />
                      </IconButton>
                    )}
                    {asset.canImport && (
                      <>
                        <IconButton
                          size="md"
                          variant={asset.isBuiltIn ? 'subtle' : 'primary'}
                          disabled={importingId === asset.id}
                          tooltip={
                            importingId === asset.id
                              ? 'Transferring…'
                              : asset.isBuiltIn
                                ? 'Transfer & link (not recommended for built-in)'
                                : 'Transfer & link'
                          }
                          onClick={async () => {
                            setImportingId(asset.id)
                            try {
                              await onImportDiscovered(asset.id, 'move-and-link')
                            } finally {
                              setImportingId(null)
                            }
                          }}
                        >
                          <FolderInputIcon size={15} animate={importingId === asset.id} />
                        </IconButton>
                        <IconButton
                          size="md"
                          variant="subtle"
                          disabled={importingId === asset.id}
                          tooltip="Copy to central (keep original)"
                          onClick={async () => {
                            setImportingId(asset.id)
                            try {
                              await onImportDiscovered(asset.id, 'copy-keep-original')
                            } finally {
                              setImportingId(null)
                            }
                          }}
                        >
                          <CopyIcon size={15} />
                        </IconButton>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </FadeSlide>
        )}
      </AnimatePresence>

      <HiddenDiscoveredDrawer
        items={hiddenDiscovered}
        onRestore={(id) => onSetDiscoveredIgnored(id, false)}
        onImport={onImportDiscovered}
        onOpenPath={onOpenPath}
      />

      <AnimatedModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        maxWidthClass="max-w-lg"
        ariaLabel="New Agent Configuration"
      >
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
            <h3 className="text-sm font-semibold text-white">New Agent</h3>
            <IconButton
              size="xs"
              tooltip="Close"
              onClick={() => setShowCreate(false)}
            >
              <XIcon size={16} />
            </IconButton>
          </div>
          <div className="p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Name</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="reviewer"
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Description</label>
              <input
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Role summary"
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Prompt (Markdown)
              </label>
              <textarea
                rows={8}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="# Reviewer&#10;&#10;Review diffs for correctness and regressions..."
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
          </div>
          <div className="px-5 py-3.5 border-t border-slate-800 bg-[#0e121c] flex justify-end items-center gap-2">
            <IconButton
              size="md"
              tooltip="Cancel"
              onClick={() => setShowCreate(false)}
            >
              <XIcon size={15} />
            </IconButton>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
            >
              <CheckIcon size={14} />
              Create
            </button>
          </div>
        </form>
      </AnimatedModal>

      {editingId && (
        <MarkdownEditorModal
          title={editingId}
          value={editingBody}
          saving={saving}
          onChange={setEditingBody}
          onSave={handleSave}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  )
}
