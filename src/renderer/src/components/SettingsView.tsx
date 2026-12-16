import React, { useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  Sparkles
} from 'lucide-react'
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
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-xl font-semibold text-white">Settings</h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Configure your centralized storage root and onboarding preferences.
        </p>
      </div>

      {/* App Updates */}
      {updateState && (
        <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-white">App Updates</h2>
              <p className="text-xs text-slate-400 mt-1">
                Checks GitHub Releases and updates your packaged Windows app automatically.
              </p>
            </div>
            <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
              v{updateState.currentVersion}
              {updateState.isPackaged ? '' : ' · dev'}
            </span>
          </div>

          {updateState.message && (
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
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              )}
              {updateState.status === 'error' && (
                <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              )}
              <span>{updateState.message}</span>
            </div>
          )}

          {updateState.status === 'downloading' && (
            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-indigo-500 transition-all duration-200"
                style={{ width: `${updateState.downloadPercent ?? 0}%` }}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {updateState.status === 'available' ? (
              <button
                onClick={() => void onDownloadUpdate()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download v{updateState.availableVersion}
              </button>
            ) : updateState.status === 'downloaded' ? (
              <button
                onClick={() => void onInstallUpdate()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Restart &amp; Install v{updateState.availableVersion}
              </button>
            ) : (
              <button
                disabled={
                  !updateState.isPackaged ||
                  updateState.status === 'checking' ||
                  updateState.status === 'downloading'
                }
                onClick={() => void onCheckUpdates()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed text-slate-200 transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${updateState.status === 'checking' ? 'animate-spin' : ''}`}
                />
                {updateState.status === 'checking'
                  ? 'Checking...'
                  : updateState.status === 'downloading'
                    ? `Downloading (${updateState.downloadPercent ?? 0}%)...`
                    : 'Check for Updates'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Central Directory */}
      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-white">Central Configuration Directory</h2>
            <p className="text-xs text-slate-400 mt-1">
              Defaults to <span className="font-mono text-slate-300">~/.agents</span> (used natively
              by many harnesses). You can optionally point this to any custom folder, such as a
              dotfiles directory.
            </p>
          </div>
          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 shrink-0">
            {settings.isCustomCentralRoot ? 'Custom' : 'Default'}
          </span>
        </div>

        <div className="font-mono text-xs text-slate-200 bg-[#0b0e14] border border-slate-800 rounded-lg px-3.5 py-2.5 break-all">
          {settings.centralRoot}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void onPickCentralRoot()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-500 hover:bg-indigo-400 text-white transition-colors cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Change Directory
          </button>
          <button
            onClick={() => void onOpenCentralRoot()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Folder
          </button>
          {settings.isCustomCentralRoot && (
            <button
              onClick={() => void onResetCentralRoot()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to ~/.agents
            </button>
          )}
        </div>
      </div>

      {/* Auto-Sync Behavior */}
      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-white">Auto-Sync on Toggle</h2>
          <p className="text-xs text-slate-400 mt-1">
            Automatically update harness links and configs whenever you toggle a skill, MCP server,
            or instruction file. Conflicts are always safely skipped.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.autoSyncOnToggle !== false}
          onClick={() => void onToggleAutoSync(settings.autoSyncOnToggle === false)}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
            settings.autoSyncOnToggle !== false ? 'bg-indigo-500' : 'bg-slate-700'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
              settings.autoSyncOnToggle !== false ? 'translate-x-4.5' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Harness Compatibility Ledger */}
      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 space-y-3.5">
        <button
          type="button"
          onClick={() => setLedgerOpen((prev) => !prev)}
          className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div>
            <h2 className="text-sm font-semibold text-white">Harness Compatibility Ledger</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Verified harness versions, config layouts, and supported asset formats (as of 2026-12).
            </p>
          </div>
          <span className="text-slate-400 shrink-0">
            {ledgerOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </span>
        </button>

        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-100/90">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            <strong>Version Disclaimer:</strong> If a harness releases a newer version that changes
            its config directory, filename, or schema, auto-detection or syncing for that harness
            may not work correctly until this app is updated. You can always add or override paths
            via <strong>Harnesses → Add Custom Harness</strong>.
          </span>
        </div>

        {ledgerOpen && (
          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0e14] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2 font-medium">Harness</th>
                  <th className="px-3 py-2 font-medium">Verified Era / Version</th>
                  <th className="px-3 py-2 font-medium">Synced Assets</th>
                  <th className="px-3 py-2 font-medium">MCP Format</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {COMPATIBILITY_LEDGER.map((row) => (
                  <tr key={row.harness} className="hover:bg-slate-900/40">
                    <td className="px-3 py-2 font-medium text-slate-100">{row.harness}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-400">{row.targetEra}</td>
                    <td className="px-3 py-2 text-slate-300">{row.supported}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-400">{row.mcpFormat}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Onboarding */}
      <div className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-white">Guided Setup</h2>
          <p className="text-xs text-slate-400 mt-1">
            Re-open the quick setup wizard anytime to review detected harnesses or directory settings.
          </p>
        </div>
        <button
          onClick={onOpenOnboarding}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 shrink-0 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Run Setup Wizard
        </button>
      </div>
    </div>
  )
}
