import { LocationLink } from './ui/LocationLink'
import React, { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Info } from 'lucide-react'
import {
  CheckCircleIcon,
  FolderOpenIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
  XIcon
} from './icons/AnimatedIcons'
import {
  AnimatedModal,
  Collapsible,
  FadeSlide,
  IconButton,
  InlineSyncIndicator,
  Select,
  Tooltip,
  useConfirmDelete,
  type SelectOption
} from './ui'
import type { CustomHarnessDefinition, HarnessCategory, HarnessStatus, McpFormatKind } from '@shared/ipc'
import { ViewDensityToggle, type ViewDensity } from './ViewDensityToggle'
import {
  StatusFilterToggle,
  filterByEnabledStatus,
  type EnabledStatusFilter
} from './StatusFilterToggle'
import { HarnessVersionBadge } from './HarnessVersionBadge'
import { HarnessLogo } from './HarnessLogo'
import {
  formatOutOfSyncSummary,
  getOutOfSyncActiveHarnesses,
  getVersionWarningFingerprint
} from '../utils/harnessVersionWarnings'

const MCP_FORMAT_OPTIONS: SelectOption[] = [
  { value: 'mcpServers-json', label: 'Standard JSON (mcpServers)' },
  { value: 'vscode-servers-json', label: 'VS Code JSON (servers)' },
  { value: 'opencode-mcp-json', label: 'OpenCode JSON (mcp)' },
  { value: 'codex-toml', label: 'Codex TOML (mcp_servers)' },
  { value: 'goose-yaml', label: 'Goose YAML (extensions)' }
]

interface HarnessesViewProps {
  harnesses: HarnessStatus[]
  pendingHarnesses: ReadonlyMap<string, boolean>
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  onToggle: (harnessId: string, enabled: boolean) => Promise<void>
  onAddCustom: (def: Omit<CustomHarnessDefinition, 'id'>) => Promise<void>
  onRemoveCustom: (harnessId: string) => Promise<void>
  onOpenPath: (p: string) => Promise<void>
  onPickDirectory: () => Promise<string | null>
}

