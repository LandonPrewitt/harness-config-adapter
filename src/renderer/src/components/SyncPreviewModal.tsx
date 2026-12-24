import { LocationLink } from './ui/LocationLink'
import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { AlertTriangle, CheckCircle2, Cloud } from 'lucide-react'
import type { ConfigRepoStatus, ConflictResolutionAction, SyncPlanPreview } from '@shared/ipc'
import type { PortableSync } from '../usePortableSync'
import { HarnessLogo } from './HarnessLogo'
import { PortableChanges } from './PortableChanges'
import { AnimatedModal, Collapsible, FadeSlide, IconButton, Tooltip } from './ui'
import {
  AlertTriangleIcon,
  ArchiveRestoreIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DownloadIcon,
  EyeOffIcon,
  IconHoverContext,
  PlusIcon,
  RefreshCwIcon,
  UploadIcon,
  XIcon
} from './icons/AnimatedIcons'
import {
  getPortableSyncIndicator,
  isPortableConnected
} from '../utils/portableSyncStatus'
import {
  getSyncGroupActionLabel,
  groupSyncPlanItems,
  type SyncPreviewGroup
} from '../utils/syncPreviewGroups'

interface SyncPreviewModalProps {
  plan: SyncPlanPreview | null
  initialFilter?: PreviewFilter
  applying: boolean
  onConfirm: (options?: { includePortablePush?: boolean }) => Promise<void>
  onResolveConflict: (conflictId: string, action: ConflictResolutionAction) => Promise<void>
  onClose: () => void
  portable?: PortableSync
  configRepoStatus?: ConfigRepoStatus | null
  centralRoot?: string
  onPortableAction?: (action: 'check' | 'pull' | 'restore') => Promise<void>
  onOpenPortableConfig?: () => void
}

export type PreviewFilter = 'all' | 'create' | 'update' | 'unchanged' | 'conflict' | 'skip'

export function resolveInitialPreviewFilter(
  plan: SyncPlanPreview | null,
  initialFilter: PreviewFilter = 'all'
): PreviewFilter {
  if (!plan || initialFilter === 'all') return 'all'
  if (initialFilter === 'conflict') {
    return plan.summary.conflicts > 0 ? 'conflict' : 'all'
  }
  return initialFilter
}

function getActionBadgeClass(action: SyncPreviewGroup['action']): string {
  switch (action) {
    case 'create':
      return 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/25'
    case 'update':
      return 'bg-sky-500/15 text-sky-300 border border-sky-500/25'
    case 'remove':
      return 'bg-rose-500/15 text-rose-300 border border-rose-500/25'
    case 'conflict':
      return 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
    case 'skip':
      return 'bg-slate-800 text-slate-300 border border-slate-700'
    case 'unchanged':
      return 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
  }
}

