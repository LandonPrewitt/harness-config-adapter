import { LocationLink } from './components/ui/LocationLink'
import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, Info } from 'lucide-react'
import { ConfirmDeleteProvider, FadeSlide, HoverActionButton, IconButton, Tooltip } from './components/ui'
import {
  AlertTriangleIcon,
  ArchiveRestoreIcon,
  ArrowRightIcon,
  BookOpenIcon,
  BotIcon,
  CheckCircleIcon,
  CloudIcon,
  CompassIcon,
  CpuIcon,
  FileTextIcon,
  FolderOpenIcon,
  IconHoverContext,
  LayersIcon,
  LayoutDashboardIcon,
  PlugIcon,
  PuzzleIcon,
  RefreshCwIcon,
  SettingsIcon,
  WandIcon,
  XIcon
} from './components/icons/AnimatedIcons'
import type {
  AppearanceStyle,
  AppSettings,
  AppUpdateState,
  AssetGroupSection,
  CanonicalMcpEntry,
  ConfigRepoStatus,
  ConfigRepoSyncResult,
  ConflictResolutionAction,
  CustomHarnessDefinition,
  DiscoveredAssetKind,
  ScanResult,
  SectionGroupsConfig,
  SyncApplyResult,
  SyncPlanPreview,
  TransferMode
} from '@shared/ipc'
import { EMPTY_SECTION_GROUPS } from './utils/assetGroups'
import { computeSidebarNavCounts, type NavFractionCount } from './utils/navCounts'
import {
  applyOptimisticToggle,
  applyPendingOptimisticToggles,
  getSectionSyncingIds,
  makeToggleSyncKey,
  type OptimisticToggleOp,
  type ToggleSection
} from './utils/optimisticToggle'
import { OnboardingModal } from './components/OnboardingModal'
import { SyncPreviewModal, type PreviewFilter } from './components/SyncPreviewModal'
import { DiscoveredDeletion } from './components/DeleteDiscoveredAsset'
import { HarnessesView } from './components/HarnessesView'
import { SkillsView } from './components/SkillsView'
import { InstructionsView } from './components/InstructionsView'
import { AgentsView } from './components/AgentsView'
import { AgentBuilderView, type AgentBuilderLaunchIntent } from './components/AgentBuilderView'
import { McpsView } from './components/McpsView'
import { PluginsView } from './components/PluginsView'
import { PortableConfig } from './components/PortableConfig'
import type { TourEnding } from './components/OnboardingTour'
import { keepsPreviewNotice, usePortableSync } from './usePortableSync'
import { SettingsView } from './components/SettingsView'
import {
  countMissingConfigSources,
  getPortableSyncIndicator,
  type PortableSyncIndicator
} from './utils/portableSyncStatus'
import { getSyncCtaIndicator } from './utils/proactiveSyncPreview'
import type { ViewDensity } from './components/ViewDensityToggle'
import {
  formatOutOfSyncSummary,
  getOutOfSyncActiveHarnesses,
  getVersionWarningFingerprint
} from './utils/harnessVersionWarnings'

// Loaded only when the tour opens, so it adds nothing to startup.
const OnboardingTour = lazy(() =>
  import('./components/OnboardingTour').then((module) => ({ default: module.OnboardingTour }))
)

type TabKey = 'overview' | 'harnesses' | 'skills' | 'instructions' | 'agents' | 'agent-builder' | 'mcps' | 'plugins' | 'portable' | 'settings'
const discoveredTabs = {
  skill: 'skills',
  instruction: 'instructions',
  agent: 'agents',
  mcp: 'mcps',
  plugin: 'plugins'
} as const satisfies Record<DiscoveredAssetKind, TabKey>
type LiveSyncState = 'idle' | 'syncing' | 'synced' | 'attention' | 'error'

interface SidebarNavStatusIndicator {
  tone: 'emerald' | 'amber' | 'rose'
  tooltip: string
  status: string
  outOfSync: boolean
}

interface SidebarNavItemProps {
  label: string
  icon: React.ReactNode
  active: boolean
  compact?: boolean
  badge?: NavFractionCount
  badgeTone?: 'indigo'
  statusIndicator?: SidebarNavStatusIndicator
  tourMark: string
  onClick: () => void
}

