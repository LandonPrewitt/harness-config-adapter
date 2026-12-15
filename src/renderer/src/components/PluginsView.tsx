import React from 'react'
import { EyeOff, FolderOpen, Puzzle } from 'lucide-react'
import type { DiscoveredHarnessAsset } from '@shared/ipc'
import { ViewDensityToggle, type ViewDensity } from './ViewDensityToggle'
import { BuiltInBadge, HiddenDiscoveredDrawer } from './HiddenDiscoveredDrawer'

interface PluginsViewProps {
  plugins: DiscoveredHarnessAsset[]
  density: ViewDensity
  onDensityChange: (next: ViewDensity) => void
  onOpenPath: (targetPath: string) => Promise<void>
  onSetIgnored: (assetId: string, ignored: boolean) => Promise<void>
}

export const PluginsView: React.FC<PluginsViewProps> = ({
  plugins,
  density,
  onDensityChange,
  onOpenPath,
  onSetIgnored
}) => {
  const sorted = plugins
    .slice()
    .sort((a, b) =>
      a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' })
    )
  const visible = sorted.filter((p) => !p.ignored && !p.isBuiltIn)
  const hidden = sorted.filter((p) => p.ignored || p.isBuiltIn)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">Plugins</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Plugin and extension directories discovered across your detected harnesses.
          </p>
        </div>
        <ViewDensityToggle value={density} onChange={onDensityChange} />
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0e121c]/60 p-10 text-center space-y-2">
          <Puzzle className="w-8 h-8 text-slate-600 mx-auto" />
          <div className="text-sm font-medium text-slate-200">
            {hidden.length > 0
              ? 'All discovered plugin folders are built-in or hidden'
              : 'No harness plugins detected'}
          </div>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {hidden.length > 0
              ? 'Expand Hidden & Built-in below if you want to inspect or restore them.'
              : 'Plugin and agent folders found in your detected harnesses will appear here automatically.'}
          </p>
        </div>
      ) : density === 'compact' ? (
        <div className="rounded-xl border border-slate-800 bg-[#0e121c] divide-y divide-slate-800/70 overflow-hidden">
          {visible.map((asset) => (
            <div
              key={asset.id}
              className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-slate-900/40 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Puzzle className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="text-xs font-medium text-white whitespace-nowrap shrink-0">
                  {asset.displayName}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25 shrink-0">
                  {asset.harnessName}
                </span>
                <span className="text-[11px] text-slate-500 truncate min-w-0 flex-1 hidden lg:inline">
                  — {asset.description}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => void onSetIgnored(asset.id, true)}
                  title="Ignore (keep local in harness)"
                  className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => void onOpenPath(asset.sourcePath)}
                  title="Open in Explorer"
                  className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className={density === 'expanded' ? 'space-y-3.5' : 'space-y-3'}>
          {visible.map((asset) => (
            <div
              key={asset.id}
              className={`rounded-xl border border-slate-800 bg-[#0e121c] ${
                density === 'expanded' ? 'p-5' : 'p-4'
              } flex flex-wrap items-center justify-between gap-4 hover:border-slate-700 transition-colors`}
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Puzzle className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span className="text-sm font-semibold text-white">{asset.displayName}</span>
                  {asset.isBuiltIn ? (
                    <BuiltInBadge harnessName={asset.harnessName} />
                  ) : (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                      {asset.harnessName}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">{asset.description}</p>
                <div
                  className={`text-[11px] font-mono text-slate-500 ${
                    density === 'expanded' ? 'break-all' : 'truncate'
                  }`}
                >
                  {asset.sourcePath}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => void onSetIgnored(asset.id, true)}
                  title="Ignore (keep local in harness)"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  Ignore
                </button>
                <button
                  onClick={() => void onOpenPath(asset.sourcePath)}
                  title="Open in Explorer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Open Folder
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <HiddenDiscoveredDrawer
        items={hidden}
        onRestore={(id) => onSetIgnored(id, false)}
        onOpenPath={onOpenPath}
      />
    </div>
  )
}
