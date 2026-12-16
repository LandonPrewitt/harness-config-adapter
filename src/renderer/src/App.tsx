import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  Bot,
  CheckCircle2,
  Cpu,
  FileText,
  FolderOpen,
  Layers,
  LayoutDashboard,
  Plug,
  Puzzle,
  RefreshCw,
  Settings as SettingsIcon
} from 'lucide-react'
import type {
  AppSettings,
  AppUpdateState,
  AssetGroupSection,
  CanonicalMcpEntry,
  ConflictResolutionAction,
  CustomHarnessDefinition,
  ScanResult,
  SectionGroupsConfig,
  SyncPlanPreview,
  TransferMode
} from '@shared/ipc'
import { EMPTY_SECTION_GROUPS } from './utils/assetGroups'
import { computeSidebarNavCounts, type NavFractionCount } from './utils/navCounts'
import { OnboardingModal } from './components/OnboardingModal'
import { SyncPreviewModal } from './components/SyncPreviewModal'
import { HarnessesView } from './components/HarnessesView'
import { SkillsView } from './components/SkillsView'
import { InstructionsView } from './components/InstructionsView'
import { AgentsView } from './components/AgentsView'
import { McpsView } from './components/McpsView'
import { PluginsView } from './components/PluginsView'
import { ConflictsView } from './components/ConflictsView'
import { SettingsView } from './components/SettingsView'
import type { ViewDensity } from './components/ViewDensityToggle'

type TabKey = 'overview' | 'harnesses' | 'skills' | 'instructions' | 'agents' | 'mcps' | 'plugins' | 'conflicts' | 'settings'
type LiveSyncState = 'idle' | 'syncing' | 'synced' | 'attention' | 'error'