const SidebarNavItem: React.FC<SidebarNavItemProps> = ({
  label,
  icon,
  active,
  compact = false,
  badge,
  badgeTone,
  statusIndicator,
  tourMark,
  onClick
}) => {
  const [hovered, setHovered] = useState(false)

  const badgeEl =
    badge !== undefined ? (
      <span
        className={`relative z-10 text-[10px] font-semibold px-1.5 py-0.5 rounded-full tabular-nums whitespace-nowrap shrink-0 ${
          badgeTone === 'indigo'
            ? 'bg-indigo-500/20 text-indigo-300'
            : compact
              ? 'bg-white/[0.06] text-slate-300'
              : 'bg-slate-800 text-slate-300'
        }`}
      >
        <span>{badge.enabled}</span>
        <span className="opacity-60">/{badge.total}</span>
      </span>
    ) : null

  const statusEl = statusIndicator ? (
    <Tooltip content={statusIndicator.tooltip} side="right">
      <motion.span
        key={`${statusIndicator.status}-${statusIndicator.tone}`}
        initial={{ opacity: 0, scale: 0.7 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.7 }}
        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        role="status"
        aria-label={statusIndicator.tooltip}
        data-portable-status={statusIndicator.status}
        data-portable-tone={statusIndicator.tone}
        data-portable-out-of-sync={statusIndicator.outOfSync ? 'true' : undefined}
        className="relative z-10 inline-flex items-center justify-center p-0.5 shrink-0"
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 rounded-full shrink-0 ${
            statusIndicator.tone === 'emerald'
              ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]'
              : statusIndicator.tone === 'rose'
                ? 'bg-rose-400 shadow-[0_0_6px_rgba(251,113,133,0.85)]'
                : 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.85)]'
          }`}
        />
      </motion.span>
    </Tooltip>
  ) : null

  return (
    <IconHoverContext.Provider value={hovered}>
      <button
        type="button"
        data-tour={tourMark}
        aria-current={active ? 'page' : undefined}
        onClick={onClick}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className={`relative w-full flex items-center justify-between gap-2 ${
          compact ? 'px-2.5 py-1.5 text-[11.5px]' : 'px-3 py-2 text-xs'
        } rounded-lg font-medium transition-colors cursor-pointer ${
          active
            ? 'text-indigo-200'
            : compact
              ? 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'
              : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
        }`}
      >
        {active && (
          <motion.span
            layoutId="sidebar-active-pill"
            transition={{ type: 'spring', stiffness: 550, damping: 38, mass: 0.7 }}
            className="absolute inset-0 rounded-lg bg-indigo-500/15 border border-indigo-500/25"
          />
        )}
        <span className={`relative z-10 flex items-center ${compact ? 'gap-2' : 'gap-2.5'} min-w-0`}>
          {icon}
          <span className="truncate">{label}</span>
        </span>
        {badgeEl && (
          <Tooltip
            content={`${badge!.enabled} enabled of ${badge!.total} total`}
            side="right"
          >
            {badgeEl}
          </Tooltip>
        )}
        <AnimatePresence mode="wait">{statusEl}</AnimatePresence>
      </button>
    </IconHoverContext.Provider>
  )
}

const SyncCtaButton: React.FC<{
  label: string
  className: string
  loading?: boolean
  proactivePlanning?: boolean
  cachedPlan?: SyncPlanPreview | null
  portableIndicator?: PortableSyncIndicator
  conflictCount?: number
  onClick: () => void
}> = ({
  label,
  className,
  loading = false,
  proactivePlanning = false,
  cachedPlan = null,
  portableIndicator,
  conflictCount = 0,
  onClick
}) => {
  const indicator = getSyncCtaIndicator({
    baseLabel: label,
    manualPlanning: loading,
    proactivePlanning,
    cachedPlan,
    scanConflictCount: conflictCount,
    portableIndicator
  })
  const hasPendingChanges = indicator.pendingChangesCount > 0
  const hasConflicts = indicator.conflictCount > 0
  const button = (
    <HoverActionButton
      data-tour="preview-sync"
      data-proactive-sync-state={indicator.state}
      disabled={indicator.disabled}
      aria-busy={indicator.busy || undefined}
      onClick={onClick}
      className={`${className}${
        indicator.busy
          ? ' opacity-75 cursor-wait'
          : hasPendingChanges
            ? ' ring-1 ring-cyan-300/60 shadow-cyan-400/20'
            : ''
      }`}
    >
      <RefreshCwIcon size={14} animate={indicator.busy} />
      <span className="truncate">{indicator.label}</span>
      <AnimatePresence initial={false}>
        {hasPendingChanges && (
          <motion.span
            key="pending-sync-badge"
            initial={{ opacity: 0, scale: 0.75 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.75 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            data-pending-sync-badge={indicator.pendingChangesCount}
            aria-label={`${indicator.pendingChangesCount} sync change${indicator.pendingChangesCount === 1 ? '' : 's'} ready`}
            className="inline-flex items-center gap-1 rounded-full bg-white/20 border border-white/35 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white tabular-nums shrink-0"
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-cyan-200 shadow-[0_0_6px_rgba(165,243,252,0.95)] shrink-0"
            />
            {indicator.pendingChangesCount}
          </motion.span>
        )}
      </AnimatePresence>
      {hasConflicts && (
        <span
          data-conflict-cta-badge={indicator.conflictCount}
          aria-label={`${indicator.conflictCount} conflict${indicator.conflictCount === 1 ? '' : 's'} to resolve`}
          className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 border border-amber-300/40 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-100 tabular-nums shrink-0"
        >
          <AlertTriangle size={10} className="text-amber-300 shrink-0" aria-hidden="true" />
          {indicator.conflictCount}
        </span>
      )}
      {indicator.showPortableDot && portableIndicator && (
        <span
          aria-hidden="true"
          data-portable-cta-indicator={portableIndicator.status}
          className={`h-2 w-2 rounded-full shrink-0 ${
            portableIndicator.tone === 'rose'
              ? 'bg-rose-300 shadow-[0_0_8px_rgba(253,164,175,0.9)]'
              : 'bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.9)]'
          }`}
        />
      )}
    </HoverActionButton>
  )

  if (!indicator.tooltip) return button
  return (
    <Tooltip content={indicator.tooltip} side="right" className="w-full">
      {button}
    </Tooltip>
  )
}

export default function App(): React.JSX.Element | null {
  const [{ tab, openDiscovered }, setNavigation] = useState<{ tab: TabKey; openDiscovered: boolean }>({
    tab: 'overview',
    openDiscovered: false
  })
  const setTab = (next: TabKey, openDiscovered = false): void => {
    setNavigation({ tab: next, openDiscovered })
  }
  const [builderLaunchIntent, setBuilderLaunchIntent] = useState<AgentBuilderLaunchIntent>(null)
  const openAgentBuilderNew = (): void => {
    setBuilderLaunchIntent({ mode: 'new', key: Date.now() })
    setTab('agent-builder')
  }
  const openAgentBuilderEdit = (agentId: string): void => {
    setBuilderLaunchIntent({ mode: 'edit', agentId, key: Date.now() })
    setTab('agent-builder')
  }
  const mainRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const main = mainRef.current
    if (!openDiscovered || !main) return
    const section = main.querySelector('[data-discovered-section]')
    if (section) section.scrollIntoView()
    else main.scrollTop = 0
  }, [tab, openDiscovered])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [pendingHarnesses, setPendingHarnesses] = useState(new Map<string, boolean>())
  const harnessSaveQueue = useRef(Promise.resolve())
  const [scan, setScan] = useState<ScanResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [startupSettingsLoaded, setStartupSettingsLoaded] = useState(false)
  const [syncPlan, setSyncPlan] = useState<SyncPlanPreview | null>(null)
  const [cachedSyncPlan, setCachedSyncPlan] = useState<SyncPlanPreview | null>(null)
  const [syncPreviewInitialFilter, setSyncPreviewInitialFilter] = useState<PreviewFilter>('all')
  const [planningSync, setPlanningSync] = useState(false)
  const [proactivePlanningSync, setProactivePlanningSync] = useState(false)
  const [applyingSync, setApplyingSync] = useState(false)
  const [syncWarnings, setSyncWarnings] = useState<string[]>([])
  const [liveSyncState, setLiveSyncState] = useState<LiveSyncState>('idle')
  const [syncElapsedSec, setSyncElapsedSec] = useState(0)

  useEffect(() => {
    if (liveSyncState !== 'syncing') {
      setSyncElapsedSec(0)
      return
    }
    const startedAt = Date.now()
    setSyncElapsedSec(0)
    const id = window.setInterval(() => {
      setSyncElapsedSec(Math.floor((Date.now() - startedAt) / 1000))
    }, 1000)
    return () => window.clearInterval(id)
  }, [liveSyncState])
  const [viewDensity, setViewDensity] = useState<ViewDensity>('normal')
  const savedViewDensity = useRef<ViewDensity>('normal')
  const densityChange = useRef(0)
  const [appearanceStyle, setAppearanceStyle] = useState<AppearanceStyle>('classic')
  const savedAppearanceStyle = useRef<AppearanceStyle>('classic')
  const appearanceChange = useRef(0)
  const [forceOnboarding, setForceOnboarding] = useState(false)
  // Counts tour starts, so starting again begins at the first step. Null while the tour is closed.
  const [tourRun, setTourRun] = useState<number | null>(null)
  const startTour = useCallback(() => {
    setToast(null)
    setTourRun((run) => (run ?? 0) + 1)
  }, [])
  const [updateState, setUpdateState] = useState<AppUpdateState | null>(null)
  const [configRepoStatus, setConfigRepoStatus] = useState<ConfigRepoStatus | null>(null)
  const [restoreBannerDismissed, setRestoreBannerDismissed] = useState(false)
  const [dismissedVersionFingerprint, setDismissedVersionFingerprint] = useState<string | null>(
    null
  )
  const [restoringConfig, setRestoringConfig] = useState(false)
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string; backupPath?: string } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [syncingToggleKeys, setSyncingToggleKeys] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    void window.api.getUpdateState().then(setUpdateState).catch(() => {})
    return window.api.onUpdateStateChanged((next) => {
      setUpdateState(next)
    })
  }, [])

  const syncGenRef = useRef(0)
  const syncRunningRef = useRef(false)
  const syncPromiseRef = useRef<Promise<void> | null>(null)
  const syncDebounceRef = useRef<number | null>(null)
  const manualPreviewOpenRef = useRef(false)
  const cachedSyncPlanRef = useRef<SyncPlanPreview | null>(null)
  const proactivePlanGenRef = useRef(0)
  const toggleSeqRef = useRef(0)
  const pendingOptimisticRef = useRef<Map<string, OptimisticToggleOp & { seq: number }>>(new Map())
  const syncingToggleMetaRef = useRef<Map<string, { seq: number; targetSyncGen: number | null }>>(
    new Map()
  )
  const toggleQueueRef = useRef<Map<string, Promise<void>>>(new Map())

  const syncSyncingToggleKeysState = useCallback(() => {
    setSyncingToggleKeys(new Set(syncingToggleMetaRef.current.keys()))
  }, [])

  const clearSyncingTogglesUpToGen = useCallback(
    (completedGen: number | null) => {
      let changed = false
      for (const [key, meta] of syncingToggleMetaRef.current.entries()) {
        if (
          meta.targetSyncGen !== null &&
          (completedGen === null || meta.targetSyncGen <= completedGen)
        ) {
          syncingToggleMetaRef.current.delete(key)
          changed = true
        }
      }
      if (changed) {
        syncSyncingToggleKeysState()
      }
    },
    [syncSyncingToggleKeysState]
  )

  const notify = useCallback((kind: 'success' | 'error', text: string, backupPath?: string) => {
    setToast({ kind, text, backupPath })
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev))
    }, backupPath ? 10000 : 4000)
  }, [])

  const handleTourExit = useCallback((ending: TourEnding) => {
    setTourRun(null)
    notify('success', `Tour ${ending}. Take it again any time from Overview.`)
  }, [notify])

  const handleDensityChange = useCallback((next: ViewDensity) => {
    const change = ++densityChange.current
    setViewDensity(next)
    void window.api.setViewDensity(next)
      .then(() => {
        savedViewDensity.current = next
      })
      .catch(() => {
        if (change !== densityChange.current) return
        setViewDensity(savedViewDensity.current)
        notify('error', 'Could not save your view density.')
      })
  }, [notify])

  const handleAppearanceStyleChange = useCallback((next: AppearanceStyle) => {
    const change = ++appearanceChange.current
    setAppearanceStyle(next)
    void window.api.setAppearanceStyle(next)
      .then(() => {
        savedAppearanceStyle.current = next
      })
      .catch(() => {
        if (change !== appearanceChange.current) return
        setAppearanceStyle(savedAppearanceStyle.current)
        notify('error', 'Could not save your appearance style.')
      })
  }, [notify])

  const invalidateCachedSyncPlan = useCallback(() => {
    proactivePlanGenRef.current += 1
    cachedSyncPlanRef.current = null
    setCachedSyncPlan(null)
    setProactivePlanningSync(false)
  }, [])

  const runProactiveSyncPreview = useCallback(() => {
    if (manualPreviewOpenRef.current) return
    const gen = ++proactivePlanGenRef.current
    cachedSyncPlanRef.current = null
    setCachedSyncPlan(null)
    setProactivePlanningSync(true)
    void (async () => {
      try {
        if (syncDebounceRef.current !== null) {
          window.clearTimeout(syncDebounceRef.current)
          syncDebounceRef.current = null
          clearSyncingTogglesUpToGen(null)
        }
        if (syncPromiseRef.current) {
          await syncPromiseRef.current
        }
        if (gen !== proactivePlanGenRef.current || manualPreviewOpenRef.current) return
        const plan = await window.api.planSync()
        if (gen !== proactivePlanGenRef.current || manualPreviewOpenRef.current) return
        cachedSyncPlanRef.current = plan
        setCachedSyncPlan(plan)
      } catch {
        if (gen !== proactivePlanGenRef.current) return
        cachedSyncPlanRef.current = null
        setCachedSyncPlan(null)
      } finally {
        if (gen === proactivePlanGenRef.current) {
          setProactivePlanningSync(false)
        }
      }
    })()
  }, [clearSyncingTogglesUpToGen])

  const [configRevision, setConfigRevision] = useState(0)
  const latestRefreshRef = useRef(0)
  const refresh = useCallback(
    async (options?: { refreshVersions?: boolean }, fromPortable = false) => {
      const refreshId = ++latestRefreshRef.current
      if (!fromPortable) {
        invalidateCachedSyncPlan()
      }
      try {
        const repoStatus = window.api.getConfigRepoStatus().catch(() => null)
        const [loadedSettings, scanResult] = await Promise.all([
          window.api.getSettings().then(result => {
            setStartupSettingsLoaded(true)
            return result
          }),
          window.api.scan(options)
        ])
        // Keep later refreshes atomic when changing the central folder.
        const status = refreshId === 1 ? null : await repoStatus
        if (!fromPortable) setConfigRevision(value => value + 1)
        // A newer refresh is on its way. Showing this one could briefly undo a toggle it already includes.
        if (refreshId !== latestRefreshRef.current) return
        const mergedScan =
          pendingOptimisticRef.current.size > 0
            ? applyPendingOptimisticToggles(scanResult, pendingOptimisticRef.current.values())
            : scanResult
        setSettings(loadedSettings)
        setScan(mergedScan)
        if (refreshId === 1) {
          void repoStatus.then(result => {
            if (refreshId === latestRefreshRef.current) setConfigRepoStatus(result)
          })
        } else {
          setConfigRepoStatus(status)
        }
      } catch (err: unknown) {
        notify('error', err instanceof Error ? err.message : 'Failed to scan machine')
      } finally {
        if (refreshId === latestRefreshRef.current) setLoading(false)
      }
    },
    [invalidateCachedSyncPlan, notify]
  )

  useEffect(() => {
    let active = true
    let legacyDensity: string | null = null
    try {
      legacyDensity = window.localStorage.getItem('hca:view-density')
    } catch {
      // Some renderer origins do not have access to legacy storage.
    }
    void Promise.all([
      window.api.getViewDensity(legacyDensity)
        .then((density) => {
          if (!active) return
          savedViewDensity.current = density
          setViewDensity(density)
        })
        .catch(() => {
          if (active) notify('error', 'Could not load your saved view density.')
        }),
      window.api.getAppearanceStyle?.()
        .then((style) => {
          if (!active) return
          savedAppearanceStyle.current = style
          setAppearanceStyle(style)
        })
        .catch(() => {
          if (active) notify('error', 'Could not load your saved appearance style.')
        })
    ]).finally(() => {
      if (active) void refresh({ refreshVersions: true })
    })
    return () => {
      active = false
    }
  }, [notify, refresh])

  useEffect(() => {
    if (!loading) return
    const label = document.getElementById('startup-label')
    if (!label) return
    if (!startupSettingsLoaded) label.textContent = 'Loading settings…'
    else label.textContent = 'Checking harnesses…'
  }, [loading, startupSettingsLoaded])

  const setupFinished = !loading && scan !== null && settings?.onboardingCompleted === true
  useEffect(() => {
    if (!setupFinished) return
    void window.api.claimOnboardingTour?.()
      .then((firstUse) => {
        if (firstUse) startTour()
      })
      .catch(() => {
        // Without a saved record the tour could open again on every launch, so leave it closed.
      })
  }, [setupFinished, startTour])

  const refreshAfterPortable = useCallback(() => refresh(undefined, true), [refresh])
  const portable = usePortableSync(
    settings?.centralRoot,
    tab === 'portable' || syncPlan !== null,
    configRevision,
    refreshAfterPortable,
    restoringConfig || applyingSync || liveSyncState === 'syncing',
    {
      onBeforeMutation: invalidateCachedSyncPlan,
      onAppliedChanges: runProactiveSyncPreview
    }
  )

  const handleManualRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await refresh({ refreshVersions: true })
      notify('success', 'Refreshed configurations from disk')
    } finally {
      setRefreshing(false)
    }
  }, [notify, refresh])

  const drainAutoSync = useCallback(async () => {
    if (syncRunningRef.current || manualPreviewOpenRef.current) return
    invalidateCachedSyncPlan()
    syncRunningRef.current = true
    const run = (async () => {
      while (true) {
        if (manualPreviewOpenRef.current) {
          setLiveSyncState('idle')
          clearSyncingTogglesUpToGen(null)
          break
        }
        const targetGen = syncGenRef.current
        setLiveSyncState('syncing')
        try {
          const plan = await window.api.planSync()
          const actionable = plan.summary.toCreate + plan.summary.toUpdate
          const skippedItems = plan.items.filter((i) => i.action === 'skip')
          const skippedWarnings = skippedItems.map(
            (i) => `${i.harnessName} — ${i.assetId}: ${i.reason}`
          )
          let finalWarnings: string[] = [...skippedWarnings]
          let hasIssues = plan.summary.conflicts > 0 || skippedItems.length > 0

          if (actionable > 0) {
            const result = await window.api.applySync(plan.planId)
            finalWarnings = result.warnings ?? skippedWarnings
            hasIssues =
              hasIssues ||
              result.conflicts.length > 0 ||
              result.errors.length > 0 ||
              finalWarnings.length > 0
          }

          setSyncWarnings(Array.from(new Set(finalWarnings)))
          await refresh()
          clearSyncingTogglesUpToGen(targetGen)

          // If another toggle arrived while syncing, loop again for the latest state!
          if (syncGenRef.current !== targetGen) continue

          setLiveSyncState(hasIssues ? 'attention' : 'synced')
          break
        } catch (err: unknown) {
          if (syncGenRef.current !== targetGen) continue
          clearSyncingTogglesUpToGen(null)
          setLiveSyncState('error')
          notify('error', err instanceof Error ? err.message : 'Auto-sync failed')
          break
        }
      }
    })()
    syncPromiseRef.current = run
    try {
      await run
    } finally {
      syncRunningRef.current = false
      syncPromiseRef.current = null
    }
  }, [clearSyncingTogglesUpToGen, invalidateCachedSyncPlan, notify, refresh])

  const scheduleAutoSync = useCallback((): number | null => {
    if (settings?.autoSyncOnToggle === false || manualPreviewOpenRef.current) return null
    invalidateCachedSyncPlan()
    syncGenRef.current += 1
    const gen = syncGenRef.current
    setLiveSyncState('syncing')
    if (syncDebounceRef.current !== null) {
      window.clearTimeout(syncDebounceRef.current)
    }
    syncDebounceRef.current = window.setTimeout(() => {
      syncDebounceRef.current = null
      void drainAutoSync()
    }, 250)
    return gen
  }, [drainAutoSync, invalidateCachedSyncPlan, settings?.autoSyncOnToggle])

  const handlePreviewSync = async (options?: { initialFilter?: PreviewFilter }): Promise<void> => {
    if (planningSync || proactivePlanningSync) return
    const cached = cachedSyncPlanRef.current
    if (cached) {
      manualPreviewOpenRef.current = true
      setSyncPreviewInitialFilter(options?.initialFilter ?? 'all')
      setSyncPlan(cached)
      if (tab === 'portable' && !portable.busy) {
        void portable.run({ action: 'check' })
      }
      return
    }
    setPlanningSync(true)
    try {
      // Serialize with any pending or in-flight auto-sync so the manual planId stays valid
      if (syncDebounceRef.current !== null) {
        window.clearTimeout(syncDebounceRef.current)
        syncDebounceRef.current = null
        clearSyncingTogglesUpToGen(null)
      }
      manualPreviewOpenRef.current = true
      if (syncPromiseRef.current) {
        await syncPromiseRef.current
      }
      const plan = await window.api.planSync()
      setSyncPreviewInitialFilter(options?.initialFilter ?? 'all')
      setSyncPlan(plan)
      if (tab === 'portable' && !portable.busy) {
        void portable.run({ action: 'check' })
      }
    } catch (err: unknown) {
      manualPreviewOpenRef.current = false
      notify('error', err instanceof Error ? err.message : 'Failed to build sync plan')
    } finally {
      setPlanningSync(false)
    }
  }

  const openConflictsPreview = (): void => {
    void handlePreviewSync({ initialFilter: 'conflict' })
  }

  const closeSyncPreview = (applied?: SyncApplyResult): void => {
    setSyncPlan(null)
    setSyncPreviewInitialFilter('all')
    manualPreviewOpenRef.current = false
    if (!keepsPreviewNotice(applied)) portable.clearPreview()
  }

  const handleApplySync = async (options?: { includePortablePush?: boolean }): Promise<void> => {
    if (!syncPlan) return
    const actionable = syncPlan.summary.toCreate + syncPlan.summary.toUpdate
    const shouldPushPortable = Boolean(
      options?.includePortablePush && portable.state?.status === 'push'
    )
    if (actionable === 0 && !shouldPushPortable) return

    invalidateCachedSyncPlan()
    setApplyingSync(true)
    try {
      let harnessResult: SyncApplyResult | undefined
      if (actionable > 0) {
        harnessResult = await window.api.applySync(syncPlan.planId)
        setSyncWarnings(Array.from(new Set(harnessResult.warnings ?? [])))
        const hasIssues =
          harnessResult.conflicts.length > 0 ||
          harnessResult.errors.length > 0 ||
          harnessResult.warnings.length > 0
        setLiveSyncState(hasIssues ? 'attention' : 'synced')
      }

      let portableFailedMessage: string | null = null
      let portablePushed = false
      if (shouldPushPortable && portable.state?.status === 'push') {
        const pushResult = await portable.run({ action: 'push', token: portable.state.token })
        if (pushResult?.status === 'current') {
          portablePushed = true
        } else if (pushResult?.approvalExpired) {
          portableFailedMessage =
            pushResult.message || 'Portable Config changed before uploading. Check again.'
        } else if (pushResult?.status === 'review' || pushResult?.status === 'conflict') {
          portableFailedMessage = 'Portable Config needs manual review before uploading.'
        } else {
          portableFailedMessage = pushResult?.message || 'Failed to upload Portable Config.'
        }
      }

      if (actionable > 0) {
        closeSyncPreview(harnessResult)
        await refresh(undefined, portablePushed)
      } else if (portablePushed) {
        closeSyncPreview()
      }

      if (harnessResult && harnessResult.errors.length > 0) {
        notify(
          'error',
          `Applied ${harnessResult.applied}, ${harnessResult.errors.length} error(s).${
            portableFailedMessage ? ` ${portableFailedMessage}` : ''
          }`
        )
      } else if (portableFailedMessage) {
        notify('error', portableFailedMessage)
      } else if (harnessResult) {
        const warnSuffix =
          harnessResult.warnings.length > 0 ? ` (${harnessResult.warnings.length} warning(s))` : ''
        const portableSuffix = portablePushed ? ' Uploaded Portable Config.' : ''
        notify(
          'success',
          `Synced! ${harnessResult.applied} applied, ${harnessResult.unchanged} already up to date${
            harnessResult.conflicts.length > 0
              ? `, ${harnessResult.conflicts.length} conflict(s) skipped`
              : ''
          }${warnSuffix}.${portableSuffix}`
        )
      } else if (portablePushed) {
        notify('success', 'Uploaded Portable Config changes.')
      }
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Sync failed')
    } finally {
      setApplyingSync(false)
    }
  }

  const handlePortablePreviewAction = async (
    action: 'check' | 'pull' | 'restore'
  ): Promise<void> => {
    if (action === 'check') {
      await portable.run({ action: 'check' })
      return
    }
    if (!portable.state || portable.state.status !== action) return
    const result = await portable.run({ action, token: portable.state.token })
    if (!result) return
    if (result.applied || result.status === 'current') {
      portable.clearPreview()
      if (manualPreviewOpenRef.current) {
        const nextPlan = await window.api.planSync()
        setSyncPlan(nextPlan)
      }
      notify(
        'success',
        action === 'pull'
          ? 'Updated Portable Config and refreshed sync preview.'
          : 'Restored Portable Config sources and refreshed sync preview.'
      )
    } else if (result.approvalExpired || result.status === 'error') {
      notify('error', result.message || 'Could not update Portable Config.')
    }
  }

  const handleOpenPortableFromPreview = (): void => {
    closeSyncPreview()
    setTab('portable')
  }

  const handlePickCentralRoot = async (): Promise<void> => {
    const picked = await window.api.pickDirectory()
    if (!picked) return
    await window.api.updateCentralRoot(picked)
    await refresh()
    notify('success', 'Central directory updated')
  }

  const handleResetCentralRoot = async (): Promise<void> => {
    await window.api.updateCentralRoot(null)
    await refresh()
    notify('success', 'Central directory reset to default')
  }

  const handleRestoreConfigSources = async (): Promise<ConfigRepoSyncResult> => {
    setRestoringConfig(true)
    try {
      const res = await window.api.restoreConfigSources()
      await refresh()
      notify(res.ok ? 'success' : 'error', res.message)
      if (res.ok) {
        setRestoreBannerDismissed(false)
        await handlePreviewSync()
      }
      return res
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to restore config sources'
      notify('error', message)
      return { ok: false, message }
    } finally {
      setRestoringConfig(false)
    }
  }

  const handleCloneConfigRepo = async (
    repoUrl: string
  ): Promise<ConfigRepoSyncResult> => {
    try {
      const res = await window.api.cloneConfigRepo(repoUrl)
      await refresh()
      notify(res.ok ? 'success' : 'error', res.message)
      return res
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to clone config repository'
      notify('error', message)
      return { ok: false, message }
    }
  }

  const handleToggleHarness = async (harnessId: string, enabled: boolean): Promise<void> => {
    if (pendingHarnesses.has(harnessId)) return
    invalidateCachedSyncPlan()
    setPendingHarnesses((prev) => new Map(prev).set(harnessId, enabled))

    // Each save reads and rewrites the settings file, so keep rapid changes in order.
    harnessSaveQueue.current = harnessSaveQueue.current.then(async () => {
      try {
        const saved = await window.api.setHarnessEnabled(harnessId, enabled)
        setSettings(saved)
        setScan((prev) => prev && {
          ...prev,
          harnesses: prev.harnesses.map((h) => h.id === harnessId ? { ...h, enabled } : h)
        })
        await refresh()
      } catch {
        notify('error', 'Could not save the harness setting.')
      } finally {
        setPendingHarnesses((prev) => {
          const next = new Map(prev)
          next.delete(harnessId)
          return next
        })
      }
    })
    await harnessSaveQueue.current
  }

  const handleAddCustomHarness = async (def: Omit<CustomHarnessDefinition, 'id'>): Promise<void> => {
    await window.api.addCustomHarness(def)
    await refresh()
    notify('success', `Added custom harness "${def.name}"`)
  }

  const handleRemoveCustomHarness = async (harnessId: string): Promise<void> => {
    await window.api.removeCustomHarness(harnessId)
    await refresh()
    notify('success', 'Removed custom harness')
  }

  const handleResolveConflict = async (
    conflictId: string,
    action: ConflictResolutionAction
  ): Promise<void> => {
    invalidateCachedSyncPlan()
    try {
      const res = await window.api.resolveConflict(conflictId, action)
      await refresh()
      if (manualPreviewOpenRef.current) {
        const nextPlan = await window.api.planSync()
        setSyncPlan(nextPlan)
      }
      notify('success', res.message)
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to resolve conflict')
    }
  }

  const handleSaveMcp = async (entry: CanonicalMcpEntry): Promise<void> => {
    await window.api.saveMcp(entry)
    await refresh()
    scheduleAutoSync()
    notify('success', `Saved MCP server "${entry.id}"`)
  }

  const handleDeleteMcp = async (serverId: string): Promise<void> => {
    await window.api.deleteMcp(serverId)
    await refresh()
    notify('success', `Removed MCP server "${serverId}"`)
  }

  const runOptimisticToggle = useCallback(
    async (
      section: ToggleSection,
      id: string,
      enabled: boolean,
      persist: () => Promise<void>,
      errorLabel: string
    ): Promise<void> => {
      const key = makeToggleSyncKey(section, id)
      const seq = ++toggleSeqRef.current
      const op: OptimisticToggleOp = { section, id, enabled }

      invalidateCachedSyncPlan()
      pendingOptimisticRef.current.set(key, { ...op, seq })
      setScan((prev) => (prev ? applyOptimisticToggle(prev, op) : prev))
      syncingToggleMetaRef.current.set(key, { seq, targetSyncGen: null })
      syncSyncingToggleKeysState()

      const prevTask = toggleQueueRef.current.get(key) ?? Promise.resolve()
      const currentTask = prevTask.then(async () => {
        try {
          await persist()
          if (pendingOptimisticRef.current.get(key)?.seq === seq) {
            pendingOptimisticRef.current.delete(key)
          }
          if (syncingToggleMetaRef.current.get(key)?.seq !== seq) {
            return
          }
          await refresh()
          if (syncingToggleMetaRef.current.get(key)?.seq !== seq) {
            return
          }
          const scheduledGen = scheduleAutoSync()
          if (scheduledGen !== null) {
            syncingToggleMetaRef.current.set(key, { seq, targetSyncGen: scheduledGen })
          } else {
            syncingToggleMetaRef.current.delete(key)
            syncSyncingToggleKeysState()
          }
        } catch (err: unknown) {
          if (pendingOptimisticRef.current.get(key)?.seq === seq) {
            pendingOptimisticRef.current.delete(key)
          }
          if (syncingToggleMetaRef.current.get(key)?.seq === seq) {
            syncingToggleMetaRef.current.delete(key)
            syncSyncingToggleKeysState()
          }
          await refresh()
          notify('error', err instanceof Error ? err.message : errorLabel)
        }
      })
      const settledTask = currentTask.catch(() => {})
      toggleQueueRef.current.set(key, settledTask)
      await settledTask
      if (toggleQueueRef.current.get(key) === settledTask) {
        toggleQueueRef.current.delete(key)
      }
    },
    [invalidateCachedSyncPlan, notify, refresh, scheduleAutoSync, syncSyncingToggleKeysState]
  )

  const handleToggleSkillEnabled = (skillId: string, enabled: boolean): Promise<void> =>
    runOptimisticToggle(
      'skill',
      skillId,
      enabled,
      () => window.api.setSkillEnabled(skillId, enabled),
      'Failed to toggle skill'
    )

  const handleTogglePluginEnabled = (pluginId: string, enabled: boolean): Promise<void> =>
    runOptimisticToggle(
      'plugin',
      pluginId,
      enabled,
      () => window.api.setPluginEnabled(pluginId, enabled),
      'Failed to toggle plugin'
    )

  const handleToggleInstructionEnabled = (instructionId: string, enabled: boolean): Promise<void> =>
    runOptimisticToggle(
      'instruction',
      instructionId,
      enabled,
      () => window.api.setInstructionEnabled(instructionId, enabled),
      'Failed to toggle instruction'
    )

  const handleToggleAgentEnabled = (agentId: string, enabled: boolean): Promise<void> =>
    runOptimisticToggle(
      'agent',
      agentId,
      enabled,
      () => window.api.setAgentEnabled(agentId, enabled),
      'Failed to toggle agent'
    )

  const handleToggleMcpEnabled = (entry: CanonicalMcpEntry, enabled: boolean): Promise<void> =>
    runOptimisticToggle(
      'mcp',
      entry.id,
      enabled,
      async () => {
        await window.api.saveMcp({ ...entry, enabled })
      },
      'Failed to toggle MCP server'
    )

  const handleImportDiscovered = async (
    assetId: string,
    mode: TransferMode = 'move-and-link'
  ): Promise<void> => {
    try {
      if (syncDebounceRef.current !== null) {
        window.clearTimeout(syncDebounceRef.current)
        syncDebounceRef.current = null
      }
      if (syncPromiseRef.current) {
        await syncPromiseRef.current
      }
      const res = await window.api.importDiscoveredAsset(assetId, mode)
      await refresh()
      scheduleAutoSync()
      notify('success', res.message)
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to transfer item')
    }
  }

  const handleReplaceDuplicate = async (assetId: string): Promise<void> => {
    try {
      const res = await window.api.replaceDuplicateAsset(assetId)
      await refresh()
      notify('success', res.message)
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to replace duplicate')
    }
  }

  const handleSetDiscoveredIgnored = async (assetId: string, ignored: boolean): Promise<void> => {
    await window.api.setDiscoveredIgnored(assetId, ignored)
    await refresh()
    notify('success', ignored ? 'Hidden — kept local in its harness.' : 'Restored to discovered list.')
  }

  const handleSetDiscoveredIgnoredBatch = async (
    assetIds: string[],
    ignored: boolean
  ): Promise<void> => {
    if (assetIds.length === 0) return
    await window.api.setDiscoveredIgnoredBatch(assetIds, ignored)
    await refresh()
    notify(
      'success',
      ignored
        ? `Hidden ${assetIds.length} built-in item${assetIds.length === 1 ? '' : 's'} — kept local in harness.`
        : `Restored ${assetIds.length} item${assetIds.length === 1 ? '' : 's'} to discovered list.`
    )
  }

  const handleSaveSectionGroups = async (
    section: AssetGroupSection,
    nextConfig: SectionGroupsConfig
  ): Promise<void> => {
    try {
      invalidateCachedSyncPlan()
      const updated = await window.api.saveSectionGroups(section, nextConfig)
      setSettings(updated)
      setConfigRevision(value => value + 1)
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to save groups')
    }
  }

  const activeHarnesses = (scan?.harnesses.filter((h) => h.enabled) ?? []).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  )
  const detectedHarnesses = scan?.harnesses.filter((h) => h.detected) ?? []
  const conflicts = scan?.conflicts ?? []
  const disabledSkills = scan?.disabledSkills ?? []
  const centralPlugins = scan?.plugins ?? []
  const disabledPlugins = scan?.disabledPlugins ?? []
  const pluginRepos = scan?.pluginRepos ?? []
  const instructions = scan?.instructions ?? []
  const agents = scan?.agents ?? []
  const discoveredAssets = scan?.discoveredAssets ?? []
  const discoveredMcps = discoveredAssets.filter((a) => a.kind === 'mcp')
  const discoveredInstructions = discoveredAssets.filter((a) => a.kind === 'instruction')
  const discoveredAgents = discoveredAssets.filter((a) => a.kind === 'agent')
  const discoveredPlugins = discoveredAssets.filter((a) => a.kind === 'plugin')
  const importableDiscovered = discoveredAssets.filter(
    (a) => a.canImport && !a.ignored && !a.isBuiltIn
  )
  const importableDiscoveredCount = importableDiscovered.length
  const discoveredDestination =
    importableDiscovered.find((a) => a.kind === 'skill') ?? importableDiscovered[0]
  const missingConfigSourceCount = countMissingConfigSources(configRepoStatus)
  const outOfSyncActiveHarnesses = getOutOfSyncActiveHarnesses(scan?.harnesses ?? [])
  const versionWarningFingerprint = getVersionWarningFingerprint(outOfSyncActiveHarnesses)
  const versionWarningSummary = formatOutOfSyncSummary(outOfSyncActiveHarnesses)
  const showGlobalVersionBanner =
    outOfSyncActiveHarnesses.length > 0 &&
    dismissedVersionFingerprint !== versionWarningFingerprint &&
    tab !== 'harnesses'

  const isMac = window.api.platform === 'darwin'

  if (loading || !settings || !scan) return null

  const navCounts = computeSidebarNavCounts(scan)
  const portableIndicator = getPortableSyncIndicator(portable.state)
  const portableNavIndicator: SidebarNavStatusIndicator | undefined =
    portableIndicator.tone !== 'neutral'
      ? {
          tone: portableIndicator.tone,
          tooltip: portableIndicator.tooltip,
          status: portableIndicator.status,
          outOfSync: portableIndicator.outOfSync
        }
      : undefined

  const navItems: Array<{
    key: TabKey
    label: string
    icon: React.ReactNode
    badge?: NavFractionCount
    badgeTone?: 'indigo'
    statusIndicator?: SidebarNavStatusIndicator
  }> = [
    { key: 'overview', label: 'Overview', icon: <LayoutDashboardIcon size={16} /> },
    {
      key: 'harnesses',
      label: 'Harnesses',
      icon: <CpuIcon size={16} />,
      badge: navCounts.harnesses,
      badgeTone: 'indigo'
    },
    {
      key: 'skills',
      label: 'Skills',
      icon: <BookOpenIcon size={16} />,
      badge: navCounts.skills
    },
    {
      key: 'instructions',
      label: 'Instructions',
      icon: <FileTextIcon size={16} />,
      badge: navCounts.instructions
    },
    {
      key: 'agents',
      label: 'Agents',
      icon: <BotIcon size={16} />,
      badge: navCounts.agents
    },
    {
      key: 'agent-builder',
      label: 'Agent Builder',
      icon: <WandIcon size={16} />
    },
    {
      key: 'mcps',
      label: 'MCP Servers',
      icon: <PlugIcon size={16} />,
      badge: navCounts.mcps
    },
    {
      key: 'plugins',
      label: 'Plugins',
      icon: <PuzzleIcon size={16} />,
      badge: navCounts.plugins
    },
    {
      key: 'portable',
      label: 'Portable Config',
      icon: <CloudIcon size={16} />,
      statusIndicator: portableNavIndicator
    },
    { key: 'settings', label: 'Settings', icon: <SettingsIcon size={16} /> }
  ]

  const isTabular = appearanceStyle === 'tabular'

  const liveSyncStatusEl = (
    <AnimatePresence>
      {liveSyncState !== 'idle' && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.18 }}
          className="flex items-center justify-between text-[11px] pt-0.5 overflow-hidden"
        >
          <span className="text-slate-500">Status</span>
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              liveSyncState === 'syncing'
                ? 'text-indigo-300'
                : liveSyncState === 'synced'
                  ? 'text-emerald-300'
                  : liveSyncState === 'attention'
                    ? 'text-amber-300'
                    : 'text-rose-300'
            }`}
          >
            {liveSyncState === 'syncing' && <RefreshCwIcon size={12} animate />}
            {liveSyncState === 'synced' && <CheckCircleIcon size={12} />}
            {liveSyncState === 'attention' && <AlertTriangleIcon size={12} />}
            {liveSyncState === 'syncing'
              ? `Syncing... ${
                  syncElapsedSec >= 60
                    ? `${Math.floor(syncElapsedSec / 60)}m ${String(syncElapsedSec % 60).padStart(2, '0')}s`
                    : `${syncElapsedSec}s`
                }`
              : liveSyncState === 'synced'
                ? 'Synced'
                : liveSyncState === 'attention'
                  ? 'Needs review'
                  : 'Sync error'}
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  )

  const workspace = (
    <div
      className={`h-screen w-screen flex ${
        isTabular ? 'bg-[#0a0c10]' : 'bg-[#0b0e14]'
      } text-slate-100 overflow-hidden`}
    >
      {/* Sidebar */}
      <aside
        className={
          isTabular
            ? `w-52 shrink-0 border-r border-white/[0.07] bg-[#080a0e] flex flex-col justify-between gap-2 ${isMac ? 'px-3 pb-3 pt-0' : 'p-3'}`
            : `w-60 shrink-0 border-r border-slate-800/80 bg-[#0d111a] flex flex-col justify-between gap-3 ${isMac ? 'px-4 pb-4 pt-0' : 'p-4'}`
        }
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          {isMac && <div className={`h-10 ${isTabular ? '-mx-3' : '-mx-4'} shrink-0 app-drag`} />}
          <div className={isTabular ? 'space-y-4' : 'space-y-6'}>
            {/* Brand */}
            <div
              className={`flex items-center justify-between ${
                isTabular ? 'gap-1 px-0.5 pt-1' : 'gap-2 px-2 pt-1'
              }`}
            >
              <div className={`flex items-center ${isTabular ? 'gap-2' : 'gap-2.5'} min-w-0`}>
                <div
                  className={`${
                    isTabular ? 'h-7 w-7' : 'h-8 w-8'
                  } rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20 shrink-0`}
                >
                  <LayersIcon size={isTabular ? 15 : 16} />
                </div>
                <div className="min-w-0">
                  <div
                    className={`${
                      isTabular ? 'text-xs' : 'text-sm'
                    } font-semibold text-white leading-tight truncate`}
                  >
                    Harness Adapter
                  </div>
                  {!isTabular && <div className="text-[11px] text-slate-500">Config Hub</div>}
                </div>
              </div>
              <div className={`flex items-center gap-0.5 shrink-0 ${isMac ? 'app-no-drag' : ''}`}>
                <IconButton
                  tooltip="Refresh from disk"
                  tooltipSide="right"
                  size={isTabular ? 'xs' : 'sm'}
                  disabled={refreshing}
                  onClick={() => void handleManualRefresh()}
                >
                  <RefreshCwIcon
                    size={14}
                    animate={refreshing}
                    className={refreshing ? 'text-indigo-300' : ''}
                  />
                </IconButton>
              </div>
            </div>

            {/* Nav */}
            <nav className={isTabular ? 'space-y-0.5' : 'space-y-1'}>
              {navItems.map((item) => (
                <SidebarNavItem
                  key={item.key}
                  label={item.label}
                  icon={item.icon}
                  active={tab === item.key}
                  compact={isTabular}
                  badge={item.badge}
                  badgeTone={item.badgeTone}
                  statusIndicator={item.statusIndicator}
                  tourMark={`nav-${item.key}`}
                  onClick={() => setTab(item.key)}
                />
              ))}
            </nav>
          </div>
        </div>

        {/* Bottom Sync CTA */}
        {isTabular ? (
          <div className="border-t border-white/[0.08] pt-3 space-y-2">
            <div className="flex items-center gap-1.5 px-0.5 text-[11px] text-slate-400">
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)] shrink-0"
                aria-hidden="true"
              />
              <span className="truncate">
                {activeHarnesses.length} active{' '}
                {activeHarnesses.length === 1 ? 'harness' : 'harnesses'}
              </span>
            </div>
            {liveSyncStatusEl}
            <SyncCtaButton
              label="Preview & Sync"
              loading={planningSync}
              proactivePlanning={proactivePlanningSync}
              cachedPlan={cachedSyncPlan}
              portableIndicator={portableIndicator}
              conflictCount={conflicts.length}
              onClick={() => void handlePreviewSync()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors shadow-md shadow-indigo-500/20 cursor-pointer"
            />
          </div>
        ) : (
          <div className="rounded-xl border border-slate-800 bg-[#111622] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Active Harnesses</span>
              <span className="font-semibold text-emerald-300">{activeHarnesses.length}</span>
            </div>
            {liveSyncStatusEl}
            <SyncCtaButton
              label="Preview & Sync"
              loading={planningSync}
              proactivePlanning={proactivePlanningSync}
              cachedPlan={cachedSyncPlan}
              portableIndicator={portableIndicator}
              conflictCount={conflicts.length}
              onClick={() => void handlePreviewSync()}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors shadow-md shadow-indigo-500/20 cursor-pointer"
            />
          </div>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {isMac && <div className="h-7 shrink-0 app-drag" />}
        <main
          ref={mainRef}
          className={
            isTabular
              ? isMac
                ? 'flex-1 overflow-y-auto px-6 pb-6 pt-2'
                : 'flex-1 overflow-y-auto p-6'
              : isMac
                ? 'flex-1 overflow-y-auto px-7 pb-7 pt-2'
                : 'flex-1 overflow-y-auto p-7'
          }
        >
        <AnimatePresence>
          {tab !== 'portable' && configRepoStatus?.needsRestore && !restoreBannerDismissed && (
            <motion.div
              key="config-restore-banner"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span className="text-xs text-amber-100 truncate">
                  <span className="font-semibold">
                    {missingConfigSourceCount} missing source
                    {missingConfigSourceCount === 1 ? '' : 's'}
                  </span>{' '}
                  from sources.json
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <IconButton
                  tooltip="Restore missing sources & sync"
                  variant="primary"
                  size="sm"
                  disabled={restoringConfig || !!portable.busy}
                  onClick={() => void handleRestoreConfigSources()}
                >
                  {restoringConfig ? (
                    <RefreshCwIcon size={14} animate />
                  ) : (
                    <ArchiveRestoreIcon size={14} />
                  )}
                </IconButton>
                <IconButton
                  tooltip="Dismiss"
                  variant="warning"
                  size="xs"
                  onClick={() => setRestoreBannerDismissed(true)}
                >
                  <XIcon size={14} />
                </IconButton>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showGlobalVersionBanner && (
            <motion.div
              key={`version-info-${versionWarningFingerprint}`}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="mb-5 rounded-xl border border-sky-500/25 bg-sky-500/[0.07] px-4 py-2.5 flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Info className="w-4 h-4 shrink-0 text-sky-400" aria-hidden="true" />
                <div className="min-w-0 text-xs truncate">
                  <span className="font-medium text-sky-100">{versionWarningSummary.headline}</span>
                  {versionWarningSummary.detail && (
                    <span className="text-sky-200/75 ml-1.5">
                      {outOfSyncActiveHarnesses.length > 1
                        ? `· ${versionWarningSummary.detail}`
                        : versionWarningSummary.detail}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <IconButton
                  tooltip="View harnesses"
                  variant="info"
                  size="xs"
                  onClick={() => setTab('harnesses')}
                >
                  <ArrowRightIcon size={14} />
                </IconButton>
                <IconButton
                  tooltip="Dismiss"
                  variant="info"
                  size="xs"
                  onClick={() => setDismissedVersionFingerprint(versionWarningFingerprint)}
                >
                  <XIcon size={14} />
                </IconButton>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {syncWarnings.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex items-start justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                  <AlertTriangleIcon size={14} className="text-amber-400 shrink-0" />
                  Sync Warnings ({syncWarnings.length})
                </div>
                <ul className="text-xs text-amber-100/85 list-disc list-inside space-y-0.5">
                  {syncWarnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
              <IconButton
                tooltip="Dismiss warnings"
                variant="warning"
                size="xs"
                onClick={() => setSyncWarnings([])}
                className="shrink-0"
              >
                <XIcon size={14} />
              </IconButton>
            </motion.div>
          )}
        </AnimatePresence>

        <FadeSlide key={tab} direction="up" distance={4} duration={0.11}>
            {tab === 'overview' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between gap-3">
                  <h1 className="text-2xl font-semibold text-white">Overview</h1>
                  <HoverActionButton
                    onClick={startTour}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-800/60 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-700 transition-colors cursor-pointer"
                  >
                    <CompassIcon size={14} className="text-cyan-300" />
                    Take the tour
                  </HoverActionButton>
                </div>

                {/* Stats Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-4">
                    <div className="text-xs text-slate-400">Active Harnesses</div>
                    <div className="text-2xl font-semibold text-white mt-1">
                      {activeHarnesses.length}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      {detectedHarnesses.length} detected
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-4">
                    <div className="text-xs text-slate-400">Central Skills</div>
                    <div className="text-2xl font-semibold text-white mt-1">
                      {scan.skills.length}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      {scan.repos.length} git repo{scan.repos.length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-4">
                    <div className="text-xs text-slate-400">MCP Servers</div>
                    <div className="text-2xl font-semibold text-white mt-1">{scan.mcps.length}</div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      <LocationLink path="mcps.json" basePath={settings.centralRoot} />
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-4">
                    <div className="text-xs text-slate-400">Conflicts</div>
                    <div
                      className={`text-2xl font-semibold mt-1 ${
                        conflicts.length > 0 ? 'text-amber-300' : 'text-emerald-400'
                      }`}
                    >
                      {conflicts.length}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      {conflicts.length > 0 ? 'Needs review' : 'All clean'}
                    </div>
                  </div>
                </div>

                {/* Central Directory Banner */}
                <div className="rounded-xl border border-slate-800 bg-[#0e121c] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <FolderOpenIcon size={16} className="text-indigo-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-300">Central Directory</div>
                      <div className="text-xs font-mono text-slate-400 truncate">
                        <LocationLink path={settings.centralRoot} />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <IconButton
                      tooltip="Open central folder"
                      variant="subtle"
                      onClick={() => void window.api.openPathInExplorer(settings.centralRoot)}
                    >
                      <FolderOpenIcon size={15} />
                    </IconButton>
                    <IconButton
                      tooltip="Change central directory"
                      variant="ghost"
                      onClick={() => setTab('settings')}
                    >
                      <SettingsIcon size={15} />
                    </IconButton>
                  </div>
                </div>

                {/* Discovered Pre-Existing Assets Banner */}
                {discoveredDestination && (
                  <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 flex items-center justify-between gap-4">
                    <div className="text-xs text-indigo-100">
                      <span className="font-semibold">
                        {importableDiscoveredCount} pre-existing item
                        {importableDiscoveredCount === 1 ? '' : 's'}
                      </span>{' '}
                      outside central store
                    </div>
                    <IconButton
                      tooltip="View & transfer discovered items"
                      variant="primary"
                      onClick={() => setTab(discoveredTabs[discoveredDestination.kind], true)}
                    >
                      <ArrowRightIcon size={15} />
                    </IconButton>
                  </div>
                )}

                {/* Conflict Alert */}
                {conflicts.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <AlertTriangle size={16} className="text-amber-400 shrink-0" aria-hidden="true" />
                      <div className="text-xs text-amber-100">
                        <span className="font-semibold">
                          {conflicts.length} conflict{conflicts.length === 1 ? '' : 's'}
                        </span>{' '}
                        skipped
                      </div>
                    </div>
                    <IconButton
                      tooltip="Review conflicts in Preview & Sync"
                      variant="warning"
                      onClick={openConflictsPreview}
                    >
                      <ArrowRightIcon size={15} />
                    </IconButton>
                  </div>
                )}

                {/* Active Harnesses Preview */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Active Harnesses</h2>
                    <IconButton
                      tooltip={`Manage all ${scan.harnesses.length} harnesses`}
                      variant="ghost"
                      size="xs"
                      onClick={() => setTab('harnesses')}
                    >
                      <ArrowRightIcon size={14} />
                    </IconButton>
                  </div>
                  {activeHarnesses.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-6 text-center text-xs text-slate-400">
                      No harnesses enabled.{' '}
                      <button
                        type="button"
                        onClick={() => setTab('harnesses')}
                        className="text-indigo-400 hover:underline cursor-pointer"
                      >
                        Configure
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {activeHarnesses.map((h) => (
                        <div
                          key={h.id}
                          className="rounded-xl border border-slate-800 bg-[#0e121c] p-3.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <CheckCircleIcon size={14} className="text-emerald-400 shrink-0" />
                              <span className="text-xs font-semibold text-white truncate">
                                {h.name}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-1">
                              {h.syncedSkillCount} linked · {h.existingSkillCount} total
                            </div>
                          </div>
                          <span className="text-[10px] font-mono text-slate-500 shrink-0">
                            {h.category}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

        {tab === 'harnesses' && (
          <HarnessesView
            harnesses={scan.harnesses}
            density={viewDensity}
            onDensityChange={handleDensityChange}
            pendingHarnesses={pendingHarnesses}
            onToggle={handleToggleHarness}
            onAddCustom={handleAddCustomHarness}
            onRemoveCustom={handleRemoveCustomHarness}
            onOpenPath={(p) => window.api.openPathInExplorer(p)}
            onPickDirectory={() => window.api.pickDirectory()}
          />
        )}

        {tab === 'skills' && (
          <SkillsView
            openDiscovered={openDiscovered}
            skills={scan.skills}
            disabledSkills={disabledSkills}
            syncingIds={getSectionSyncingIds(syncingToggleKeys, 'skill')}
            skillsDirPath={`${settings.centralRoot.replace(/[\\/]+$/, '')}${settings.centralRoot.includes('\\') ? '\\' : '/'}skills`}
            repos={scan.repos}
            discoveredAssets={discoveredAssets}
            conflicts={conflicts.filter((c) => c.kind === 'skill')}
            onOpenConflicts={openConflictsPreview}
            groupsConfig={settings.assetGroups?.skills ?? EMPTY_SECTION_GROUPS}
            onChangeGroups={(next) => handleSaveSectionGroups('skills', next)}
            density={viewDensity}
            onDensityChange={handleDensityChange}
            appearanceStyle={appearanceStyle}
            onCreateSkill={async (input) => {
              await window.api.createSkill(input)
              await refresh()
              scheduleAutoSync()
              notify('success', `Created local skill "${input.name}"`)
            }}
            onReadSkill={(id) => window.api.readSkill(id)}
            onSaveSkill={async (id, content) => {
              await window.api.saveSkill(id, content)
              await refresh()
              notify('success', `Saved ${id}/SKILL.md`)
            }}
            onReadSkillFile={(id, relPath) => window.api.readSkillFile(id, relPath)}
            onSaveSkillFile={async (id, relPath, content) => {
              await window.api.saveSkillFile(id, relPath, content)
              await refresh()
              notify('success', `Saved ${id}/${relPath}`)
            }}
            onToggleSkillEnabled={handleToggleSkillEnabled}
            onDeleteSkill={async (id) => {
              await window.api.deleteSkill(id)
              await refresh()
              notify('success', `Removed skill "${id}"`)
            }}
            onImportDiscovered={handleImportDiscovered}
            onReplaceDuplicate={handleReplaceDuplicate}
            onSetDiscoveredIgnored={handleSetDiscoveredIgnored}
            onSetDiscoveredIgnoredBatch={handleSetDiscoveredIgnoredBatch}
            onOpenPath={(p) => window.api.openPathInExplorer(p)}
            onCloneRepo={async (url) => {
              try {
                const cloned = await window.api.cloneRepo(url)
                await refresh()
                notify(
                  'success',
                  `Cloned ${cloned.slug} (${cloned.skills.length} skill${cloned.skills.length === 1 ? '' : 's'} found)`
                )
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Git clone failed')
              }
            }}
            onCheckRepoUpdates={async (slug) => {
              try {
                const res = await window.api.checkRepoUpdates(slug)
                notify(
                  'success',
                  res.hasUpdates
                    ? `${slug}: Updates available! Click "Download Updates" to pull.`
                    : `${slug}: Already up to date.`
                )
                return res
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Update check failed')
                throw err
              }
            }}
            onPullRepo={async (slug) => {
              try {
                const res = await window.api.pullRepo(slug)
                await refresh()
                if (res.updated) scheduleAutoSync()
                notify('success', `${slug}: ${res.updated ? 'Updated!' : 'Already up to date.'}`)
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Git pull failed')
                throw err
              }
            }}
            onToggleRepoSkill={async (slug, rel, name, enabled) => {
              try {
                await window.api.setRepoSkillEnabled(slug, rel, name, enabled)
                await refresh()
                scheduleAutoSync()
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Failed to toggle skill')
              }
            }}
            onRemoveRepo={async (slug) => {
              await window.api.removeRepo(slug)
              await refresh()
              notify('success', `Removed cloned repo "${slug}"`)
            }}
          />
        )}

        {tab === 'instructions' && (
          <InstructionsView
            instructions={instructions}
            syncingIds={getSectionSyncingIds(syncingToggleKeys, 'instruction')}
            discoveredInstructions={discoveredInstructions}
            groupsConfig={settings.assetGroups?.instructions ?? EMPTY_SECTION_GROUPS}
            onChangeGroups={(next) => handleSaveSectionGroups('instructions', next)}
            density={viewDensity}
            onDensityChange={handleDensityChange}
            appearanceStyle={appearanceStyle}
            onCreate={async (input) => {
              await window.api.createInstruction(input)
              await refresh()
              scheduleAutoSync()
              notify('success', `Created instruction "${input.name}"`)
            }}
            onRead={(id) => window.api.readInstruction(id)}
            onSave={async (id, content) => {
              await window.api.saveInstruction(id, content)
              await refresh()
              scheduleAutoSync()
              notify('success', `Saved ${id}`)
            }}
            onToggle={handleToggleInstructionEnabled}
            onDelete={async (id) => {
              await window.api.deleteInstruction(id)
              await refresh()
              scheduleAutoSync()
              notify('success', `Deleted ${id}`)
            }}
            onImportDiscovered={handleImportDiscovered}
            onReplaceDuplicate={handleReplaceDuplicate}
            onSetDiscoveredIgnored={handleSetDiscoveredIgnored}
            onSetDiscoveredIgnoredBatch={handleSetDiscoveredIgnoredBatch}
            onOpenPath={(p) => window.api.openPathInExplorer(p)}
          />
        )}

        {tab === 'agents' && (
          <AgentsView
            agents={agents}
            syncingIds={getSectionSyncingIds(syncingToggleKeys, 'agent')}
            discoveredAgents={discoveredAgents}
            groupsConfig={settings.assetGroups?.agents ?? EMPTY_SECTION_GROUPS}
            onChangeGroups={(next) => handleSaveSectionGroups('agents', next)}
            density={viewDensity}
            onDensityChange={handleDensityChange}
            appearanceStyle={appearanceStyle}
            onCreate={async (input) => {
              await window.api.createAgent(input)
              await refresh()
              scheduleAutoSync()
              notify('success', `Created agent "${input.name}"`)
            }}
            onNewInBuilder={openAgentBuilderNew}
            onEditInBuilder={openAgentBuilderEdit}
            onRead={(id) => window.api.readAgent(id)}
            onSave={async (id, content) => {
              await window.api.saveAgent(id, content)
              await refresh()
              scheduleAutoSync()
              notify('success', `Saved ${id}`)
            }}
            onToggle={handleToggleAgentEnabled}
            onDelete={async (id) => {
              await window.api.deleteAgent(id)
              await refresh()
              scheduleAutoSync()
              notify('success', `Deleted ${id}`)
            }}
            onImportDiscovered={handleImportDiscovered}
            onReplaceDuplicate={handleReplaceDuplicate}
            onSetDiscoveredIgnored={handleSetDiscoveredIgnored}
            onSetDiscoveredIgnoredBatch={handleSetDiscoveredIgnoredBatch}
            onOpenPath={(p) => window.api.openPathInExplorer(p)}
          />
        )}

        {tab === 'agent-builder' && (
          <AgentBuilderView
            agents={agents}
            skills={scan.skills}
            disabledSkills={disabledSkills}
            plugins={scan.plugins ?? []}
            disabledPlugins={scan.disabledPlugins ?? []}
            mcps={scan.mcps}
            instructions={scan.instructions ?? []}
            harnesses={scan.harnesses}
            appearanceStyle={appearanceStyle}
            launchIntent={builderLaunchIntent}
            onConsumeLaunchIntent={() => setBuilderLaunchIntent(null)}
            onReadAgent={(id) => window.api.readAgent(id)}
            onReadInstruction={(id) => window.api.readInstruction(id)}
            onCreateAgent={async (input) => {
              const created = await window.api.createAgent(input)
              await refresh()
              scheduleAutoSync()
              notify('success', `Created agent "${created.name}"`)
              return created
            }}
            onSaveAgent={async (id, content) => {
              await window.api.saveAgent(id, content)
              await refresh()
              scheduleAutoSync()
              notify('success', `Saved ${id}`)
            }}
            onToggleAgent={handleToggleAgentEnabled}
            onEnableMcp={async (entry) => {
              await handleToggleMcpEnabled(entry, true)
            }}
            onEnableSkill={(id) => handleToggleSkillEnabled(id, true)}
            onEnablePlugin={(id) => handleTogglePluginEnabled(id, true)}
            onEnableInstruction={(id) => handleToggleInstructionEnabled(id, true)}
            onNavigateInstructions={() => setTab('instructions')}
          />
        )}

        {tab === 'mcps' && (
          <McpsView
            mcps={scan.mcps}
            compatibility={scan.mcpCompatibility}
            syncingIds={getSectionSyncingIds(syncingToggleKeys, 'mcp')}
            discoveredMcps={discoveredMcps}
            groupsConfig={settings.assetGroups?.mcps ?? EMPTY_SECTION_GROUPS}
            onChangeGroups={(next) => handleSaveSectionGroups('mcps', next)}
            density={viewDensity}
            onDensityChange={handleDensityChange}
            appearanceStyle={appearanceStyle}
            onSaveMcp={handleSaveMcp}
            onToggleMcp={handleToggleMcpEnabled}
            onDeleteMcp={handleDeleteMcp}
            onImportDiscovered={handleImportDiscovered}
            onReplaceDuplicate={handleReplaceDuplicate}
            onSetDiscoveredIgnored={handleSetDiscoveredIgnored}
            onSetDiscoveredIgnoredBatch={handleSetDiscoveredIgnoredBatch}
          />
        )}

        {tab === 'plugins' && (
          <PluginsView
            openDiscovered={openDiscovered}
            centralPlugins={centralPlugins}
            disabledPlugins={disabledPlugins}
            syncingIds={getSectionSyncingIds(syncingToggleKeys, 'plugin')}
            pluginRepos={pluginRepos}
            discoveredPlugins={discoveredPlugins}
            conflicts={conflicts.filter((c) => c.kind === 'plugin')}
            onOpenConflicts={openConflictsPreview}
            groupsConfig={settings.assetGroups?.plugins ?? EMPTY_SECTION_GROUPS}
            onChangeGroups={(next) => handleSaveSectionGroups('plugins', next)}
            density={viewDensity}
            onDensityChange={handleDensityChange}
            appearanceStyle={appearanceStyle}
            onTogglePluginEnabled={handleTogglePluginEnabled}
            onDeletePlugin={async (pluginId) => {
              await window.api.deletePlugin(pluginId)
              await refresh()
              scheduleAutoSync()
              notify('success', `Removed plugin "${pluginId}"`)
            }}
            onClonePluginRepo={async (url) => {
              try {
                const cloned = await window.api.clonePluginRepo(url)
                await refresh()
                notify(
                  'success',
                  `Cloned ${cloned.slug} (${cloned.plugins.length} plugin${cloned.plugins.length === 1 ? '' : 's'} found)`
                )
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Git clone failed')
              }
            }}
            onCheckPluginRepoUpdates={async (slug) => {
              try {
                const res = await window.api.checkPluginRepoUpdates(slug)
                notify(
                  'success',
                  res.hasUpdates
                    ? `${slug}: Updates available! Click "Download Updates" to pull.`
                    : `${slug}: Already up to date.`
                )
                return res
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Update check failed')
                throw err
              }
            }}
            onPullPluginRepo={async (slug) => {
              try {
                const res = await window.api.pullPluginRepo(slug)
                await refresh()
                if (res.updated) scheduleAutoSync()
                notify('success', `${slug}: ${res.updated ? 'Updated!' : 'Already up to date.'}`)
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Git pull failed')
                throw err
              }
            }}
            onToggleRepoPlugin={async (slug, rel, name, enabled) => {
              try {
                await window.api.setRepoPluginEnabled(slug, rel, name, enabled)
                await refresh()
                scheduleAutoSync()
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Failed to toggle plugin')
              }
            }}
            onRemovePluginRepo={async (slug) => {
              await window.api.removePluginRepo(slug)
              await refresh()
              scheduleAutoSync()
              notify('success', `Removed cloned plugin repo "${slug}"`)
            }}
            onOpenPath={(p) => window.api.openPathInExplorer(p)}
            onSetIgnored={handleSetDiscoveredIgnored}
            onSetIgnoredBatch={handleSetDiscoveredIgnoredBatch}
            onFixPluginConfig={async (pluginId) => {
              try {
                invalidateCachedSyncPlan()
                if (syncPromiseRef.current) await syncPromiseRef.current
                const plan = await window.api.planSync()
                const pluginItems = plan.items.filter(
                  (i) => i.kind === 'plugin' && i.assetId === pluginId
                )
                const hasPluginConflict = pluginItems.some((i) => i.action === 'conflict')
                if (hasPluginConflict) {
                  manualPreviewOpenRef.current = true
                  setSyncPreviewInitialFilter('conflict')
                  setSyncPlan(plan)
                  return
                }
                const skipped = pluginItems.find(i => i.action === 'skip')
                const actionable = plan.summary.toCreate + plan.summary.toUpdate
                if (actionable > 0) {
                  setLiveSyncState('syncing')
                  const res = await window.api.applySync(plan.planId)
                  await refresh()
                  setLiveSyncState(
                    res.conflicts.length > 0 || res.errors.length > 0 ? 'attention' : 'synced'
                  )
                  if (res.errors.length) {
                    notify('error', res.errors[0].message)
                    return
                  }
                  if (!skipped) notify('success', `Configured "${pluginId}" for supported harnesses.`)
                } else {
                  await refresh()
                  if (!skipped) notify('success', `"${pluginId}" is already configured for supported harnesses.`)
                }
                if (skipped) {
                  notify('error', skipped.harnessName + ' \u2014 ' + skipped.reason)
                }
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Failed to configure plugin')
              }
            }}
          />
        )}

        {tab === 'portable' && (
          <PortableConfig
            key={settings.centralRoot}
            standalone
            sync={portable}
            repo={configRepoStatus}
            root={settings.centralRoot}
            enableState={settings.portableEnableState !== false}
            onPickDirectory={handlePickCentralRoot}
            onPreview={handlePreviewSync}
            planning={planningSync || proactivePlanningSync || restoringConfig || liveSyncState === 'syncing'}
          />
        )}

        {tab === 'settings' && (
          <SettingsView
            settings={settings}
            appearanceStyle={appearanceStyle}
            onAppearanceStyleChange={handleAppearanceStyleChange}
            updateState={updateState}
            harnesses={scan.harnesses}
            onCheckUpdates={async () => {
              const next = await window.api.checkForAppUpdates()
              setUpdateState(next)
            }}
            onDownloadUpdate={async () => {
              const next = await window.api.downloadAppUpdate()
              setUpdateState(next)
            }}
            onInstallUpdate={() => window.api.installAppUpdate()}
            onPickCentralRoot={handlePickCentralRoot}
            onResetCentralRoot={handleResetCentralRoot}
            onOpenCentralRoot={() => window.api.openPathInExplorer(settings.centralRoot)}
            portableBusy={!!portable.busy && portable.busy !== 'check'}
            onToggleAutoSync={async (enabled) => {
              await window.api.setAutoSyncOnToggle(enabled)
              await refresh()
            }}
            onOpenOnboarding={() => setForceOnboarding(true)}
            onStartTour={startTour}
          />
        )}
        </FadeSlide>
        </main>
      </div>

      {/* Modals */}
      <OnboardingModal
        open={!settings.onboardingCompleted || forceOnboarding}
        settings={settings}
        configRepoStatus={configRepoStatus}
        harnesses={scan.harnesses}
        discoveredAssets={discoveredAssets}
        onPickCentralRoot={handlePickCentralRoot}
        onResetCentralRoot={handleResetCentralRoot}
        onCloneConfigRepo={handleCloneConfigRepo}
        pendingHarnesses={pendingHarnesses}
        onToggleHarness={handleToggleHarness}
        onImportAsset={handleImportDiscovered}
        onRescan={() => refresh({ refreshVersions: true })}
        onFinish={async () => {
          await window.api.completeOnboarding()
          setForceOnboarding(false)
          await refresh()
        }}
      />

      <SyncPreviewModal
        plan={syncPlan}
        initialFilter={syncPreviewInitialFilter}
        applying={applyingSync}
        onConfirm={handleApplySync}
        onResolveConflict={handleResolveConflict}
        onClose={() => closeSyncPreview()}
        portable={portable}
        configRepoStatus={configRepoStatus}
        centralRoot={settings.centralRoot}
        onPortableAction={handlePortablePreviewAction}
        onOpenPortableConfig={handleOpenPortableFromPreview}
      />

      {tourRun !== null && (
        <Suspense fallback={null}>
          <OnboardingTour
            key={tourRun}
            activeHarnessCount={activeHarnesses.length}
            autoSync={settings.autoSyncOnToggle !== false}
            planningPreview={planningSync}
            preview={syncPlan && {
              changes: syncPlan.summary.toCreate + syncPlan.summary.toUpdate,
              conflicts: syncPlan.summary.conflicts
            }}
            onExit={handleTourExit}
          />
        </Suspense>
      )}

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.text}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className={`fixed bottom-5 right-5 z-[10000] rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md ${
              toast.kind === 'error'
                ? 'border-rose-500/35 bg-rose-950/90 text-rose-200'
                : 'border-emerald-500/35 bg-emerald-950/90 text-emerald-200'
            }`}
          >
            {toast.text}
            {toast.backupPath && (
              <div className="mt-1 max-w-xs font-normal"><LocationLink path={toast.backupPath} /></div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )

  return (
    <DiscoveredDeletion onDeleted={(id, { message, backupPath }) => {
      setScan(previous => previous && {
        ...previous,
        discoveredAssets: previous.discoveredAssets?.filter(asset => asset.id !== id)
      })
      notify('success', message, backupPath)
      void refresh()
    }}>
      <ConfirmDeleteProvider>
        {workspace}
      </ConfirmDeleteProvider>
    </DiscoveredDeletion>
  )
}
