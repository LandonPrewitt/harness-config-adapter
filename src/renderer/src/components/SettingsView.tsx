import { LocationLink } from './ui/LocationLink'
import React, { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, CheckCircle2, FileJson, GitBranch } from 'lucide-react'
import {
  AlertTriangleIcon,
  ArchiveRestoreIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderOpenIcon,
  GitBranchIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  UploadIcon,
  SparklesIcon,
  XIcon
} from './icons/AnimatedIcons'
import {
  Collapsible,
  CopyUrlButton,
  FadeSlide,
  IconButton,
  PasteUrlButton,
  RepoUrlLink,
  Tooltip
} from './ui'
import type {
  AppSettings,
  AppUpdateState,
  ConfigRepoStatus,
  ConfigRepoSyncResult,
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

type ConfigAction = 'restore' | 'pull' | 'clone' | 'manifest' | 'publish'

interface SettingsViewProps {
  settings: AppSettings
  updateState: AppUpdateState | null
  configRepoStatus: ConfigRepoStatus | null
  harnesses?: HarnessStatus[]
  onCheckUpdates: () => Promise<void>
  onDownloadUpdate: () => Promise<void>
  onInstallUpdate: () => Promise<void>
  onPickCentralRoot: () => Promise<void>
  onResetCentralRoot: () => Promise<void>
  onOpenCentralRoot: () => Promise<void>
  onPublishConfig: () => Promise<{ ok: boolean; message: string }>
  onSyncConfigManifest: () => Promise<{ ok: boolean; message: string }>
  onRestoreConfigSources: () => Promise<ConfigRepoSyncResult>
  onCloneConfigRepo: (repoUrl: string) => Promise<ConfigRepoSyncResult>
  onPullConfigRepo: () => Promise<ConfigRepoSyncResult>
  onToggleAutoSync: (enabled: boolean) => Promise<void>
  onOpenOnboarding: () => void
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  updateState,
  configRepoStatus,
  harnesses = [],
  onCheckUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onPickCentralRoot,
  onResetCentralRoot,
  onOpenCentralRoot,
  onSyncConfigManifest,
  onPublishConfig,
  onRestoreConfigSources,
  onCloneConfigRepo,
  onPullConfigRepo,
  onToggleAutoSync,
  onOpenOnboarding
}) => {
  const [ledgerOpen, setLedgerOpen] = useState(false)
  const [cloneOpen, setCloneOpen] = useState(false)
  const [cloneUrl, setCloneUrl] = useState('')
  const [configBusy, setConfigBusy] = useState<ConfigAction | null>(null)
  const [configFeedback, setConfigFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  )

  const missingCount = countMissingConfigSources(configRepoStatus)

  const runConfigAction = async (
    action: ConfigAction,
    fn: () => Promise<{ ok: boolean; message: string }>
  ): Promise<void> => {
    setConfigFeedback(null)
    setConfigBusy(action)
    try {
      const res = await fn()
      setConfigFeedback({ ok: res.ok, message: res.message })
      if (action === 'clone' && res.ok) {
        setCloneUrl('')
        setCloneOpen(false)
      }
    } catch (err: unknown) {
      setConfigFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Operation failed'
      })
    } finally {
      setConfigBusy(null)
    }
  }

  return (
    <div className="space-y-5 max-w-2xl">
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

      {/* Portable Config */}
      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-white">Portable Config</h2>
            {configRepoStatus?.isGitRepo && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 shrink-0">
                <GitBranch className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>
                  Git{configRepoStatus.branch ? ` · ${configRepoStatus.branch}` : ''}
                </span>
              </span>
            )}
            {configRepoStatus?.hasManifest && (
              <span className="inline-flex items-center gap-1 text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                <FileJson className="w-3 h-3 text-indigo-300 shrink-0" aria-hidden="true" />
                <LocationLink path="sources.json" basePath={settings.centralRoot} />
              </span>
            )}
            {configRepoStatus?.needsRestore && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{missingCount} missing</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <IconButton
              variant={configRepoStatus?.needsRestore ? 'primary' : 'subtle'}
              size="md"
              disabled={configBusy !== null || !configRepoStatus?.hasManifest}
              tooltip={
                configRepoStatus?.needsRestore
                  ? `Restore ${missingCount} missing source${missingCount === 1 ? '' : 's'}`
                  : 'Restore from sources.json'
              }
              onClick={() => void runConfigAction('restore', onRestoreConfigSources)}
            >
              {configBusy === 'restore' ? (
                <RefreshCwIcon size={15} animate />
              ) : (
                <ArchiveRestoreIcon size={15} />
              )}
            </IconButton>

            {configRepoStatus?.isGitRepo && configRepoStatus.remoteUrl && (
              <IconButton
                variant="subtle"
                size="md"
                disabled={configBusy !== null}
                tooltip="Pull & re-sync config repo"
                onClick={() => void runConfigAction('pull', onPullConfigRepo)}
              >
                <RefreshCwIcon size={15} animate={configBusy === 'pull'} />
              </IconButton>
            )}

            <IconButton
              variant="subtle"
              size="md"
              active={cloneOpen}
              disabled={configBusy !== null}
              tooltip="Clone config repo"
              onClick={() => setCloneOpen((prev) => !prev)}
            >
              <GitBranchIcon size={15} />
            </IconButton>

            <IconButton
              variant="subtle"
              size="md"
              disabled={configBusy !== null}
              tooltip="Save portable config locally"
              onClick={() => void runConfigAction('manifest', onSyncConfigManifest)}
            >
              {configBusy === 'manifest' ? (
                <RefreshCwIcon size={15} animate />
              ) : (
                <SaveIcon size={15} />
              )}
            </IconButton>

            {configRepoStatus?.isGitRepo && configRepoStatus.remoteUrl && (
              <IconButton
                variant="subtle"
                size="md"
                disabled={configBusy !== null}
                tooltip="Commit and push portable config to origin"
                onClick={() => void runConfigAction('publish', onPublishConfig)}
              >
                {configBusy === 'publish' ? (
                  <RefreshCwIcon size={15} animate />
                ) : (
                  <UploadIcon size={15} />
                )}
              </IconButton>
            )}
          </div>
        </div>

        {configRepoStatus?.remoteUrl && (
          <div className="flex items-center justify-between gap-2 bg-[#0b0e14] border border-slate-800 rounded-lg pl-3.5 pr-2 py-1.5">
            <RepoUrlLink
              url={configRepoStatus.remoteUrl}
              className="font-mono text-xs text-slate-300 break-all min-w-0"
            />
            <CopyUrlButton
              url={configRepoStatus.remoteUrl}
              variant="ghost"
              size="xs"
              iconSize={14}
              className="shrink-0"
            />
          </div>
        )}

        <Collapsible open={cloneOpen}>
          <form
            className="flex items-center gap-2 pt-0.5"
            onSubmit={(e) => {
              e.preventDefault()
              const url = cloneUrl.trim()
              if (!url || configBusy !== null) return
              void runConfigAction('clone', () => onCloneConfigRepo(url))
            }}
          >
            <input
              type="text"
              value={cloneUrl}
              onChange={(e) => setCloneUrl(e.target.value)}
              disabled={configBusy !== null}
              placeholder="https://github.com/user/agent-config.git"
              aria-label="Config repository Git URL"
              className="flex-1 min-w-0 font-mono text-xs text-slate-100 placeholder:text-slate-500 bg-[#0b0e14] border border-slate-800 rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500/60 transition-colors"
            />
            <PasteUrlButton
              onPaste={setCloneUrl}
              disabled={configBusy !== null}
              iconSize={15}
            />
            <IconButton
              type="submit"
              variant="primary"
              size="md"
              disabled={configBusy !== null || !cloneUrl.trim()}
              tooltip="Clone & restore"
            >
              {configBusy === 'clone' ? (
                <RefreshCwIcon size={15} animate />
              ) : (
                <DownloadIcon size={15} />
              )}
            </IconButton>
          </form>
        </Collapsible>

        <AnimatePresence>
          {configFeedback && (
            <FadeSlide key={configFeedback.message} duration={0.18}>
              <div
                className={`rounded-lg border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                  configFeedback.ok
                    ? 'border-emerald-500/25 bg-emerald-950/20 text-emerald-200'
                    : 'border-rose-500/30 bg-rose-950/20 text-rose-200'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {configFeedback.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{configFeedback.message}</span>
                </div>
                <IconButton
                  tooltip="Dismiss"
                  size="xs"
                  variant={configFeedback.ok ? 'success' : 'danger'}
                  onClick={() => setConfigFeedback(null)}
                  className="shrink-0"
                >
                  <XIcon size={13} />
                </IconButton>
              </div>
            </FadeSlide>
          )}
        </AnimatePresence>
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
          onClick={onOpenOnboarding}
        >
          <SparklesIcon size={15} className="text-indigo-400" />
        </IconButton>
      </div>
    </div>
  )
}