export default function App(): React.JSX.Element {
  const [tab, setTab] = useState<TabKey>('overview')
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [scan, setScan] = useState<ScanResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncPlan, setSyncPlan] = useState<SyncPlanPreview | null>(null)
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
  const [viewDensity, setViewDensity] = useState<ViewDensity>(() => {
    const saved = window.localStorage.getItem('hca:view-density')
    return saved === 'compact' || saved === 'normal' || saved === 'expanded' ? saved : 'normal'
  })
  const handleDensityChange = useCallback((next: ViewDensity) => {
    setViewDensity(next)
    window.localStorage.setItem('hca:view-density', next)
  }, [])
  const [forceOnboarding, setForceOnboarding] = useState(false)
  const [updateState, setUpdateState] = useState<AppUpdateState | null>(null)
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [refreshing, setRefreshing] = useState(false)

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

  const notify = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text })
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev))
    }, 4000)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const [loadedSettings, scanResult] = await Promise.all([
        window.api.getSettings(),
        window.api.scan()
      ])
      setSettings(loadedSettings)
      setScan(scanResult)
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to scan machine')
    } finally {
      setLoading(false)
    }
  }, [notify])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const handleManualRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await refresh()
      notify('success', 'Refreshed configurations from disk')
    } finally {
      setRefreshing(false)
    }
  }, [notify, refresh])

  const drainAutoSync = useCallback(async () => {
    if (syncRunningRef.current || manualPreviewOpenRef.current) return
    syncRunningRef.current = true
    const run = (async () => {
      while (true) {
        if (manualPreviewOpenRef.current) {
          setLiveSyncState('idle')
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

          // If another toggle arrived while syncing, loop again for the latest state!
          if (syncGenRef.current !== targetGen) continue

          setLiveSyncState(hasIssues ? 'attention' : 'synced')
          break
        } catch (err: unknown) {
          if (syncGenRef.current !== targetGen) continue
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
  }, [notify, refresh])

  const scheduleAutoSync = useCallback(() => {
    if (settings?.autoSyncOnToggle === false || manualPreviewOpenRef.current) return
    syncGenRef.current += 1
    setLiveSyncState('syncing')
    if (syncDebounceRef.current !== null) {
      window.clearTimeout(syncDebounceRef.current)
    }
    syncDebounceRef.current = window.setTimeout(() => {
      syncDebounceRef.current = null
      void drainAutoSync()
    }, 250)
  }, [drainAutoSync, settings?.autoSyncOnToggle])

  const handlePreviewSync = async (): Promise<void> => {
    try {
      // Serialize with any pending or in-flight auto-sync so the manual planId stays valid
      if (syncDebounceRef.current !== null) {
        window.clearTimeout(syncDebounceRef.current)
        syncDebounceRef.current = null
      }
      manualPreviewOpenRef.current = true
      if (syncPromiseRef.current) {
        await syncPromiseRef.current
      }
      const plan = await window.api.planSync()
      setSyncPlan(plan)
    } catch (err: unknown) {
      manualPreviewOpenRef.current = false
      notify('error', err instanceof Error ? err.message : 'Failed to build sync plan')
    }
  }

  const handleApplySync = async (): Promise<void> => {
    if (!syncPlan) return
    setApplyingSync(true)
    try {
      const result = await window.api.applySync(syncPlan.planId)
      setSyncPlan(null)
      manualPreviewOpenRef.current = false
      setSyncWarnings(Array.from(new Set(result.warnings ?? [])))
      await refresh()
      const hasIssues =
        result.conflicts.length > 0 || result.errors.length > 0 || result.warnings.length > 0
      setLiveSyncState(hasIssues ? 'attention' : 'synced')
      if (result.errors.length > 0) {
        notify('error', `Applied ${result.applied}, ${result.errors.length} error(s).`)
      } else {
        const warnSuffix =
          result.warnings.length > 0 ? ` (${result.warnings.length} warning(s))` : ''
        notify(
          'success',
          `Synced! ${result.applied} applied, ${result.unchanged} already up to date${
            result.conflicts.length > 0 ? `, ${result.conflicts.length} conflict(s) skipped` : ''
          }${warnSuffix}.`
        )
      }
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Sync failed')
    } finally {
      setApplyingSync(false)
    }
  }

  const handlePickCentralRoot = async (): Promise<void> => {
    const picked = await window.api.pickDirectory()
    if (!picked) return
    await window.api.updateCentralRoot(picked)
    await refresh()
    notify('success', `Central directory updated to ${picked}`)
  }

  const handleResetCentralRoot = async (): Promise<void> => {
    await window.api.updateCentralRoot(null)
    await refresh()
    notify('success', 'Central directory reset to default ~/.agents')
  }

  const handleToggleHarness = async (harnessId: string, enabled: boolean): Promise<void> => {
    await window.api.setHarnessEnabled(harnessId, enabled)
    await refresh()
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

  const handleToggleSkillEnabled = async (skillId: string, enabled: boolean): Promise<void> => {
    try {
      await window.api.setSkillEnabled(skillId, enabled)
      await refresh()
      scheduleAutoSync()
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to toggle skill')
    }
  }

  const handleToggleInstructionEnabled = async (
    instructionId: string,
    enabled: boolean
  ): Promise<void> => {
    try {
      await window.api.setInstructionEnabled(instructionId, enabled)
      await refresh()
      scheduleAutoSync()
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Failed to toggle instruction')
    }
  }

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

  const handleSaveSectionGroups = async (
    section: AssetGroupSection,
    nextConfig: SectionGroupsConfig
  ): Promise<void> => {
    try {
      const updated = await window.api.saveSectionGroups(section, nextConfig)
      setSettings(updated)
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
  const importableDiscoveredCount = discoveredAssets.filter(
    (a) => a.canImport && !a.ignored && !a.isBuiltIn
  ).length

  if (loading || !settings || !scan) {
    return (
      <div className="h-screen w-screen bg-[#0b0e14] flex items-center justify-center text-slate-400 gap-2.5 text-sm">
        <RefreshCw className="w-4 h-4 animate-spin text-indigo-400" />
        Scanning harnesses & central configuration...
      </div>
    )
  }

  const navCounts = computeSidebarNavCounts(scan)

  const navItems: Array<{
    key: TabKey
    label: string
    icon: React.ReactNode
    badge?: number | NavFractionCount
    badgeTone?: 'amber' | 'indigo'
  }> = [
    { key: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    {
      key: 'harnesses',
      label: 'Harnesses',
      icon: <Cpu className="w-4 h-4" />,
      badge: navCounts.harnesses,
      badgeTone: 'indigo'
    },
    {
      key: 'skills',
      label: 'Skills',
      icon: <BookOpen className="w-4 h-4" />,
      badge: navCounts.skills
    },
    {
      key: 'instructions',
      label: 'Instructions',
      icon: <FileText className="w-4 h-4" />,
      badge: navCounts.instructions
    },
    {
      key: 'agents',
      label: 'Agents',
      icon: <Bot className="w-4 h-4" />,
      badge: navCounts.agents
    },
    {
      key: 'mcps',
      label: 'MCP Servers',
      icon: <Plug className="w-4 h-4" />,
      badge: navCounts.mcps
    },
    {
      key: 'plugins',
      label: 'Plugins',
      icon: <Puzzle className="w-4 h-4" />,
      badge: navCounts.plugins
    },
    {
      key: 'conflicts',
      label: 'Conflicts',
      icon: <AlertTriangle className="w-4 h-4" />,
      badge: conflicts.length > 0 ? conflicts.length : undefined,
      badgeTone: 'amber'
    },
    { key: 'settings', label: 'Settings', icon: <SettingsIcon className="w-4 h-4" /> }
  ]

  return (
    <div className="h-screen w-screen flex bg-[#0b0e14] text-slate-100 overflow-hidden">
      {/* Sidebar */}
      <aside className="w-60 shrink-0 border-r border-slate-800/80 bg-[#0d111a] flex flex-col justify-between p-4">
        <div className="space-y-6">
          {/* Brand */}
          <div className="flex items-center justify-between gap-2 px-2 pt-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20 shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white leading-tight truncate">
                  Harness Adapter
                </div>
                <div className="text-[11px] text-slate-500">Global Config Hub</div>
              </div>
            </div>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleManualRefresh()}
              title="Refresh configurations from disk"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 border border-transparent hover:border-slate-700/80 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-indigo-300' : ''}`}
              />
            </button>
          </div>

          {/* Nav */}
          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  tab === item.key
                    ? 'bg-indigo-500/15 text-indigo-200 border border-indigo-500/25'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    title={
                      typeof item.badge === 'number'
                        ? undefined
                        : `${item.badge.enabled} enabled of ${item.badge.total} total`
                    }
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full tabular-nums whitespace-nowrap shrink-0 ${
                      item.badgeTone === 'amber'
                        ? 'bg-amber-500/20 text-amber-300'
                        : item.badgeTone === 'indigo'
                          ? 'bg-indigo-500/20 text-indigo-300'
                          : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {typeof item.badge === 'number' ? (
                      item.badge
                    ) : (
                      <>
                        <span>{item.badge.enabled}</span>
                        <span className="opacity-60">/{item.badge.total}</span>
                      </>
                    )}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        {/* Bottom Sync CTA Card */}
        <div className="rounded-xl border border-slate-800 bg-[#111622] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Active Harnesses</span>
            <span className="font-semibold text-emerald-300">{activeHarnesses.length}</span>
          </div>
          {liveSyncState !== 'idle' && (
            <div className="flex items-center justify-between text-[11px] pt-0.5">
              <span className="text-slate-500">Sync Status</span>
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
                {liveSyncState === 'syncing' && <RefreshCw className="w-3 h-3 animate-spin" />}
                {liveSyncState === 'synced' && <CheckCircle2 className="w-3 h-3" />}
                {liveSyncState === 'attention' && <AlertTriangle className="w-3 h-3" />}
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
            </div>
          )}
          <button
            onClick={() => void handlePreviewSync()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors shadow-md shadow-indigo-500/20 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Preview & Sync
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-7">
        {syncWarnings.length > 0 && (
          <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                Sync Warnings ({syncWarnings.length})
              </div>
              <ul className="text-xs text-amber-100/85 list-disc list-inside space-y-0.5">
                {syncWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
            <button
              onClick={() => setSyncWarnings([])}
              className="text-xs text-amber-200/80 hover:text-amber-100 px-2 py-1 rounded hover:bg-amber-500/15 shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        {tab === 'overview' && (
          <div className="space-y-6 max-w-5xl">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold text-white">Overview</h1>
                <p className="text-xs text-slate-400 mt-1">
                  Centralized global skills and MCP configurations synced across your AI coding
                  harnesses.
                </p>
              </div>
              <button
                onClick={() => void handlePreviewSync()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors shadow-lg shadow-indigo-500/20 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Preview & Sync All
              </button>
            </div>

            {/* Stats Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-4">
                <div className="text-xs text-slate-400">Active Harnesses</div>
                <div className="text-2xl font-semibold text-white mt-1">
                  {activeHarnesses.length}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {detectedHarnesses.length} detected on machine
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-4">
                <div className="text-xs text-slate-400">Central Skills</div>
                <div className="text-2xl font-semibold text-white mt-1">{scan.skills.length}</div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {scan.repos.length} cloned git repo{scan.repos.length === 1 ? '' : 's'}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-4">
                <div className="text-xs text-slate-400">MCP Servers</div>
                <div className="text-2xl font-semibold text-white mt-1">{scan.mcps.length}</div>
                <div className="text-[11px] text-slate-500 mt-1">Canonical mcps.json</div>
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
                  {conflicts.length > 0 ? 'Needs your review' : 'All targets clean'}
                </div>
              </div>
            </div>

            {/* Central Directory Banner */}
            <div className="rounded-xl border border-slate-800 bg-[#0e121c] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <FolderOpen className="w-4 h-4 text-indigo-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-300">Central Source Directory</div>
                  <div className="text-xs font-mono text-slate-400 truncate">
                    {settings.centralRoot}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => void window.api.openPathInExplorer(settings.centralRoot)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  Open Folder
                </button>
                <button
                  onClick={() => setTab('settings')}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  Change
                </button>
              </div>
            </div>

            {/* Discovered Pre-Existing Assets Banner */}
            {importableDiscoveredCount > 0 && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3.5 flex flex-wrap items-center justify-between gap-4">
                <div className="text-xs text-indigo-100">
                  Found{' '}
                  <span className="font-semibold">
                    {importableDiscoveredCount} pre-existing item
                    {importableDiscoveredCount === 1 ? '' : 's'}
                  </span>{' '}
                  in your detected harnesses outside <span className="font-mono">{settings.centralRoot}</span>.
                  Transfer them into your central store to sync everywhere.
                </div>
                <button
                  onClick={() => setTab(discoveredMcps.length > 0 && discoveredAssets.every((a) => a.kind === 'mcp') ? 'mcps' : 'skills')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 text-white hover:bg-indigo-400 shrink-0 cursor-pointer"
                >
                  View & Transfer
                </button>
              </div>
            )}

            {/* Conflict Alert */}
            {conflicts.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <div className="text-xs text-amber-100">
                    <span className="font-semibold">{conflicts.length} conflict(s)</span> were
                    safely skipped to protect pre-existing local configs.
                  </div>
                </div>
                <button
                  onClick={() => setTab('conflicts')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 shrink-0 cursor-pointer"
                >
                  Review Conflicts
                </button>
              </div>
            )}

            {/* Active Harnesses Preview */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Actively Syncing Harnesses</h2>
                <button
                  onClick={() => setTab('harnesses')}
                  className="text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer"
                >
                  Manage all ({scan.harnesses.length}) →
                </button>
              </div>
              {activeHarnesses.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-6 text-center text-xs text-slate-400">
                  No harnesses are enabled yet. Head to{' '}
                  <button
                    onClick={() => setTab('harnesses')}
                    className="text-indigo-400 hover:underline cursor-pointer"
                  >
                    Harnesses
                  </button>{' '}
                  to toggle on the tools you use.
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
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="text-xs font-semibold text-white truncate">{h.name}</span>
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
            onToggle={handleToggleHarness}
            onRescan={refresh}
            onAddCustom={handleAddCustomHarness}
            onRemoveCustom={handleRemoveCustomHarness}
            onOpenPath={(p) => window.api.openPathInExplorer(p)}
            onPickDirectory={() => window.api.pickDirectory()}
          />
        )}

        {tab === 'skills' && (
          <SkillsView
            skills={scan.skills}
            disabledSkills={disabledSkills}
            skillsDirPath={`${settings.centralRoot.replace(/[\\/]+$/, '')}${settings.centralRoot.includes('\\') ? '\\' : '/'}skills`}
            repos={scan.repos}
            discoveredAssets={discoveredAssets}
            conflicts={conflicts.filter((c) => c.kind === 'skill')}
            onOpenConflicts={() => setTab('conflicts')}
            groupsConfig={settings.assetGroups?.skills ?? EMPTY_SECTION_GROUPS}
            onChangeGroups={(next) => handleSaveSectionGroups('skills', next)}
            density={viewDensity}
            onDensityChange={handleDensityChange}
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
            discoveredInstructions={discoveredInstructions}
            groupsConfig={settings.assetGroups?.instructions ?? EMPTY_SECTION_GROUPS}
            onChangeGroups={(next) => handleSaveSectionGroups('instructions', next)}
            density={viewDensity}
            onDensityChange={handleDensityChange}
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
            onOpenPath={(p) => window.api.openPathInExplorer(p)}
          />
        )}

        {tab === 'agents' && (
          <AgentsView
            agents={agents}
            discoveredAgents={discoveredAgents}
            groupsConfig={settings.assetGroups?.agents ?? EMPTY_SECTION_GROUPS}
            onChangeGroups={(next) => handleSaveSectionGroups('agents', next)}
            density={viewDensity}
            onDensityChange={handleDensityChange}
            onCreate={async (input) => {
              await window.api.createAgent(input)
              await refresh()
              scheduleAutoSync()
              notify('success', `Created agent "${input.name}"`)
            }}
            onRead={(id) => window.api.readAgent(id)}
            onSave={async (id, content) => {
              await window.api.saveAgent(id, content)
              await refresh()
              scheduleAutoSync()
              notify('success', `Saved ${id}`)
            }}
            onToggle={async (id, enabled) => {
              await window.api.setAgentEnabled(id, enabled)
              await refresh()
              scheduleAutoSync()
            }}
            onDelete={async (id) => {
              await window.api.deleteAgent(id)
              await refresh()
              scheduleAutoSync()
              notify('success', `Deleted ${id}`)
            }}
            onImportDiscovered={handleImportDiscovered}
            onReplaceDuplicate={handleReplaceDuplicate}
            onSetDiscoveredIgnored={handleSetDiscoveredIgnored}
            onOpenPath={(p) => window.api.openPathInExplorer(p)}
          />
        )}

        {tab === 'mcps' && (
          <McpsView
            mcps={scan.mcps}
            discoveredMcps={discoveredMcps}
            groupsConfig={settings.assetGroups?.mcps ?? EMPTY_SECTION_GROUPS}
            onChangeGroups={(next) => handleSaveSectionGroups('mcps', next)}
            density={viewDensity}
            onDensityChange={handleDensityChange}
            onSaveMcp={handleSaveMcp}
            onDeleteMcp={handleDeleteMcp}
            onImportDiscovered={handleImportDiscovered}
            onReplaceDuplicate={handleReplaceDuplicate}
            onSetDiscoveredIgnored={handleSetDiscoveredIgnored}
          />
        )}

        {tab === 'plugins' && (
          <PluginsView
            centralPlugins={centralPlugins}
            disabledPlugins={disabledPlugins}
            pluginRepos={pluginRepos}
            discoveredPlugins={discoveredPlugins}
            conflicts={conflicts.filter((c) => c.kind === 'plugin')}
            onOpenConflicts={() => setTab('conflicts')}
            groupsConfig={settings.assetGroups?.plugins ?? EMPTY_SECTION_GROUPS}
            onChangeGroups={(next) => handleSaveSectionGroups('plugins', next)}
            density={viewDensity}
            onDensityChange={handleDensityChange}
            onTogglePluginEnabled={async (pluginId, enabled) => {
              try {
                await window.api.setPluginEnabled(pluginId, enabled)
                await refresh()
                scheduleAutoSync()
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Failed to toggle plugin')
              }
            }}
            onDeletePlugin={async (pluginId) => {
              try {
                await window.api.deletePlugin(pluginId)
                await refresh()
                scheduleAutoSync()
                notify('success', `Removed plugin "${pluginId}"`)
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Failed to remove plugin')
              }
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
              try {
                await window.api.removePluginRepo(slug)
                await refresh()
                scheduleAutoSync()
                notify('success', `Removed cloned plugin repo "${slug}"`)
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Failed to remove plugin repo')
              }
            }}
            onOpenPath={(p) => window.api.openPathInExplorer(p)}
            onSetIgnored={handleSetDiscoveredIgnored}
            onFixPluginConfig={async (pluginId) => {
              try {
                if (syncPromiseRef.current) await syncPromiseRef.current
                const plan = await window.api.planSync()
                const pluginItems = plan.items.filter(
                  (i) => i.kind === 'plugin' && i.assetId === pluginId
                )
                const hasPluginConflict = pluginItems.some((i) => i.action === 'conflict')
                if (hasPluginConflict) {
                  manualPreviewOpenRef.current = true
                  setSyncPlan(plan)
                  return
                }
                const actionable = plan.summary.toCreate + plan.summary.toUpdate
                if (actionable > 0) {
                  setLiveSyncState('syncing')
                  const res = await window.api.applySync(plan.planId)
                  await refresh()
                  setLiveSyncState(
                    res.conflicts.length > 0 || res.errors.length > 0 ? 'attention' : 'synced'
                  )
                  notify('success', `Configured "${pluginId}" across your active harnesses.`)
                } else {
                  await refresh()
                  notify('success', `"${pluginId}" is already configured across active harnesses.`)
                }
              } catch (err: unknown) {
                notify('error', err instanceof Error ? err.message : 'Failed to configure plugin')
              }
            }}
          />
        )}

        {tab === 'conflicts' && (
          <ConflictsView conflicts={conflicts} onResolve={handleResolveConflict} />
        )}

        {tab === 'settings' && (
          <SettingsView
            settings={settings}
            updateState={updateState}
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
            onToggleAutoSync={async (enabled) => {
              await window.api.setAutoSyncOnToggle(enabled)
              await refresh()
            }}
            onOpenOnboarding={() => setForceOnboarding(true)}
          />
        )}
      </main>

      {/* Modals */}
      {(!settings.onboardingCompleted || forceOnboarding) && (
        <OnboardingModal
          settings={settings}
          harnesses={scan.harnesses}
          discoveredAssets={discoveredAssets}
          onPickCentralRoot={handlePickCentralRoot}
          onResetCentralRoot={handleResetCentralRoot}
          onToggleHarness={handleToggleHarness}
          onImportAsset={handleImportDiscovered}
          onRescan={refresh}
          onFinish={async () => {
            await window.api.completeOnboarding()
            setForceOnboarding(false)
            await refresh()
          }}
        />
      )}

      {syncPlan && (
        <SyncPreviewModal
          plan={syncPlan}
          applying={applyingSync}
          onConfirm={handleApplySync}
          onResolveConflict={handleResolveConflict}
          onClose={() => {
            setSyncPlan(null)
            manualPreviewOpenRef.current = false
          }}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md ${
            toast.kind === 'error'
              ? 'border-rose-500/35 bg-rose-950/90 text-rose-200'
              : 'border-emerald-500/35 bg-emerald-950/90 text-emerald-200'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  )
}