export const HarnessesView: React.FC<HarnessesViewProps> = ({
  harnesses,
  pendingHarnesses,
  density,
  onDensityChange,
  onToggle,
  onAddCustom,
  onRemoveCustom,
  onOpenPath,
  onPickDirectory
}) => {
  const confirmDelete = useConfirmDelete()
  const requestRemoveCustomHarness = (
    harness: HarnessStatus,
    trigger: HTMLButtonElement
  ): void => {
    confirmDelete(
      {
        title: 'Remove custom harness?',
        description: (
          <>
            Remove custom harness <strong>{harness.name}</strong> from your configuration. Existing
            files in its folders will stay untouched.
          </>
        ),
        confirmLabel: 'Remove',
        errorMessage: 'Failed to remove custom harness',
        onConfirm: () => onRemoveCustom(harness.id)
      },
      trigger
    )
  }

  const [filter, setFilter] = useState<'all' | 'detected' | HarnessCategory>('all')
  const [statusFilter, setStatusFilter] = useState<EnabledStatusFilter>('all')
  const [query, setQuery] = useState('')
  const [showAddModal, setShowAddModal] = useState(false)
  const [dismissedVersionFingerprint, setDismissedVersionFingerprint] = useState<string | null>(
    null
  )

  // Custom harness form state
  const [customName, setCustomName] = useState('')
  const [customSkillsPath, setCustomSkillsPath] = useState('')
  const [customMcpPath, setCustomMcpPath] = useState('')
  const [customMcpFormat, setCustomMcpFormat] = useState<McpFormatKind>('mcpServers-json')
  const [customInstructionsPath, setCustomInstructionsPath] = useState('')
  const [customAgentsPath, setCustomAgentsPath] = useState('')
  const placeholderBase =
    window.api.platform === 'win32' ? 'C:\\Users\\you\\.my-agent\\' : '/Users/you/.my-agent/'

  const enabledCount = harnesses.filter((h) => h.enabled).length
  const statusCounts = {
    all: harnesses.length,
    enabled: enabledCount,
    disabled: harnesses.length - enabledCount
  }

  const outOfSyncActive = getOutOfSyncActiveHarnesses(harnesses)
  const versionWarningFingerprint = getVersionWarningFingerprint(outOfSyncActive)
  const versionSummary = formatOutOfSyncSummary(outOfSyncActive)
  const showVersionWarning =
    outOfSyncActive.length > 0 && dismissedVersionFingerprint !== versionWarningFingerprint

  const filtered = filterByEnabledStatus(harnesses, statusFilter, (h) => h.enabled)
    .map((h) => ({ ...h, enabled: pendingHarnesses.get(h.id) ?? h.enabled }))
    .filter((h) => {
      if (filter === 'detected') return h.detected
      if (filter !== 'all') return h.category === filter
      return true
    })
    .filter((h) => {
      if (!query.trim()) return true
      const q = query.toLowerCase()
      return h.name.toLowerCase().includes(q) || h.skillsPath.toLowerCase().includes(q)
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

  const groups = statusFilter === 'all'
    ? [
        { heading: 'Enabled and detected', items: filtered.filter((h) => h.enabled && h.detected) },
        { heading: 'Disabled or undetected', items: filtered.filter((h) => !h.enabled || !h.detected) }
      ]
    : [{ heading: null, items: filtered }]

  const handleCreateCustom = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!customName.trim() || !customSkillsPath.trim()) return
    await onAddCustom({
      name: customName.trim(),
      skillsPath: customSkillsPath.trim(),
      mcpConfigPath: customMcpPath.trim() || undefined,
      mcpFormat: customMcpPath.trim() ? customMcpFormat : 'none',
      instructionsPath: customInstructionsPath.trim() || undefined,
      agentsPath: customAgentsPath.trim() || undefined
    })
    setCustomName('')
    setCustomSkillsPath('')
    setCustomMcpPath('')
    setCustomInstructionsPath('')
    setCustomAgentsPath('')
    setShowAddModal(false)
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-white">Harnesses</h1>
        <IconButton
          variant="primary"
          size="md"
          tooltip="Add custom harness"
          onClick={() => setShowAddModal(true)}
        >
          <PlusIcon size={15} />
        </IconButton>
      </div>

      {/* Subtle dismissible version info panel */}
      <AnimatePresence>
        {showVersionWarning && (
          <FadeSlide
            key={versionWarningFingerprint}
            direction="down"
            distance={6}
            duration={0.16}
          >
            <div className="rounded-xl border border-sky-500/25 bg-sky-500/[0.07] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Info className="w-4 h-4 shrink-0 text-sky-400" aria-hidden="true" />
                <div className="min-w-0 text-xs leading-snug">
                  <span className="font-medium text-sky-100">{versionSummary.headline}</span>
                  {versionSummary.detail && (
                    <span className="text-sky-200/75 ml-1.5">
                      {outOfSyncActive.length > 1 ? `· ${versionSummary.detail}` : versionSummary.detail}
                    </span>
                  )}
                </div>
              </div>
              <IconButton
                tooltip="Dismiss"
                variant="info"
                size="xs"
                onClick={() => setDismissedVersionFingerprint(versionWarningFingerprint)}
                className="shrink-0"
              >
                <XIcon size={13} />
              </IconButton>
            </div>
          </FadeSlide>
        )}
      </AnimatePresence>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', `All (${harnesses.length})`],
              ['detected', `Detected (${harnesses.filter((h) => h.detected).length})`],
              ['cli', 'CLI Agents'],
              ['ide', 'IDEs'],
              ['extension', 'Extensions'],
              ['custom', 'Custom']
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                filter === key
                  ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                  : 'bg-slate-900/80 text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusFilterToggle
            value={statusFilter}
            onChange={setStatusFilter}
            counts={statusCounts}
          />
          <ViewDensityToggle value={density} onChange={onDensityChange} />
          <div className="relative">
            <span className="text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none inline-flex">
              <SearchIcon size={14} />
            </span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter…"
              className="pl-8 pr-3 py-1.5 w-44 rounded-lg bg-slate-900/90 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60 transition-colors"
            />
          </div>
        </div>
      </div>

      {/* Harness list / grid */}
      {filtered.length === 0 ? (
        <FadeSlide key="empty-harnesses" direction="up" distance={4} duration={0.11}>
          <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-8 text-center text-xs text-slate-400">
            {statusFilter === 'enabled'
              ? 'No enabled harnesses match the current filters.'
              : statusFilter === 'disabled'
                ? 'No disabled harnesses match the current filters.'
                : 'No harnesses match the current filters.'}
          </div>
        </FadeSlide>
      ) : groups.filter(({ items }) => items.length > 0).map(({ heading, items }) => (
        <FadeSlide key={`${heading ?? 'filtered'}-${density}`} direction="up" distance={4} duration={0.11}>
          {heading && <h2 className="mb-2 text-xs font-medium text-slate-400">{heading}</h2>}
          {density === 'compact' ? (
            <div className="rounded-xl border border-slate-800/90 bg-[#0e121c] divide-y divide-slate-800/70 overflow-hidden">
              {items.map((h) => (
                <div
                  key={h.id}
                  className={`px-3.5 py-2 flex items-center justify-between gap-3 transition-colors ${
                    h.enabled ? 'bg-[#111726]/70' : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <HarnessLogo harnessId={h.id} name={h.name} size={16} />
                    <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                      {h.name}
                    </span>
                    {h.enabled && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 shrink-0">
                        Synced
                      </span>
                    )}
                    {h.detected && !h.isCustom && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                        Detected
                      </span>
                    )}
                    <HarnessVersionBadge versionInfo={h.versionInfo} compact />
                    {h.conflictCount > 0 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25 shrink-0">
                        {h.conflictCount} conflict{h.conflictCount === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-500 hidden md:inline">
                      {h.syncedSkillCount}/{h.existingSkillCount} skills
                    </span>
                    <IconButton
                      size="xs"
                      tooltip="Open config folder"
                      onClick={() => void onOpenPath(h.configRootPath ?? h.skillsPath)}
                    >
                      <FolderOpenIcon size={14} />
                    </IconButton>
                    {h.isCustom && (
                      <IconButton
                        size="xs"
                        variant="danger"
                        tooltip="Remove custom harness"
                        aria-label={`Remove custom harness ${h.name}`}
                        onClick={(e) => requestRemoveCustomHarness(h, e.currentTarget)}
                      >
                        <TrashIcon size={14} />
                      </IconButton>
                    )}
                    <InlineSyncIndicator syncing={pendingHarnesses.has(h.id)} />
                    <Tooltip content={h.enabled ? 'Disable sync' : 'Enable sync'}>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={h.enabled}
                        disabled={pendingHarnesses.has(h.id)}
                        aria-label={`Toggle ${h.name}`}
                        onClick={() => void onToggle(h.id, !h.enabled)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          h.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                        }`}
                      >
                        <motion.span
                          initial={false}
                          animate={{ x: h.enabled ? 18 : 4 }}
                          transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                          className="inline-block h-3.5 w-3.5 rounded-full bg-white"
                        />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className={density === 'expanded' ? 'space-y-3' : 'grid grid-cols-1 lg:grid-cols-2 gap-3'}>
              {items.map((h) => (
                <div
                  key={h.id}
                  className={`rounded-xl border p-4 transition-all ${
                    h.enabled
                      ? 'border-indigo-500/35 bg-[#111726]'
                      : 'border-slate-800/90 bg-[#0e121c]/80 opacity-85 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <HarnessLogo harnessId={h.id} name={h.name} size={18} />
                        <span className="text-sm font-semibold text-white">{h.name}</span>
                        {h.enabled && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                            <CheckCircleIcon size={12} />
                            Synced
                          </span>
                        )}
                        {h.detected && !h.isCustom && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                            Detected
                          </span>
                        )}
                        <HarnessVersionBadge versionInfo={h.versionInfo} />
                        {h.conflictCount > 0 && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25">
                            {h.conflictCount} conflict{h.conflictCount === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                      <div className="mt-2 space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                          <span className="text-slate-500">Skills:</span>
                          <LocationLink path={h.skillsPath} />
                        </div>
                        {h.mcpConfigPath && (
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                            <span className="text-slate-500">MCP:</span>
                            <LocationLink path={h.mcpConfigPath} />
                          </div>
                        )}
                        {h.instructionsPath && (
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                            <span className="text-slate-500">Instructions:</span>
                            <LocationLink path={h.instructionsPath} />
                          </div>
                        )}
                        {h.agentsPath && (
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                            <span className="text-slate-500">Agents:</span>
                            <LocationLink path={h.agentsPath} />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Toggle */}
                    <InlineSyncIndicator syncing={pendingHarnesses.has(h.id)} />
                    <Tooltip content={h.enabled ? 'Disable sync' : 'Enable sync'}>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={h.enabled}
                        disabled={pendingHarnesses.has(h.id)}
                        aria-label={`Toggle ${h.name}`}
                        onClick={() => void onToggle(h.id, !h.enabled)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          h.enabled ? 'bg-indigo-500' : 'bg-slate-700'
                        }`}
                      >
                        <motion.span
                          initial={false}
                          animate={{ x: h.enabled ? 18 : 4 }}
                          transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                          className="inline-block h-3.5 w-3.5 rounded-full bg-white"
                        />
                      </button>
                    </Tooltip>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-800/70 flex items-center justify-between text-[11px] text-slate-400">
                    <div className="flex items-center gap-3">
                      <span>{h.syncedSkillCount} linked</span>
                      <span>·</span>
                      <span>{h.existingSkillCount} in folder</span>
                      {h.mcpFormat !== 'none' && (
                        <>
                          <span>·</span>
                          <span className="font-mono text-slate-500">{h.mcpFormat}</span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <IconButton
                        size="xs"
                        tooltip="Open config folder"
                        onClick={() => void onOpenPath(h.configRootPath ?? h.skillsPath)}
                      >
                        <FolderOpenIcon size={14} />
                      </IconButton>
                      {h.isCustom && (
                        <IconButton
                          size="xs"
                          variant="danger"
                          tooltip="Remove custom harness"
                          aria-label={`Remove custom harness ${h.name}`}
                          onClick={(e) => requestRemoveCustomHarness(h, e.currentTarget)}
                        >
                          <TrashIcon size={14} />
                        </IconButton>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </FadeSlide>
      ))}

      {/* Add Custom Harness Modal */}
      <AnimatedModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        maxWidthClass="max-w-md"
        ariaLabel="Add Custom Harness"
      >
        <form
          onSubmit={(e) => void handleCreateCustom(e)}
          className="rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
            <h3 className="text-sm font-semibold text-white">Add Custom Harness</h3>
            <IconButton
              size="xs"
              tooltip="Close"
              onClick={() => setShowAddModal(false)}
            >
              <XIcon size={16} />
            </IconButton>
          </div>
          <div className="p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Name
              </label>
              <input
                required
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="My Custom Agent"
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Skills Directory
              </label>
              <div className="flex gap-2">
                <input
                  required
                  value={customSkillsPath}
                  onChange={(e) => setCustomSkillsPath(e.target.value)}
                  placeholder={`${placeholderBase}skills`}
                  className="flex-1 rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                />
                <IconButton
                  variant="subtle"
                  size="md"
                  tooltip="Browse folder"
                  onClick={async () => {
                    const picked = await onPickDirectory()
                    if (picked) setCustomSkillsPath(picked)
                  }}
                >
                  <FolderOpenIcon size={15} />
                </IconButton>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Instructions File <span className="text-slate-500">(optional)</span>
              </label>
              <input
                value={customInstructionsPath}
                onChange={(e) => setCustomInstructionsPath(e.target.value)}
                placeholder={`${placeholderBase}AGENTS.md`}
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Agents Directory <span className="text-slate-500">(optional)</span>
              </label>
              <input
                value={customAgentsPath}
                onChange={(e) => setCustomAgentsPath(e.target.value)}
                placeholder={`${placeholderBase}agents`}
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                MCP Config Path <span className="text-slate-500">(optional)</span>
              </label>
              <input
                value={customMcpPath}
                onChange={(e) => setCustomMcpPath(e.target.value)}
                placeholder={`${placeholderBase}mcp.json`}
                className="w-full rounded-lg bg-[#0b0e14] border border-slate-800 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
              />
            </div>
            <Collapsible open={Boolean(customMcpPath.trim())}>
              <div className="pt-0.5">
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  MCP Format
                </label>
                <Select
                  options={MCP_FORMAT_OPTIONS}
                  value={customMcpFormat}
                  onChange={(v) => setCustomMcpFormat(v as McpFormatKind)}
                  ariaLabel="MCP Config Format"
                  className="w-full py-2"
                />
              </div>
            </Collapsible>
          </div>
          <div className="px-5 py-3.5 border-t border-slate-800 bg-[#0e121c] flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddModal(false)}
              className="px-3.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
            >
              Add &amp; Enable
            </button>
          </div>
        </form>
      </AnimatedModal>
    </div>
  )
}
