import React from 'react'
import { ExternalLink, FolderOpen, RotateCcw, Sparkles } from 'lucide-react'
import type { AppSettings } from '@shared/ipc'

interface SettingsViewProps {
  settings: AppSettings
  onPickCentralRoot: () => Promise<void>
  onResetCentralRoot: () => Promise<void>
  onOpenCentralRoot: () => Promise<void>
  onToggleAutoSync: (enabled: boolean) => Promise<void>
  onOpenOnboarding: () => void
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onPickCentralRoot,
  onResetCentralRoot,
  onOpenCentralRoot,
  onToggleAutoSync,
  onOpenOnboarding
}) => {
  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-xl font-semibold text-white">Settings</h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Configure your centralized storage root and onboarding preferences.
        </p>
      </div>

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
