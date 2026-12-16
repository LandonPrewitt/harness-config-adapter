import React, { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { ConflictResolutionAction, SyncPlanItem, SyncPlanPreview } from '@shared/ipc'
import { AnimatedModal, Collapsible, FadeSlide, IconButton, Tooltip } from './ui'
import {
  AlertTriangleIcon,
  ArchiveRestoreIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DownloadIcon,
  EyeOffIcon,
  IconHoverContext,
  PlusIcon,
  RefreshCwIcon,
  XIcon
} from './icons/AnimatedIcons'

interface SyncPreviewModalProps {
  plan: SyncPlanPreview | null
  applying: boolean
  onConfirm: () => Promise<void>
  onResolveConflict: (conflictId: string, action: ConflictResolutionAction) => Promise<void>
  onClose: () => void
}

type PreviewFilter = 'all' | 'create' | 'update' | 'unchanged' | 'conflict' | 'skip'

function getActionBadgeLabel(item: SyncPlanItem): string {
  switch (item.action) {
    case 'create':
      if (item.kind === 'skill' || item.kind === 'agent') return 'Link to harness'
      if (item.kind === 'plugin') return 'Sync plugin'
      if (item.kind === 'mcp') return 'Add server'
      return 'Append block'
    case 'update':
      if (item.kind === 'skill' || item.kind === 'agent') return 'Refresh link'
      if (item.kind === 'plugin') return 'Update plugin'
      if (item.kind === 'mcp') return 'Update server'
      return 'Update block'
    case 'remove':
      if (item.kind === 'skill' || item.kind === 'agent') return 'Unlink'
      if (item.kind === 'plugin') return 'Remove plugin'
      if (item.kind === 'mcp') return 'Remove server'
      return 'Remove block'
    case 'conflict':
      return 'Conflict (skipped)'
    case 'skip':
      return 'Skipped'
    case 'unchanged':
      return 'Up to date'
  }
}

function getActionDescription(item: SyncPlanItem): string {
  switch (item.action) {
    case 'create':
      if (item.kind === 'skill' || item.kind === 'agent') {
        return `Link into ${item.harnessName} from central library.`
      }
      if (item.kind === 'plugin') {
        return `Adapt and copy plugin into ${item.harnessName}.`
      }
      if (item.kind === 'mcp') {
        return `Add server entry to ${item.harnessName}.`
      }
      return `Append managed instructions block.`
    case 'update':
      if (item.kind === 'skill' || item.kind === 'agent') {
        return `Refresh managed link in ${item.harnessName}.`
      }
      if (item.kind === 'plugin') {
        return `Refresh adapted plugin copy in ${item.harnessName}.`
      }
      if (item.kind === 'mcp') {
        return `Update managed server entry in ${item.harnessName}.`
      }
      return `Refresh managed instructions block.`
    case 'remove':
      if (item.kind === 'skill' || item.kind === 'agent') {
        return `Disabled centrally — unlink from ${item.harnessName}.`
      }
      if (item.kind === 'plugin') {
        return `Disabled centrally — remove plugin copy from ${item.harnessName}.`
      }
      if (item.kind === 'mcp') {
        return `Disabled centrally — remove server entry from ${item.harnessName}.`
      }
      return `Remove managed instructions block.`
    case 'conflict':
      if (item.kind === 'instruction') {
        return `Edited locally in ${item.harnessName} — skipped.`
      }
      return `Local ${item.kind} "${item.assetId}" exists in ${item.harnessName} — skipped.`
    default:
      return item.reason
  }
}

export const SyncPreviewModal: React.FC<SyncPreviewModalProps> = ({
  plan,
  applying,
  onConfirm,
  onResolveConflict,
  onClose
}) => {
  const [filter, setFilter] = useState<PreviewFilter>('all')
  const [showUnchanged, setShowUnchanged] = useState(false)
  const [resolvingKey, setResolvingKey] = useState<string | null>(null)
  const [confirmHovered, setConfirmHovered] = useState(false)

  const lastPlanRef = useRef<SyncPlanPreview | null>(plan)
  if (plan) {
    lastPlanRef.current = plan
  }
  const activePlan = plan ?? lastPlanRef.current

  const handleResolve = async (
    conflictId: string,
    action: ConflictResolutionAction
  ): Promise<void> => {
    setResolvingKey(`${conflictId}:${action}`)
    try {
      await onResolveConflict(conflictId, action)
    } finally {
      setResolvingKey(null)
    }
  }

  const toggleFilter = (next: PreviewFilter): void => {
    setFilter((prev) => (prev === next ? 'all' : next))
  }

  const actionable = activePlan ? activePlan.summary.toCreate + activePlan.summary.toUpdate : 0
  const skippedCount = activePlan ? activePlan.items.filter((i) => i.action === 'skip').length : 0
  const nonUnchangedItems = activePlan ? activePlan.items.filter((i) => i.action !== 'unchanged') : []
  const unchangedItems = activePlan ? activePlan.items.filter((i) => i.action === 'unchanged') : []

  const filteredItems = !activePlan
    ? []
    : filter === 'all'
      ? nonUnchangedItems
      : filter === 'update'
        ? activePlan.items.filter((i) => i.action === 'update' || i.action === 'remove')
        : activePlan.items.filter((i) => i.action === filter)

  const renderItem = (item: SyncPlanItem): React.JSX.Element => {
    const isBusy = resolvingKey !== null && resolvingKey.startsWith(`${item.id}:`)
    return (
      <div
        key={item.id}
        className={`rounded-xl border px-4 py-3 space-y-2.5 ${
          item.action === 'conflict'
            ? 'border-amber-500/35 bg-amber-950/15'
            : 'border-slate-800/80 bg-[#0b0e14]'
        }`}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                {item.kind}
              </span>
              <span className="text-sm font-medium text-slate-100">{item.assetId}</span>
              <span className="text-xs text-slate-500">→ {item.harnessName}</span>
            </div>
            <Tooltip content={item.targetPath} side="top" className="max-w-full">
              <div className="text-[11px] font-mono text-slate-500 truncate mt-1 max-w-full">
                {item.targetPath}
              </div>
            </Tooltip>
            <div className="text-xs text-slate-400 mt-0.5">{getActionDescription(item)}</div>
          </div>

          <span
            className={`text-xs font-medium px-2.5 py-1 rounded-full shrink-0 ${
              item.action === 'create'
                ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/25'
                : item.action === 'update'
                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/25'
                  : item.action === 'remove'
                    ? 'bg-rose-500/15 text-rose-300 border border-rose-500/25'
                    : item.action === 'conflict'
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                      : item.action === 'skip'
                        ? 'bg-slate-800 text-slate-300 border border-slate-700'
                        : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
            }`}
          >
            {getActionBadgeLabel(item)}
          </span>
        </div>

        {item.action === 'conflict' && (
          <div className="pt-2 border-t border-amber-500/15 flex flex-wrap items-center gap-1.5">
            <IconButton
              tooltip="Backup local file & replace with central"
              variant="primary"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleResolve(item.id, 'backup-and-replace')}
            >
              {resolvingKey === `${item.id}:backup-and-replace` ? (
                <RefreshCwIcon size={14} animate />
              ) : (
                <ArchiveRestoreIcon size={14} />
              )}
            </IconButton>
            {item.kind !== 'instruction' && item.kind !== 'plugin' && (
              <IconButton
                tooltip="Adopt local version into central store"
                variant="subtle"
                size="sm"
                disabled={isBusy}
                onClick={() => void handleResolve(item.id, 'adopt')}
              >
                {resolvingKey === `${item.id}:adopt` ? (
                  <RefreshCwIcon size={14} animate />
                ) : (
                  <DownloadIcon size={14} />
                )}
              </IconButton>
            )}
            <IconButton
              tooltip="Keep local & skip"
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleResolve(item.id, 'ignore')}
            >
              {resolvingKey === `${item.id}:ignore` ? (
                <RefreshCwIcon size={14} animate />
              ) : (
                <EyeOffIcon size={14} />
              )}
            </IconButton>
          </div>
        )}
      </div>
    )
  }

  return (
    <AnimatedModal
      open={plan !== null}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      ariaLabel="Sync Preview"
    >
      {activePlan && (
        <div className="rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
          <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
            <h2 className="text-base font-semibold text-white">Sync Preview</h2>
            <IconButton tooltip="Close" onClick={onClose}>
              <XIcon size={16} />
            </IconButton>
          </div>

          {/* Clickable Filter Pills */}
          <div className="px-6 py-3 border-b border-slate-800/80 bg-[#0b0e14]/70 flex flex-wrap items-center gap-2 text-xs">
            <Tooltip content="Missing from harness — will be linked or added" side="bottom">
              <button
                type="button"
                onClick={() => toggleFilter('create')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
                  filter === 'create'
                    ? 'bg-indigo-500/30 text-indigo-100 border-indigo-400 ring-1 ring-indigo-400/50'
                    : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25 hover:bg-indigo-500/25'
                }`}
              >
                <PlusIcon size={13} />
                {activePlan.summary.toCreate} to add
              </button>
            </Tooltip>
            <button
              type="button"
              onClick={() => toggleFilter('update')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
                filter === 'update'
                  ? 'bg-sky-500/30 text-sky-100 border-sky-400 ring-1 ring-sky-400/50'
                  : 'bg-sky-500/15 text-sky-300 border-sky-500/25 hover:bg-sky-500/25'
              }`}
            >
              <RefreshCwIcon size={13} />
              {activePlan.summary.toUpdate} to update
            </button>
            <button
              type="button"
              onClick={() => toggleFilter('unchanged')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
                filter === 'unchanged'
                  ? 'bg-emerald-500/25 text-emerald-100 border-emerald-400 ring-1 ring-emerald-400/50'
                  : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20 hover:bg-emerald-500/20'
              }`}
            >
              <CheckCircleIcon size={13} />
              {activePlan.summary.unchanged} up to date
            </button>
            {activePlan.summary.conflicts > 0 && (
              <button
                type="button"
                onClick={() => toggleFilter('conflict')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
                  filter === 'conflict'
                    ? 'bg-amber-500/30 text-amber-100 border-amber-400 ring-1 ring-amber-400/50'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/25 hover:bg-amber-500/25'
                }`}
              >
                <AlertTriangleIcon size={13} />
                {activePlan.summary.conflicts} conflict
                {activePlan.summary.conflicts === 1 ? '' : 's'}
              </button>
            )}
            {skippedCount > 0 && (
              <button
                type="button"
                onClick={() => toggleFilter('skip')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
                  filter === 'skip'
                    ? 'bg-slate-700 text-white border-slate-400 ring-1 ring-slate-400/50'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                }`}
              >
                {skippedCount} skipped
              </button>
            )}
            {filter !== 'all' && (
              <div className="ml-auto">
                <IconButton tooltip="Clear filter" size="xs" onClick={() => setFilter('all')}>
                  <XIcon size={13} />
                </IconButton>
              </div>
            )}
          </div>

          {/* Items list */}
          <div className="p-6 overflow-y-auto space-y-3 flex-1">
            <AnimatePresence mode="wait">
              <FadeSlide key={filter} direction="up" distance={4} duration={0.14}>
                {activePlan.items.length === 0 ? (
                  <div className="text-center py-10 text-sm text-slate-400">
                    Nothing to sync yet.
                  </div>
                ) : filter !== 'all' ? (
                  filteredItems.length === 0 ? (
                    <div className="text-center py-10 text-xs text-slate-400">
                      No matching items.
                    </div>
                  ) : (
                    <div className="space-y-2">{filteredItems.map(renderItem)}</div>
                  )
                ) : (
                  <div className="space-y-3">
                    {nonUnchangedItems.length === 0 ? (
                      <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-5 text-center space-y-1.5">
                        <CheckCircleIcon size={24} className="text-emerald-400 mx-auto" />
                        <div className="text-sm font-medium text-emerald-100">
                          Everything is up to date
                        </div>
                        <p className="text-xs text-emerald-200/75">
                          {unchangedItems.length} item{unchangedItems.length === 1 ? '' : 's'} in
                          sync
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2">{nonUnchangedItems.map(renderItem)}</div>
                    )}

                    {unchangedItems.length > 0 && (
                      <div className="pt-2 border-t border-slate-800/70">
                        <button
                          type="button"
                          onClick={() => setShowUnchanged((prev) => !prev)}
                          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                        >
                          {showUnchanged ? (
                            <ChevronDownIcon size={14} />
                          ) : (
                            <ChevronRightIcon size={14} />
                          )}
                          <span>Up to date ({unchangedItems.length})</span>
                        </button>
                        <Collapsible open={showUnchanged}>
                          <div className="mt-2.5 space-y-2">{unchangedItems.map(renderItem)}</div>
                        </Collapsible>
                      </div>
                    )}
                  </div>
                )}
              </FadeSlide>
            </AnimatePresence>
          </div>

          <div className="px-6 py-4 border-t border-slate-800 bg-[#0e121c] flex items-center justify-end gap-2.5">
            <IconButton tooltip="Cancel" variant="ghost" size="md" onClick={onClose}>
              <XIcon size={15} />
            </IconButton>
            <IconHoverContext.Provider value={confirmHovered && !applying && actionable > 0}>
              <motion.button
                type="button"
                onClick={() => void onConfirm()}
                disabled={applying || actionable === 0}
                whileHover={applying || actionable === 0 ? undefined : { scale: 1.02 }}
                whileTap={applying || actionable === 0 ? undefined : { scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                onMouseEnter={() => setConfirmHovered(true)}
                onMouseLeave={() => setConfirmHovered(false)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {applying ? (
                  <>
                    <RefreshCwIcon size={14} animate />
                    Applying...
                  </>
                ) : actionable === 0 ? (
                  <>
                    <CheckCircleIcon size={14} />
                    Up to Date
                  </>
                ) : (
                  <>
                    <RefreshCwIcon size={14} />
                    Apply {actionable} Change{actionable === 1 ? '' : 's'}
                  </>
                )}
              </motion.button>
            </IconHoverContext.Provider>
          </div>
        </div>
      )}
    </AnimatedModal>
  )
}
