import { LocationLink } from './ui/LocationLink'
import React, { useId, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { PortableConfig } from './PortableConfig'
import type { PortableSync } from '../usePortableSync'
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  CompassIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderOpenIcon,
  IconHoverContext,
  LayoutGridIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SparklesIcon,
  TableIcon
} from './icons/AnimatedIcons'
import { Collapsible, FadeSlide, IconButton, Tooltip } from './ui'
import type {
  AppearanceStyle,
  AppSettings,
  AppUpdateState,
  ConfigRepoStatus,
  HarnessStatus
} from '@shared/ipc'
import { HarnessVersionBadge } from './HarnessVersionBadge'
import { HarnessLogo } from './HarnessLogo'

export function countMissingConfigSources(status: ConfigRepoStatus | null): number {
  if (!status) return 0
  return (
    status.missingSkillRepos.length +
    status.missingPluginRepos.length +
    status.missingSkillLinks.length +
    status.missingPluginLinks.length
  )
}

const COMPATIBILITY_LEDGER: Array<{
  harnessIds: string[]
  harness: string
  supported: string
  mcpFormat: string
}> = [
  { harnessIds: ['claude-code'], harness: 'Claude Code', supported: 'Skills, Instructions, Agents, MCPs, Plugins', mcpFormat: 'JSON (mcpServers)' },
  { harnessIds: ['codex-cli'], harness: 'OpenAI Codex CLI', supported: 'Skills, Instructions, Agents, MCPs, Plugins', mcpFormat: 'TOML (mcp_servers)' },
  { harnessIds: ['opencode'], harness: 'OpenCode', supported: 'Skills, Instructions, Agents, MCPs (jsonc/json), Plugins', mcpFormat: 'JSONC / JSON (mcp)' },
  { harnessIds: ['gemini-cli'], harness: 'Gemini CLI', supported: 'Skills, Instructions, Agents, MCPs, Plugins', mcpFormat: 'JSON (mcpServers)' },
  { harnessIds: ['antigravity'], harness: 'Google Antigravity', supported: 'Skills, Agents, MCPs, Plugins', mcpFormat: 'JSON (mcpServers)' },
  { harnessIds: ['cursor'], harness: 'Cursor', supported: 'Skills, Agents, MCPs, Plugins', mcpFormat: 'JSON (mcpServers)' },
  { harnessIds: ['vscode-copilot'], harness: 'VS Code / GitHub Copilot', supported: 'Skills, Instructions, Agents, MCPs', mcpFormat: 'JSON (servers)' },
  { harnessIds: ['windsurf'], harness: 'Windsurf', supported: 'Skills, MCPs', mcpFormat: 'JSON (mcpServers)' },
  { harnessIds: ['zed'], harness: 'Zed', supported: 'Skills, MCPs', mcpFormat: 'JSON (context_servers)' },
  { harnessIds: ['goose'], harness: 'Goose (Block)', supported: 'Skills, MCPs', mcpFormat: 'YAML (extensions)' },
  { harnessIds: ['cline', 'roo-code'], harness: 'Cline / Roo Code', supported: 'Skills, MCPs', mcpFormat: 'JSON (mcpServers)' },
  { harnessIds: ['kilo-code'], harness: 'Kilo Code / CLI', supported: 'Skills, MCPs', mcpFormat: 'JSONC (mcp)' },
  { harnessIds: ['claude-desktop', 'continue', 'kiro', 'trae', 'amp', 'augment', 'amazon-q', 'factory-droid', 'pi'], harness: 'Claude Desktop / Continue / Kiro / Trae / Amp / Augment / Amazon Q / Factory Droid / Pi', supported: 'Skills & MCPs (per harness)', mcpFormat: 'JSON / Custom' }
]