export const SyncPreviewModal: React.FC<SyncPreviewModalProps> = ({
  plan,
  initialFilter = 'all',
  applying,
  onConfirm,
  onResolveConflict,
  onClose,
  portable,
  configRepoStatus,
  centralRoot = '',
  onPortableAction,
  onOpenPortableConfig
}) => {
  const [filter, setFilter] = useState<PreviewFilter>(() =>
    resolveInitialPreviewFilter(plan, initialFilter)
  )
  const [showUnchanged, setShowUnchanged] = useState(false)
  const [showPortableChanges, setShowPortableChanges] = useState(false)
  const [includePortablePush, setIncludePortablePush] = useState(false)
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set())
  const [resolvingKey, setResolvingKey] = useState<string | null>(null)
  const [confirmHovered, setConfirmHovered] = useState(false)
  const userToggledPortableRef = useRef(false)
  const portableChangesId = useId()

  const lastPlanRef = useRef<SyncPlanPreview | null>(plan)
  if (plan) {
    lastPlanRef.current = plan
  }
  const activePlan = plan ?? lastPlanRef.current

  const prevOpenRef = useRef(false)
  useEffect(() => {
    const isOpen = plan !== null
    if (isOpen && !prevOpenRef.current) {
      setFilter(resolveInitialPreviewFilter(plan, initialFilter))
      setShowUnchanged(false)
      setShowPortableChanges(false)
      setIncludePortablePush(false)
      userToggledPortableRef.current = false
      setExpandedGroups(new Set())
    }
    prevOpenRef.current = isOpen
  }, [plan, initialFilter])

  useEffect(() => {
    if (filter === 'conflict' && activePlan && activePlan.summary.conflicts === 0) {
      setFilter('all')
    }
  }, [filter, activePlan])

  const actionable = activePlan ? activePlan.summary.toCreate + activePlan.summary.toUpdate : 0
  const skippedCount = activePlan ? activePlan.items.filter((i) => i.action === 'skip').length : 0

  const showPortableSection = Boolean(
    portable && isPortableConnected(portable.state, configRepoStatus)
  )
  const portableIndicator = getPortableSyncIndicator(portable?.state)
  const portableChecking =
    showPortableSection && (portable?.busy === 'check' || !portable?.state)
  const portableMutating = Boolean(portable?.busy && portable.busy !== 'check')
  const portableChanges =
    portable?.state?.status === 'push'
      ? portable.state.localChanges
      : portable?.state?.status === 'pull'
        ? portable.state.remoteChanges
        : undefined
  const canIncludePortablePush =
    showPortableSection &&
    !portableChecking &&
    !portableMutating &&
    portable?.state?.status === 'push'

  useEffect(() => {
    if (plan === null) return
    if (!canIncludePortablePush) {
      setIncludePortablePush(false)
      return
    }
    if (!userToggledPortableRef.current) {
      setIncludePortablePush(actionable === 0)
    }
  }, [plan, canIncludePortablePush, actionable])

  useEffect(() => {
    setShowPortableChanges(false)
  }, [portable?.state?.status])

  const willPushPortable = includePortablePush && canIncludePortablePush
  const canConfirm = actionable > 0 || willPushPortable
  const confirmDisabled = applying || portableMutating || !canConfirm

  const handleClose = (): void => {
    onClose()
  }

  const toggleIncludePortablePush = (): void => {
    userToggledPortableRef.current = true
    setIncludePortablePush((prev) => !prev)
  }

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

  const toggleGroupExpanded = (groupKey: string): void => {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(groupKey)) next.delete(groupKey)
      else next.add(groupKey)
      return next
    })
  }

  const { nonUnchangedGroups, unchangedGroups, unchangedCount, filteredGroups } = useMemo(() => {
    if (!activePlan) {
      return {
        nonUnchangedGroups: [] as SyncPreviewGroup[],
        unchangedGroups: [] as SyncPreviewGroup[],
        unchangedCount: 0,
        filteredGroups: [] as SyncPreviewGroup[]
      }
    }
    const nonUnchanged = activePlan.items.filter((i) => i.action !== 'unchanged')
    const unchanged = activePlan.items.filter((i) => i.action === 'unchanged')
    const filtered =
      filter === 'all'
        ? nonUnchanged
        : filter === 'update'
          ? activePlan.items.filter((i) => i.action === 'update' || i.action === 'remove')
          : activePlan.items.filter((i) => i.action === filter)

    return {
      nonUnchangedGroups: groupSyncPlanItems(nonUnchanged),
      unchangedGroups: groupSyncPlanItems(unchanged),
      unchangedCount: unchanged.length,
      filteredGroups: groupSyncPlanItems(filtered)
    }
  }, [activePlan, filter])

  const renderGroup = (group: SyncPreviewGroup): React.JSX.Element => {
    const badgeLabel = getSyncGroupActionLabel(group.kind, group.action, group.harnesses.length)

    if (group.action === 'conflict') {
      return (
        <div
          key={group.key}
          data-sync-group={group.key}
          data-sync-kind={group.kind}
          data-sync-action={group.action}
          className="rounded-xl border border-amber-500/35 bg-amber-950/15 px-4 py-3 space-y-2.5"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
              <AlertTriangle size={14} className="text-amber-400 shrink-0" aria-hidden="true" />
              <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                {group.kind}
              </span>
              <span className="text-sm font-medium text-slate-100 truncate">
                {group.displayName}
              </span>
            </div>

            <span
              className={`text-xs font-medium px-2.5 py-1 rounded-full shrink-0 ${getActionBadgeClass(
                group.action
              )}`}
            >
              {badgeLabel}
            </span>
          </div>

          <div className="pt-2 border-t border-amber-500/15 space-y-2">
            {group.items.map((item) => {
              const isBusy = resolvingKey !== null && resolvingKey.startsWith(`${item.id}:`)
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-amber-100">
                      <span
                        data-harness-id={item.harnessId}
                        className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/25 bg-amber-950/40 px-2 py-0.5 text-[11px] font-medium text-amber-200"
                      >
                        <HarnessLogo harnessId={item.harnessId} size={13} />
                        <span>{item.harnessName}</span>
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      <LocationLink path={item.targetPath} />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <IconButton
                      tooltip={`Backup local file & replace with central (${item.harnessName})`}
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
                        tooltip={`Adopt local version into central store (${item.harnessName})`}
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
                      tooltip={`Keep local & skip (${item.harnessName})`}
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
                </div>
              )
            })}
          </div>
        </div>
      )
    }

    const isExpanded = expandedGroups.has(group.key)

    return (
      <div
        key={group.key}
        data-sync-group={group.key}
        data-sync-kind={group.kind}
        data-sync-action={group.action}
        className="rounded-xl border border-slate-800/80 bg-[#0b0e14] px-4 py-3"
      >
        <div
          onClick={() => toggleGroupExpanded(group.key)}
          className="flex items-start justify-between gap-4 cursor-pointer"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <IconButton
              tooltip={isExpanded ? 'Hide target paths' : 'Show target paths'}
              aria-label={`${isExpanded ? 'Hide' : 'Show'} target paths for ${group.displayName}`}
              aria-expanded={isExpanded}
              size="xs"
              variant="ghost"
              className="mt-0.5 shrink-0"
              onClick={(event) => {
                event.stopPropagation()
                toggleGroupExpanded(group.key)
              }}
            >
              {isExpanded ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
            </IconButton>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                  {group.kind}
                </span>
                <span className="text-sm font-medium text-slate-100 truncate">
                  {group.displayName}
                </span>
              </div>

              <div
                className="flex flex-wrap items-center gap-1.5 mt-2"
                aria-label="Target harnesses"
              >
                {group.harnesses.map((target) => {
                  const tooltipContent = (
                    <div className="space-y-0.5">
                      <div className="font-semibold text-white">{target.harnessName}</div>
                      {target.items.map((item) => (
                        <div
                          key={item.id}
                          className="font-mono text-[10px] text-slate-300 break-all"
                        >
                          {item.targetPath}
                        </div>
                      ))}
                    </div>
                  )
                  return (
                    <Tooltip key={target.harnessId} content={tooltipContent} side="top">
                      <span
                        data-harness-id={target.harnessId}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/90 px-2 py-0.5 text-[11px] font-medium text-slate-300"
                      >
                        <HarnessLogo harnessId={target.harnessId} size={13} />
                        <span>{target.harnessName}</span>
                      </span>
                    </Tooltip>
                  )
                })}
              </div>

              {group.action === 'skip' && group.sharedReason && (
                <div className="text-xs text-slate-400 mt-1.5">{group.sharedReason}</div>
              )}
            </div>
          </div>

          <span
            className={`text-xs font-medium px-2.5 py-1 rounded-full shrink-0 ${getActionBadgeClass(
              group.action
            )}`}
          >
            {badgeLabel}
          </span>
        </div>

        <Collapsible open={isExpanded}>
          <div className="mt-2.5 pt-2.5 border-t border-slate-800/70 space-y-1.5 pl-7">
            {group.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-2 text-[11px] text-slate-400 min-w-0"
              >
                <span className="inline-flex items-center gap-1.5 shrink-0 text-slate-300 font-medium">
                  <HarnessLogo harnessId={item.harnessId} size={13} />
                  <span>{item.harnessName}</span>
                </span>
                <span className="text-slate-600 shrink-0">·</span>
                <span className="font-mono text-slate-500 min-w-0 flex-1">
                  <LocationLink path={item.targetPath} />
                </span>
              </div>
            ))}
          </div>
        </Collapsible>
      </div>
    )
  }

  return (
    <AnimatedModal
      open={plan !== null}
      onClose={handleClose}
      maxWidthClass="max-w-2xl"
      ariaLabel="Sync Preview"
    >
      {activePlan && (
        <div className="rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
          <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
            <h2 className="text-base font-semibold text-white">Sync Preview</h2>
            <IconButton tooltip="Close" data-tour="preview-close" onClick={handleClose}>
              <XIcon size={16} />
            </IconButton>
          </div>

          {/* Clickable Filter Pills */}
          <div
            data-tour="preview-summary"
            className="px-6 py-3 border-b border-slate-800/80 bg-[#0b0e14]/70 flex flex-wrap items-center gap-2 text-xs"
          >
            <Tooltip content="Missing from harness — will be linked or added" side="bottom">
              <button
                type="button"
                aria-pressed={filter === 'create'}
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
              aria-pressed={filter === 'update'}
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
              aria-pressed={filter === 'unchanged'}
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
                aria-pressed={filter === 'conflict'}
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
                aria-pressed={filter === 'skip'}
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
            {showPortableSection && (
              <section
                aria-label="Portable Config sync status"
                data-sync-portable-status={portableChecking ? 'checking' : portableIndicator.status}
                className={`rounded-xl border px-4 py-3 text-xs transition-colors ${
                  portableChecking
                    ? 'border-slate-800 bg-[#0b0e14]'
                    : portableIndicator.tone === 'emerald'
                      ? 'border-emerald-500/20 bg-emerald-950/15'
                      : portableIndicator.tone === 'rose'
                        ? 'border-rose-500/30 bg-rose-950/20'
                        : 'border-amber-500/30 bg-amber-950/15'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {portableChecking ? (
                      <Cloud size={15} className="text-slate-400 shrink-0" aria-hidden="true" />
                    ) : portableIndicator.tone === 'emerald' ? (
                      <CheckCircle2
                        size={15}
                        className="text-emerald-400 shrink-0"
                        aria-hidden="true"
                      />
                    ) : portableIndicator.tone === 'rose' ||
                      portableIndicator.status === 'review' ||
                      portableIndicator.status === 'conflict' ||
                      portableIndicator.status === 'restore' ? (
                      <AlertTriangle
                        size={15}
                        className={
                          portableIndicator.tone === 'rose'
                            ? 'text-rose-400 shrink-0'
                            : 'text-amber-400 shrink-0'
                        }
                        aria-hidden="true"
                      />
                    ) : (
                      <Cloud size={15} className="text-amber-300 shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-white">Portable Config</span>
                        <span
                          className={`font-medium ${
                            portableChecking
                              ? 'text-slate-400'
                              : portableIndicator.tone === 'emerald'
                                ? 'text-emerald-300'
                                : portableIndicator.tone === 'rose'
                                  ? 'text-rose-300'
                                  : 'text-amber-200'
                          }`}
                        >
                          {portableChecking ? 'Checking…' : portableIndicator.headline}
                        </span>
                      </div>
                      {!portableChecking &&
                        portable?.state?.message &&
                        (portable.state.status === 'error' || portable.state.approvalExpired) && (
                          <div className="mt-0.5 text-[11px] text-slate-400 break-words">
                            {portable.state.message}
                          </div>
                        )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!portableChecking && portableChanges && portableChanges.length > 0 && (
                      <IconButton
                        variant="subtle"
                        size="xs"
                        className="gap-1 px-2 text-[11px]"
                        aria-expanded={showPortableChanges}
                        aria-controls={portableChangesId}
                        onClick={() => setShowPortableChanges((prev) => !prev)}
                      >
                        {showPortableChanges ? 'Hide' : 'Files'} ({portableChanges.length})
                        <ChevronDownIcon
                          size={12}
                          className={`motion-safe:transition-transform ${
                            showPortableChanges ? 'rotate-180' : ''
                          }`}
                        />
                      </IconButton>
                    )}

                    {onPortableAction &&
                      portableIndicator.previewAction !== 'retry' && (
                        <IconButton
                          tooltip="Check portable config"
                          variant="ghost"
                          size="xs"
                          disabled={portableChecking || portableMutating || applying}
                          onClick={() => void onPortableAction('check')}
                        >
                          <RefreshCwIcon size={13} animate={portableChecking} />
                        </IconButton>
                      )}

                    {!portableChecking && portableIndicator.previewAction === 'push-toggle' && (
                      <Tooltip content="Upload local Portable Config changes when applying">
                        <div className="flex items-center gap-2 pl-1">
                          <label
                            htmlFor="preview-include-portable-push"
                            className="text-[11px] font-medium text-amber-100 cursor-pointer select-none"
                          >
                            Also upload
                          </label>
                          <button
                            id="preview-include-portable-push"
                            type="button"
                            role="switch"
                            aria-checked={includePortablePush}
                            aria-label="Include Portable Config upload"
                            disabled={applying || portableMutating}
                            onClick={toggleIncludePortablePush}
                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                              includePortablePush ? 'bg-indigo-500' : 'bg-slate-700'
                            }`}
                          >
                            <motion.span
                              layout
                              transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                              className={`inline-block h-3.5 w-3.5 rounded-full bg-white ${
                                includePortablePush ? 'translate-x-4.5' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      </Tooltip>
                    )}

                    {!portableChecking &&
                      (portableIndicator.previewAction === 'pull' ||
                        portableIndicator.previewAction === 'restore') &&
                      onPortableAction && (
                        <IconButton
                          variant="primary"
                          active
                          size="sm"
                          className="gap-1.5 px-2.5 text-[11px] font-semibold"
                          disabled={applying || portableMutating}
                          onClick={() =>
                            void onPortableAction(
                              portableIndicator.previewAction === 'pull' ? 'pull' : 'restore'
                            )
                          }
                        >
                          {portable?.busy === portableIndicator.previewAction ? (
                            <RefreshCwIcon size={13} animate />
                          ) : portableIndicator.previewAction === 'pull' ? (
                            <DownloadIcon size={13} />
                          ) : (
                            <ArchiveRestoreIcon size={13} />
                          )}
                          {portable?.busy === 'pull'
                            ? 'Updating…'
                            : portable?.busy === 'restore'
                              ? 'Restoring…'
                              : portableIndicator.previewActionLabel}
                        </IconButton>
                      )}

                    {!portableChecking &&
                      portableIndicator.previewAction === 'open-portable' &&
                      onOpenPortableConfig && (
                        <IconButton
                          variant="subtle"
                          size="sm"
                          className="gap-1.5 px-2.5 text-[11px] font-medium border-amber-500/35 text-amber-200 hover:text-white"
                          disabled={applying || portableMutating}
                          onClick={onOpenPortableConfig}
                        >
                          {portableIndicator.previewActionLabel}
                          <ArrowRightIcon size={13} />
                        </IconButton>
                      )}

                    {!portableChecking &&
                      portableIndicator.previewAction === 'retry' &&
                      onPortableAction && (
                        <IconButton
                          variant="subtle"
                          size="sm"
                          className="gap-1.5 px-2.5 text-[11px] font-medium"
                          disabled={applying || portableMutating}
                          onClick={() => void onPortableAction('check')}
                        >
                          <RefreshCwIcon size={13} />
                          {portableIndicator.previewActionLabel}
                        </IconButton>
                      )}
                  </div>
                </div>

                {portableChanges && portableChanges.length > 0 && (
                  <Collapsible open={showPortableChanges}>
                    <div
                      id={portableChangesId}
                      inert={!showPortableChanges}
                      className="mt-2.5 rounded-lg border border-slate-800 bg-[#0b0e14] p-2.5"
                    >
                      <PortableChanges
                        changes={portableChanges}
                        root={centralRoot}
                        heading="h5"
                      />
                    </div>
                  </Collapsible>
                )}
              </section>
            )}

            <FadeSlide key={filter} direction="up" distance={4} duration={0.11}>
              {filter !== 'all' && activePlan.items.length > 0 ? (
                filteredGroups.length === 0 ? (
                  <div className="text-center py-10 text-xs text-slate-400">
                    No matching items.
                  </div>
                ) : (
                  <div className="space-y-2">{filteredGroups.map(renderGroup)}</div>
                )
              ) : (
                <div className="space-y-3">
                  {nonUnchangedGroups.length === 0 ? (
                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-5 text-center space-y-1.5">
                      <CheckCircle2
                        size={24}
                        className="text-emerald-400 mx-auto"
                        aria-hidden="true"
                      />
                      <div className="text-sm font-medium text-emerald-100">
                        {showPortableSection && portableIndicator.outOfSync
                          ? 'Harnesses are up to date'
                          : 'Everything is up to date'}
                      </div>
                      {unchangedCount > 0 && (
                        <p className="text-xs text-emerald-200/75">
                          {unchangedCount} item{unchangedCount === 1 ? '' : 's'} in sync
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">{nonUnchangedGroups.map(renderGroup)}</div>
                  )}

                  {unchangedGroups.length > 0 && (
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
                        <span>Up to date ({unchangedCount})</span>
                      </button>
                      <Collapsible open={showUnchanged}>
                        <div className="mt-2.5 space-y-2">{unchangedGroups.map(renderGroup)}</div>
                      </Collapsible>
                    </div>
                  )}
                </div>
              )}
            </FadeSlide>
          </div>

          <div className="px-6 py-4 border-t border-slate-800 bg-[#0e121c] flex items-center justify-end gap-2.5">
            <IconButton tooltip="Cancel" variant="ghost" size="md" onClick={handleClose}>
              <XIcon size={15} />
            </IconButton>
            <IconHoverContext.Provider value={confirmHovered && !confirmDisabled}>
              <motion.button
                type="button"
                onClick={() => void onConfirm({ includePortablePush: willPushPortable })}
                disabled={confirmDisabled}
                whileHover={confirmDisabled ? undefined : { scale: 1.02 }}
                whileTap={confirmDisabled ? undefined : { scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 460, damping: 28 }}
                onMouseEnter={() => setConfirmHovered(true)}
                onMouseLeave={() => setConfirmHovered(false)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {applying ? (
                  <>
                    <RefreshCwIcon size={14} animate />
                    {actionable === 0 && willPushPortable ? 'Uploading...' : 'Applying...'}
                  </>
                ) : !canConfirm ? (
                  <>
                    <CheckCircleIcon size={14} />
                    Up to Date
                  </>
                ) : actionable === 0 && willPushPortable ? (
                  <>
                    <UploadIcon size={14} />
                    Upload Portable Config
                  </>
                ) : (
                  <>
                    <RefreshCwIcon size={14} />
                    Apply {actionable} Change{actionable === 1 ? '' : 's'}
                    {willPushPortable ? ' & Upload' : ''}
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
