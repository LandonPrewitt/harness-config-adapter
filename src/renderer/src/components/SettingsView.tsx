import React, { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SparklesIcon
} from './icons/AnimatedIcons'
import { Collapsible, FadeSlide, IconButton, Tooltip } from './ui'
import type { AppSettings, AppUpdateState } from '@shared/ipc'

const COMPATIBILITY_LEDGER: Array<{
  harness: string
  targetEra: string
  supported: string
  mcpFormat: string
}> = [
  { harness: 'Claude Code', targetEra: 'v1.x / v2.x (2025–2026)', supported: 'Skills, Instructions, Agents, MCPs, Plugins', mcpFormat: 'JSON (mcpServers)' },
  { harness: 'OpenAI Codex CLI', targetEra: 'v0.x (2025–2026)', supported: 'Skills, Instructions, Agents, MCPs, Plugins', mcpFormat: 'TOML (mcp_servers)' },
  { harness: 'OpenCode', targetEra: 'v0.x / v1.x (2025–2026)', supported: 'Skills, Instructions, Agents, MCPs (jsonc/json), Plugins', mcpFormat: 'JSONC / JSON (mcp)' },
  { harness: 'Gemini CLI', targetEra: 'v0.x (2025–2026)', supported: 'Skills, Instructions, Agents, MCPs, Plugins', mcpFormat: 'JSON (mcpServers)' },
  { harness: 'Google Antigravity', targetEra: 'v1.x / v2.x (2026)', supported: 'Skills, Agents, MCPs, Plugins', mcpFormat: 'JSON (mcpServers)' },
  { harness: 'Cursor', targetEra: 'v0.45+ / v1.x (2025–2026)', supported: 'Skills, Agents, MCPs, Plugins', mcpFormat: 'JSON (mcpServers)' },
  { harness: 'VS Code / GitHub Copilot', targetEra: 'v1.99+ (2025–2026)', supported: 'Skills, Instructions, Agents, MCPs', mcpFormat: 'JSON (servers)' },
  { harness: 'Windsurf', targetEra: 'v1.x (2025–2026)', supported: 'Skills, MCPs', mcpFormat: 'JSON (mcpServers)' },
  { harness: 'Zed', targetEra: 'v0.175+ (2025–2026)', supported: 'Skills, MCPs', mcpFormat: 'JSON (context_servers)' },
  { harness: 'Goose (Block)', targetEra: 'v1.x (2025–2026)', supported: 'Skills, MCPs', mcpFormat: 'YAML (extensions)' },
  { harness: 'Cline / Roo Code', targetEra: 'v3.x (2025–2026)', supported: 'Skills, MCPs', mcpFormat: 'JSON (mcpServers)' },
  { harness: 'Kilo Code / CLI', targetEra: 'v1.x (2025–2026)', supported: 'Skills, MCPs', mcpFormat: 'JSONC (mcp)' },
  { harness: 'Claude Desktop / Continue / Kiro / Trae / Amp / Augment / Amazon Q / Factory Droid / Pi', targetEra: '2025–2026 layouts', supported: 'Skills & MCPs (per harness)', mcpFormat: 'JSON / Custom' }
]

interface SettingsViewProps {
  settings: AppSettings
  updateState: AppUpdateState | null
  onCheckUpdates: () => Promise<void>
  onDownloadUpdate: () => Promise<void>
  onInstallUpdate: () => Promise<void>
  onPickCentralRoot: () => Promise<void>
  onResetCentralRoot: () => Promise<void>
  onOpenCentralRoot: () => Promise<void>
  onToggleAutoSync: (enabled: boolean) => Promise<void>
  onOpenOnboarding: () => void
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  updateState,
  onCheckUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onPickCentralRoot,
  onResetCentralRoot,
  onOpenCentralRoot,
  onToggleAutoSync,
  onOpenOnboarding
}) => {
  const [ledgerOpen, setLedgerOpen] = useState(false)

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
                tooltip="Reset to ~/.agents"
                onClick={() => void onResetCentralRoot()}
              >
                <RotateCcwIcon size={15} />
              </IconButton>
            )}
          </div>
        </div>

        <div className="font-mono text-xs text-slate-200 bg-[#0b0e14] border border-slate-800 rounded-lg px-3.5 py-2.5 break-all">
          {settings.centralRoot}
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
                    <th className="px-3 py-2 font-medium">Era</th>
                    <th className="px-3 py-2 font-medium">Assets</th>
                    <th className="px-3 py-2 font-medium">MCP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {COMPATIBILITY_LEDGER.map((row) => (
                    <tr key={row.harness} className="hover:bg-slate-900/40 transition-colors">
                      <td className="px-3 py-2 font-medium text-slate-100">{row.harness}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-400">{row.targetEra}</td>
                      <td className="px-3 py-2 text-slate-300">{row.supported}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-400">{row.mcpFormat}</td>
                    </tr>
                  ))}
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
