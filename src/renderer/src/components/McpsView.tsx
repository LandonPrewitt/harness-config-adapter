import { compareNames } from '../utils/compareNames'
import { LocationLink } from './ui/LocationLink'
import { CompatibilityNotes } from './CompatibilityNotes'
import React, { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertTriangleIcon,
  CopyIcon,
  EyeOffIcon,
  FolderInputIcon,
  FolderPlusIcon,
  LinkIcon,
  PencilIcon,
  PlugIcon,
  PlusIcon,
  RefreshCwIcon,
  SparklesIcon,
  TrashIcon,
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
  Select,
  TabularActions,
  TabularActiveCell,
  TabularHeaderBar,
  TabularRow,
  Tooltip,
  configRowIconClass,
  useConfirmDelete,
  type SelectOption,
  type TabularColumn
} from './ui'
import type {
  AppearanceStyle,
  CanonicalMcpEntry,
  DiscoveredHarnessAsset,
  ScanResult,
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
import { hasAnyCollapsible } from '../utils/collapseState'

const TRANSPORT_OPTIONS: SelectOption[] = [
  { value: 'stdio', label: 'stdio', description: 'Local command' },
  { value: 'http', label: 'HTTP', description: 'Streamable HTTP' },
  { value: 'sse', label: 'SSE', description: 'Server-Sent Events' }
]

const MCPS_TABULAR_COLUMNS: readonly TabularColumn[] = [
  { key: 'name', label: 'Server / Group', width: 'minmax(0, 1fr)' },
  { key: 'transport', label: 'Transport', width: '92px' },
  { key: 'actions', label: 'Actions', width: '116px', align: 'right' },
  { key: 'active', label: 'Active', width: '64px', align: 'right' }
]

interface McpsViewProps {
  mcps: CanonicalMcpEntry[]
  compatibility?: ScanResult['mcpCompatibility']
  syncingIds?: ReadonlySet<string>
  discoveredMcps: DiscoveredHarnessAsset[]
  groupsConfig: SectionGroupsConfig
  onChangeGroups: (next: SectionGroupsConfig) => Promise<void>
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  appearanceStyle?: AppearanceStyle
  onSaveMcp: (entry: CanonicalMcpEntry) => Promise<void>
  onToggleMcp?: (entry: CanonicalMcpEntry, enabled: boolean) => Promise<void>
  onDeleteMcp: (serverId: string) => Promise<void>
  onImportDiscovered: (assetId: string) => Promise<void>
  onReplaceDuplicate: (assetId: string) => Promise<void>
  onSetDiscoveredIgnored: (assetId: string, ignored: boolean) => Promise<void>
  onSetDiscoveredIgnoredBatch?: (assetIds: string[], ignored: boolean) => Promise<void>
}

export const McpsView: React.FC<McpsViewProps> = ({
  mcps,
  compatibility,
  syncingIds,
  discoveredMcps,
  groupsConfig,
  onChangeGroups,
  density,
  onDensityChange,
  appearanceStyle = 'classic',
  onSaveMcp,
  onToggleMcp,
  onDeleteMcp,
  onImportDiscovered,
  onReplaceDuplicate,
  onSetDiscoveredIgnored,
  onSetDiscoveredIgnoredBatch
}) => {
  const confirmDelete = useConfirmDelete()
  const requestDeleteMcp = (server: CanonicalMcpEntry, trigger: HTMLButtonElement): void => {
    confirmDelete(
      {
        title: 'Delete MCP server?',
        description: (
          <>
            Permanently delete MCP server <strong>{server.id}</strong> from your central
            configuration.
          </>
        ),
        confirmLabel: 'Delete',
        errorMessage: 'Failed to delete MCP server',
        onConfirm: () => onDeleteMcp(server.id)
      },
      trigger
    )
  }

  const sortedMcps = mcps
    .slice()
    .sort((a, b) => compareNames(a.id, b.id))
  const visibleDiscovered = discoveredMcps.filter((a) => !a.ignored)
  const hiddenDiscovered = discoveredMcps.filter((a) => a.ignored)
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
  const [importingId, setImportingId] = useState<string | null>(null)
  const [replacingId, setReplacingId] = useState<string | null>(null)
  const [hidingAllBuiltIn, setHidingAllBuiltIn] = useState(false)
  const [statusFilter, setStatusFilter] = useState<EnabledStatusFilter>('all')
  const [showModal, setShowModal] = useState(false)

  const enabledCount = sortedMcps.filter((m) => m.enabled).length
  const statusCounts = {
    all: sortedMcps.length,
    enabled: enabledCount,
    disabled: sortedMcps.length - enabledCount
  }
  const filteredMcps = filterByEnabledStatus(sortedMcps, statusFilter, (server) => server.enabled)
  const [id, setId] = useState('')
  const [transport, setTransport] = useState<'stdio' | 'http' | 'sse'>('stdio')
  const [command, setCommand] = useState('')
  const [argsText, setArgsText] = useState('')
  const [url, setUrl] = useState('')
  const [envText, setEnvText] = useState('')

  const openNew = (): void => {
    setId('')
    setTransport('stdio')
    setCommand('')
    setArgsText('')
    setUrl('')
    setEnvText('')
    setShowModal(true)
  }

  const openEdit = (entry: CanonicalMcpEntry): void => {
    setId(entry.id)
    setTransport(entry.transport)
    setCommand(entry.command ?? '')
    setArgsText((entry.args ?? []).join(' '))
    setUrl(entry.url ?? '')
    setEnvText(
      Object.entries(entry.env ?? {})
        .map(([k, v]) => `${k}=${v}`)
        .join('\n')
    )
    setShowModal(true)
  }

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const env: Record<string, string> = {}
    for (const line of envText.split(/\r?\n/)) {
      const idx = line.indexOf('=')
      if (idx > 0) {
        const key = line.slice(0, idx).trim()
        const val = line.slice(idx + 1).trim()
        if (key) env[key] = val
      }
    }

    await onSaveMcp({
      id: id.trim(),
      transport,
      command: transport === 'stdio' ? command.trim() : undefined,
      args:
        transport === 'stdio' && argsText.trim()
          ? argsText.trim().split(/\s+/)
          : [],
      url: transport !== 'stdio' ? url.trim() : undefined,
      env,
      enabled: true
    })
    setShowModal(false)
  }

  const isTabular = appearanceStyle === 'tabular'

  return (
    <div className={isTabular ? 'space-y-4' : 'space-y-5'}>
      {isTabular ? (
        <TabularHeaderBar
          title="MCP Servers"
          leftExtra={
            <Tooltip content={`${enabledCount} of ${sortedMcps.length} enabled`}>
              <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-white/[0.05] text-slate-400 border border-white/[0.08] tabular-nums">
                {enabledCount}/{sortedMcps.length}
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
                tooltip="Add MCP server"
                onClick={openNew}
              >
                <PlusIcon size={15} />
              </IconButton>
            </>
          }
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold text-white">MCP Servers</h1>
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
              <FolderPlusIcon size={15} className="text-indigo-400" />
            </IconButton>
            <IconButton
              variant="primary"
              size="md"
              tooltip="Add MCP server"
              onClick={openNew}
            >
              <PlusIcon size={15} />
            </IconButton>
          </div>
        </div>
      )}

      <GroupedAssetSection
        section="mcps"
        items={filteredMcps}
        getItemId={(server) => server.id}
        getSearchText={(item) => [item.transport, item.command, item.url].join(" ")}
        config={groupsConfig}
        density={density}
        appearanceStyle={appearanceStyle}
        tabularColumns={MCPS_TABULAR_COLUMNS}
        normalLayout="list"
        hideEmptyGroups={statusFilter !== 'all'}
        onChangeConfig={onChangeGroups}
        createTriggerRef={createGroupRef}
        collapseControlRef={collapseGroupsRef}
        renderItem={(server, { moveControl, dragProps, depth, gridTemplate }) => {
          const notes = server.enabled ? compatibility?.filter((note) => note.assetId === server.id) ?? [] : []
          if (isTabular && gridTemplate) {
            const commandText =
              server.transport === 'stdio'
                ? `${server.command ?? ''} ${(server.args ?? []).join(' ')}`.trim()
                : (server.url ?? '')
            return (
              <TabularRow
                gridTemplate={gridTemplate}
                dragProps={dragProps}
                enabled={server.enabled}
                density={density}
              >
                <div
                  style={{ paddingLeft: depth * 16 }}
                  className={`flex ${
                    density === 'compact' ? 'items-center' : 'items-start'
                  } gap-2 min-w-0`}
                >
                  <PlugIcon
                    size={13}
                    className={`${configRowIconClass(server.enabled)} ${
                      density === 'compact' ? '' : 'mt-0.5'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-medium text-slate-50 truncate">
                        {server.id}
                      </span>
                      {notes.length > 0 && (
                        <Tooltip
                          content={notes.map((n) => `${n.harnessName}: ${n.reason}`).join(' · ')}
                        >
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                            <AlertTriangleIcon size={10} />
                            {notes.length}
                          </span>
                        </Tooltip>
                      )}
                      {density === 'compact' && commandText && (
                        <span className="text-[10.5px] font-mono text-slate-500 truncate min-w-0 flex-1">
                          {server.transport === 'stdio'
                            ? commandText
                            : server.url && <LocationLink url={server.url} hideCopy />}
                        </span>
                      )}
                    </div>
                    {density !== 'compact' && commandText && (
                      <div
                        className={`text-[10.5px] font-mono text-slate-500 leading-snug ${
                          density === 'expanded' ? 'break-all mt-0.5' : 'truncate'
                        }`}
                      >
                        {server.transport === 'stdio'
                          ? commandText
                          : server.url && (
                              <LocationLink
                                url={server.url}
                                hideCopy
                                wrap={density === 'expanded'}
                              />
                            )}
                      </div>
                    )}
                    {density === 'expanded' && server.env && Object.keys(server.env).length > 0 && (
                      <div className="text-[10.5px] font-mono text-slate-500 mt-1">
                        Env: {Object.keys(server.env).join(', ')}
                      </div>
                    )}
                    {notes.length > 0 && (
                      <div className="mt-1">
                        <CompatibilityNotes notes={notes} />
                      </div>
                    )}
                  </div>
                </div>

                <div className="min-w-0">
                  <span
                    className={`font-mono text-[10.5px] ${
                      server.enabled ? 'text-slate-400' : 'text-slate-600'
                    }`}
                  >
                    {server.enabled ? server.transport : 'disabled'}
                  </span>
                </div>

                <TabularActions>
                  {moveControl}
                  {commandText && (
                    <CopyUrlButton
                      url={commandText}
                      tooltip={server.transport === 'stdio' ? 'Copy command' : 'Copy URL'}
                      copiedTooltip="Copied!"
                      size="xs"
                      iconSize={13}
                    />
                  )}
                  <IconButton
                    size="xs"
                    tooltip="Edit MCP server"
                    onClick={() => openEdit(server)}
                  >
                    <PencilIcon size={13} />
                  </IconButton>
                  <IconButton
                    size="xs"
                    variant="danger"
                    tooltip="Delete MCP server"
                    aria-label={`Delete ${server.id}`}
                    onClick={(e) => requestDeleteMcp(server, e.currentTarget)}
                  >
                    <TrashIcon size={13} />
                  </IconButton>
                </TabularActions>

                <TabularActiveCell
                  checked={server.enabled}
                  syncing={syncingIds?.has(server.id)}
                  tooltip={server.enabled ? 'Disable server' : 'Enable server'}
                  ariaLabel={`Toggle ${server.id}`}
                  onToggle={() =>
                    void (onToggleMcp
                      ? onToggleMcp(server, !server.enabled)
                      : onSaveMcp({ ...server, enabled: !server.enabled }))
                  }
                />
              </TabularRow>
            )
          }
          if (density === 'compact') {
            return (
              <div
                {...dragProps}
                className={`px-3.5 py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 transition-opacity ${
                  server.enabled ? '' : 'opacity-60 hover:opacity-90'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-xs font-semibold text-white whitespace-nowrap shrink-0">
                    {server.id}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 shrink-0">
                    {server.transport}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 truncate min-w-0 flex-1">
                    {server.transport === 'stdio'
                      ? `${server.command ?? ''} ${(server.args ?? []).join(' ')}`.trim()
                      : server.url && <LocationLink url={server.url} />}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {moveControl}
                  <IconButton
                    size="xs"
                    tooltip="Edit MCP server"
                    onClick={() => openEdit(server)}
                  >
                    <PencilIcon size={13} />
                  </IconButton>
                  <IconButton
                    size="xs"
                    variant="danger"
                    tooltip="Delete MCP server"
                    aria-label={`Delete ${server.id}`}
                    onClick={(e) => requestDeleteMcp(server, e.currentTarget)}
                  >
                    <TrashIcon size={14} />
                  </IconButton>
                  <InlineSyncIndicator syncing={syncingIds?.has(server.id)} className="ml-0.5" />
                  <Tooltip content={server.enabled ? 'Disable server' : 'Enable server'}>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={server.enabled}
                      aria-label={`Toggle ${server.id}`}
                      onClick={() =>
                        void (onToggleMcp
                          ? onToggleMcp(server, !server.enabled)
                          : onSaveMcp({ ...server, enabled: !server.enabled }))
                      }
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ml-1 ${
                        server.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                      }`}
                    >
                      <motion.span
                        initial={false}
                        animate={{ x: server.enabled ? 18 : 4 }}
                        transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                        className="inline-block h-3.5 w-3.5 rounded-full bg-white"
                      />
                    </button>
                  </Tooltip>
                </div>
                {notes.length > 0 && (
                  <div className="w-full"><CompatibilityNotes notes={notes} /></div>
                )}
              </div>
            )
          }

          return (
            <div
              {...dragProps}
              className={`rounded-xl border border-slate-800 bg-[#0e121c] ${
                density === 'expanded' ? 'p-5' : 'p-4'
              } flex items-center justify-between gap-4 hover:border-slate-700 transition-colors ${
                server.enabled ? '' : 'opacity-65 hover:opacity-90'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white">{server.id}</span>
                  <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                    {server.transport}
                  </span>
                  {!server.enabled && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">
                      Disabled
                    </span>
                  )}
                </div>
                <div
                  className={`text-xs font-mono text-slate-400 ${
                    density === 'expanded' ? 'break-all' : 'truncate'
                  }`}
                >
                  {server.transport === 'stdio'
                    ? `${server.command ?? ''} ${(server.args ?? []).join(' ')}`.trim()
                    : server.url && <LocationLink url={server.url} />}
                </div>
                {density === 'expanded' && server.env && Object.keys(server.env).length > 0 && (
                  <div className="text-[11px] font-mono text-slate-500 pt-1">
                    Env: {Object.keys(server.env).join(', ')}
                  </div>
                )}
                <CompatibilityNotes notes={notes} />
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {moveControl}
                <IconButton
                  size="sm"
                  tooltip="Edit MCP server"
                  onClick={() => openEdit(server)}
                >
                  <PencilIcon size={14} />
                </IconButton>
                <InlineSyncIndicator syncing={syncingIds?.has(server.id)} />
                <Tooltip content={server.enabled ? 'Disable server' : 'Enable server'}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={server.enabled}
                    aria-label={`Toggle ${server.id}`}
                    onClick={() =>
                      void (onToggleMcp
                        ? onToggleMcp(server, !server.enabled)
                        : onSaveMcp({ ...server, enabled: !server.enabled }))
                    }
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer mx-0.5 ${
                      server.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                    }`}
                  >
                    <motion.span
                      initial={false}
                      animate={{ x: server.enabled ? 18 : 4 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                      className="inline-block h-3.5 w-3.5 rounded-full bg-white"
                    />
                  </button>
                </Tooltip>
                <IconButton
                  size="sm"
                  variant="danger"
                  tooltip="Delete MCP server"
                  aria-label={`Delete ${server.id}`}
                  onClick={(e) => requestDeleteMcp(server, e.currentTarget)}
                >
                  <TrashIcon size={14} />
                </IconButton>
              </div>
            </div>
          )
        }}
      />

      {sortedMcps.length === 0 && groupsConfig.groups.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
          <PlugIcon size={32} className="text-slate-600 mx-auto" />
          <div className="text-sm font-medium text-slate-300">No MCP servers yet</div>
        </div>
      )}

      {sortedMcps.length > 0 && filteredMcps.length === 0 && (
        <FadeSlide>
          <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-8 text-center text-xs text-slate-400">
            No {statusFilter} MCP servers.
          </div>
        </FadeSlide>
      )}

      <AnimatePresence>
        {visibleDiscovered.length > 0 && (
          <FadeSlide key="discovered-mcps" className="space-y-3 pt-2">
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
                      : 'border-indigo-500/25 bg-[#101522]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white">{asset.displayName}</span>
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
                          Duplicate of Central
                        </span>
                      )}
                      {asset.duplicateHarnesses && asset.duplicateHarnesses.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                          <CopyIcon size={12} />
                          Also in {asset.duplicateHarnesses.join(', ')}
                        </span>
                      )}
                    </div>
                    {asset.isBuiltIn && (
                      <BuiltInAssetNotice
                        harnessName={asset.harnessName}
                        reason={asset.builtInReason}
                      />
                    )}
                    <div className="text-xs font-mono text-slate-400 truncate">
                      {asset.detail && /^https?:\/\//i.test(asset.detail) ? (
                        <LocationLink url={asset.detail} />
                      ) : (asset.detail || asset.description)}
                    </div>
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
                          : 'Ignore (keep local)'
                      }
                      onClick={() => void onSetDiscoveredIgnored(asset.id, true)}
                    >
                      <EyeOffIcon size={15} />
                    </IconButton>
                    <DeleteDiscoveredButton asset={asset} />
                    {asset.canReplace && (
                      <IconButton
                        size="md"
                        variant="subtle"
                        disabled={replacingId === asset.id}
                        tooltip={replacingId === asset.id ? 'Replacing…' : 'Replace with central'}
                        className="border-cyan-500/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 hover:border-cyan-400/40"
                        onClick={async () => {
                          setReplacingId(asset.id)
                          try {
                            await onReplaceDuplicate(asset.id)
                          } finally {
                            setReplacingId(null)
                          }
                        }}
                      >
                        {replacingId === asset.id ? (
                          <RefreshCwIcon size={15} animate />
                        ) : (
                          <LinkIcon size={15} />
                        )}
                      </IconButton>
                    )}
                    {asset.canImport && (
                      <IconButton
                        size="md"
                        variant={asset.isBuiltIn ? 'subtle' : 'primary'}
                        disabled={importingId === asset.id}
                        tooltip={
                          importingId === asset.id
                            ? 'Importing…'
                            : asset.isBuiltIn
                              ? 'Import to central (not recommended for built-in)'
                              : 'Import to central'
                        }
                        onClick={async () => {
                          setImportingId(asset.id)
                          try {
                            await onImportDiscovered(asset.id)
                          } finally {
                            setImportingId(null)
                          }
                        }}
                      >
                        {importingId === asset.id ? (
                          <RefreshCwIcon size={15} animate />
                        ) : (
                          <FolderInputIcon size={15} />
                        )}
                      </IconButton>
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
        onRestore={(itemId) => onSetDiscoveredIgnored(itemId, false)}
        onImport={(itemId) => onImportDiscovered(itemId)}
      />

      <AnimatedModal
        open={showModal}
        onClose={() => setShowModal(false)}
        maxWidthClass="max-w-lg"
        ariaLabel="Configure MCP Server"
      >
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
            <h3 className="text-sm font-semibold text-white">Configure MCP Server</h3>
            <IconButton
              size="xs"
              tooltip="Close"
              onClick={() => setShowModal(false)}
            >
              <XIcon size={16} />
            </IconButton>
          </div>
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Server ID</label>
                <input
                  required
                  value={id}
                  onChange={(e) => setId(e.target.value)}
                  placeholder="github"
                  className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Transport</label>
                <Select
                  options={TRANSPORT_OPTIONS}
                  value={transport}
                  onChange={(v) => setTransport(v as 'stdio' | 'http' | 'sse')}
                  ariaLabel="Transport"
                  className="w-full py-2"
                />
              </div>
            </div>

            {transport === 'stdio' ? (
              <FadeSlide key="stdio" direction="up" distance={4} duration={0.11} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Command</label>
                    <input
                      required
                      value={command}
                      onChange={(e) => setCommand(e.target.value)}
                      placeholder="npx"
                      className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Arguments
                    </label>
                    <input
                      value={argsText}
                      onChange={(e) => setArgsText(e.target.value)}
                      placeholder="-y @modelcontextprotocol/server-github"
                      className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                    />
                  </div>
                </FadeSlide>
              ) : (
                <FadeSlide key="remote" direction="up" distance={4} duration={0.11}>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Server URL</label>
                    <input
                      required
                      type="url"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://mcp.example.com/sse"
                      className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                    />
                  </div>
                </FadeSlide>
              )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Environment <span className="text-slate-500">(KEY=VALUE)</span>
              </label>
              <textarea
                rows={3}
                value={envText}
                onChange={(e) => setEnvText(e.target.value)}
                placeholder="GITHUB_TOKEN=ghp_..."
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
          </div>
          <div className="px-5 py-3.5 border-t border-slate-800 bg-[#0e121c] flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowModal(false)}
              className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      </AnimatedModal>
    </div>
  )
}