interface SettingsViewProps {
  settings: AppSettings
  appearanceStyle: AppearanceStyle
  onAppearanceStyleChange: (next: AppearanceStyle) => void
  updateState: AppUpdateState | null
  configRepoStatus: ConfigRepoStatus | null
  harnesses?: HarnessStatus[]
  onCheckUpdates: () => Promise<void>
  onDownloadUpdate: () => Promise<void>
  onInstallUpdate: () => Promise<void>
  onPickCentralRoot: () => Promise<void>
  onResetCentralRoot: () => Promise<void>
  onOpenCentralRoot: () => Promise<void>
  portable: PortableSync
  onPreview: () => Promise<void>
  planning: boolean
  onToggleAutoSync: (enabled: boolean) => Promise<void>
  onOpenOnboarding: () => void
  onStartTour: () => void
}

const APPEARANCE_OPTIONS: Array<{
  key: AppearanceStyle
  label: string
  tooltip: string
  renderIcon: () => React.ReactNode
}> = [
  {
    key: 'classic',
    label: 'Classic',
    tooltip: 'Classic cards and stacked layout',
    renderIcon: () => <LayoutGridIcon size={14} />
  },
  {
    key: 'tabular',
    label: 'Tabular Grid',
    tooltip: 'Aligned tabular grid with slim sidebar and single-row header',
    renderIcon: () => <TableIcon size={14} />
  }
]

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  appearanceStyle,
  onAppearanceStyleChange,
  updateState,
  configRepoStatus,
  harnesses = [],
  onCheckUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onPickCentralRoot,
  onResetCentralRoot,
  onOpenCentralRoot,
  portable,
  onPreview,
  planning,
  onToggleAutoSync,
  onOpenOnboarding,
  onStartTour
}) => {
  const [ledgerOpen, setLedgerOpen] = useState(false)
  const [hoveredAppearance, setHoveredAppearance] = useState<AppearanceStyle | null>(null)
  const appearancePillId = useId()
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold text-white">Settings</h1>

      {/* App Updates */}
      {updateState && (
        <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <h2 className="text-sm font-semibold text-white">App Updates</h2>
              <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                v{updateState.currentVersion}
                {updateState.isPackaged ? '' : ' · dev'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {updateState.status === 'available' ? (
                <IconButton
                  variant="primary"
                  size="md"
                  tooltip={`Download v${updateState.availableVersion}`}
                  onClick={() => void onDownloadUpdate()}
                >
                  <DownloadIcon size={15} />
                </IconButton>
              ) : updateState.status === 'downloaded' ? (
                <IconButton
                  variant="success"
                  size="md"
                  tooltip={`Restart & install v${updateState.availableVersion}`}
                  className="border-emerald-500/35 bg-emerald-500/20"
                  onClick={() => void onInstallUpdate()}
                >
                  <RefreshCwIcon size={15} />
                </IconButton>
              ) : (
                <IconButton
                  variant="subtle"
                  size="md"
                  disabled={
                    !updateState.isPackaged ||
                    updateState.status === 'checking' ||
                    updateState.status === 'downloading'
                  }
                  tooltip={
                    updateState.status === 'checking'
                      ? 'Checking…'
                      : updateState.status === 'downloading'
                        ? `Downloading (${updateState.downloadPercent ?? 0}%)…`
                        : !updateState.isPackaged
                          ? 'Available in packaged builds'
                          : 'Check for updates'
                  }
                  onClick={() => void onCheckUpdates()}
                >
                  <RefreshCwIcon
                    size={15}
                    animate={
                      updateState.status === 'checking' || updateState.status === 'downloading'
                    }
                  />
                </IconButton>
              )}
            </div>
          </div>

          <AnimatePresence>
            {updateState.message && (
              <FadeSlide key={updateState.message} duration={0.18}>
                <div
                  className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 ${
                    updateState.status === 'error'
                      ? 'border-rose-500/30 bg-rose-950/20 text-rose-200'
                      : updateState.status === 'available' || updateState.status === 'downloaded'
                        ? 'border-indigo-500/30 bg-indigo-950/25 text-indigo-200'
                        : updateState.status === 'not-available'
                          ? 'border-emerald-500/25 bg-emerald-950/20 text-emerald-200'
                          : 'border-slate-800 bg-[#0b0e14] text-slate-300'
                  }`}
                >
                  {updateState.status === 'not-available' && (
                    <CheckCircleIcon size={14} className="text-emerald-400 shrink-0" />
                  )}
                  {updateState.status === 'error' && (
                    <AlertTriangleIcon size={14} className="text-rose-400 shrink-0" />
                  )}
                  <span>{updateState.message}</span>
                </div>
              </FadeSlide>
            )}
          </AnimatePresence>

          <Collapsible open={updateState.status === 'downloading'}>
            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-indigo-500 transition-all duration-200"
                style={{ width: `${updateState.downloadPercent ?? 0}%` }}
              />
            </div>
          </Collapsible>
        </div>
      )}

      {/* Central Directory */}
      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-white">Central Directory</h2>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 shrink-0">
              {settings.isCustomCentralRoot ? 'Custom' : 'Default'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <IconButton
              variant="primary"
              size="md"
              tooltip="Change directory"
              disabled={!!portable.busy && portable.busy !== 'check'}
              onClick={() => void onPickCentralRoot()}
            >
              <FolderOpenIcon size={15} />
            </IconButton>
            <IconButton
              variant="subtle"
              size="md"
              tooltip="Open folder"
              onClick={() => void onOpenCentralRoot()}
            >
              <ExternalLinkIcon size={15} />
            </IconButton>
            {settings.isCustomCentralRoot && (
              <IconButton
                size="md"
                tooltip="Reset to default folder"
                disabled={!!portable.busy && portable.busy !== 'check'}
                onClick={() => void onResetCentralRoot()}
              >
                <RotateCcwIcon size={15} />
              </IconButton>
            )}
          </div>
        </div>

        <div className="font-mono text-xs text-slate-200 bg-[#0b0e14] border border-slate-800 rounded-lg px-3.5 py-2.5 break-all">
          <LocationLink path={settings.centralRoot} wrap />
        </div>
      </div>

      <PortableConfig
        key={settings.centralRoot}
        sync={portable}
        repo={configRepoStatus}
        root={settings.centralRoot}
        enableState={settings.portableEnableState !== false}
        onPickDirectory={onPickCentralRoot}
        onPreview={onPreview}
        planning={planning}
      />

      {/* Appearance */}
      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-sm font-semibold text-white">Appearance</h2>
        <div
          role="group"
          aria-label="Appearance style"
          className="inline-flex items-center gap-0.5 rounded-lg border border-slate-800 bg-[#0b0e14] p-0.5 shrink-0"
        >
          {APPEARANCE_OPTIONS.map((opt) => {
            const isActive = appearanceStyle === opt.key
            return (
              <Tooltip key={opt.key} content={opt.tooltip}>
                <IconHoverContext.Provider value={hoveredAppearance === opt.key}>
                  <motion.button
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onAppearanceStyleChange(opt.key)}
                    onMouseEnter={() => setHoveredAppearance(opt.key)}
                    onMouseLeave={() =>
                      setHoveredAppearance((prev) => (prev === opt.key ? null : prev))
                    }
                    whileTap={{ scale: 0.95 }}
                    className={`relative inline-flex items-center gap-1.5 px-2.5 py-[5px] rounded-md text-xs leading-4 font-medium transition-colors cursor-pointer ${
                      isActive ? 'text-indigo-200' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId={`appearance-pill-${appearancePillId}`}
                        transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                        className="absolute inset-0 rounded-md bg-indigo-500/20 border border-indigo-500/35"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      {opt.renderIcon()}
                      <span>{opt.label}</span>
                    </span>
                  </motion.button>
                </IconHoverContext.Provider>
              </Tooltip>
            )
          })}
        </div>
      </div>

      {/* Auto-Sync Behavior */}
      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 flex items-center justify-between gap-4">
        <h2 className="text-sm font-semibold text-white">Auto-Sync on Toggle</h2>
        <Tooltip
          content={
            settings.autoSyncOnToggle !== false ? 'Disable auto-sync' : 'Enable auto-sync'
          }
        >
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoSyncOnToggle !== false}
            aria-label="Auto-Sync on Toggle"
            onClick={() => void onToggleAutoSync(settings.autoSyncOnToggle === false)}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              settings.autoSyncOnToggle !== false ? 'bg-indigo-500' : 'bg-slate-700'
            }`}
          >
            <motion.span
              layout
              transition={{ type: 'spring', stiffness: 500, damping: 32 }}
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white ${
                settings.autoSyncOnToggle !== false ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </button>
        </Tooltip>
      </div>

      {/* Harness Compatibility Ledger */}
      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 space-y-3.5">
        <button
          type="button"
          onClick={() => setLedgerOpen((prev) => !prev)}
          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer group"
        >
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-white">Compatibility Ledger</h2>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
              2026-12
            </span>
          </div>
          <motion.span
            animate={{ rotate: ledgerOpen ? 90 : 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="text-slate-400 group-hover:text-slate-200 shrink-0 inline-flex"
          >
            <ChevronRightIcon size={16} />
          </motion.span>
        </button>

        <Collapsible open={ledgerOpen}>
          <div className="space-y-3 pt-1">
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 flex items-center gap-2 text-xs text-amber-100/90">
              <AlertTriangleIcon size={14} className="text-amber-400 shrink-0" />
              <span>Override changed harness paths via Harnesses → Custom.</span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0b0e14] text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="px-3 py-2 font-medium">Harness</th>
                    <th className="px-3 py-2 font-medium">Supported versions</th>
                    <th className="px-3 py-2 font-medium">Assets</th>
                    <th className="px-3 py-2 font-medium">MCP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {COMPATIBILITY_LEDGER.map((row) => {
                    const matches = row.harnessIds.map((id) => harnesses.find((h) => h.id === id))
                    const ranges = new Set(matches.map((h) => h?.versionInfo?.supportedRange))
                    const matchedWithVersion = matches
                      .filter((h): h is HarnessStatus => Boolean(h?.versionInfo?.installedVersion))
                    const isCombinedRow = row.harnessIds.length > 1

                    return (
                      <tr key={row.harness} className="hover:bg-slate-900/40 transition-colors">
                        <td className="px-3 py-2 font-medium text-slate-100">
                          {row.harnessIds.length <= 2 ? (
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center gap-1 shrink-0">
                                {row.harnessIds.map((id) => (
                                  <HarnessLogo key={id} harnessId={id} size={15} />
                                ))}
                              </span>
                              <span>{row.harness}</span>
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {row.harnessIds.map((id) => (
                                  <HarnessLogo key={id} harnessId={id} size={14} />
                                ))}
                              </div>
                              <div>{row.harness}</div>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-400">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{ranges.size > 1 ? 'Varies by harness' : matches[0]?.versionInfo?.supportedRange ?? 'Unverified on this platform'}</span>
                            {matchedWithVersion.map((h) => (
                              <HarnessVersionBadge
                                key={h.id}
                                versionInfo={h.versionInfo}
                                prefix={isCombinedRow ? h.name : undefined}
                                compact
                              />
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-slate-300">{row.supported}</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-400">{row.mcpFormat}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </Collapsible>
      </div>

      {/* Onboarding */}
      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 flex items-center justify-between gap-4">
        <h2 className="text-sm font-semibold text-white">Guided Setup</h2>
        <IconButton
          variant="subtle"
          size="md"
          tooltip="Run setup wizard"
          disabled={!!portable.busy && portable.busy !== 'check'}
          onClick={onOpenOnboarding}
        >
          <SparklesIcon size={15} className="text-indigo-400" />
        </IconButton>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 flex items-center justify-between gap-4">
        <h2 className="text-sm font-semibold text-white">Guided Tour</h2>
        <IconButton variant="subtle" size="md" tooltip="Take the tour" onClick={onStartTour}>
          <CompassIcon size={15} className="text-cyan-300" />
        </IconButton>
      </div>
    </div>
  )
}
