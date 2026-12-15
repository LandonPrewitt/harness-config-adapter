import React, { useState } from 'react'
import { ChevronDown, ChevronRight, Eye, FolderInput, FolderOpen, Package } from 'lucide-react'
import type { DiscoveredHarnessAsset, TransferMode } from '@shared/ipc'

export const BuiltInBadge: React.FC<{ harnessName: string }> = ({ harnessName }) => (
  <span
    title={`Bundled default from ${harnessName} — recommended to keep local to its harness`}
    className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/35 shrink-0"
  >
    <Package className="w-3 h-3" />
    Harness Default · {harnessName}
  </span>
)

interface HiddenDiscoveredDrawerProps {
  items: DiscoveredHarnessAsset[]
  onRestore: (assetId: string) => Promise<void>
  onImport?: (assetId: string, mode?: TransferMode) => Promise<void>
  onOpenPath?: (targetPath: string) => Promise<void>
}

export const HiddenDiscoveredDrawer: React.FC<HiddenDiscoveredDrawerProps> = ({
  items,
  onRestore,
  onImport,
  onOpenPath
}) => {
  const [open, setOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  if (items.length === 0) return null

  const builtIns = items.filter((i) => i.isBuiltIn)
  const userIgnored = items.filter((i) => !i.isBuiltIn && i.ignored)

  const renderRow = (asset: DiscoveredHarnessAsset): React.JSX.Element => (
    <div
      key={asset.id}
      className={`rounded-xl border px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 transition-opacity ${
        asset.isBuiltIn
          ? 'border-amber-500/25 border-l-2 border-l-amber-400/70 bg-amber-950/15'
          : 'border-slate-800/70 bg-[#0b0e14]/80 opacity-85 hover:opacity-100'
      }`}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-slate-100">{asset.displayName}</span>
          {asset.isBuiltIn ? (
            <BuiltInBadge harnessName={asset.harnessName} />
          ) : (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-400">
              {asset.harnessName}
            </span>
          )}
          {asset.ignored && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">
              Ignored
            </span>
          )}
        </div>
        <div className="text-[11px] text-slate-400">{asset.description}</div>
        {asset.isBuiltIn && (
          <div className="text-[11px] text-amber-300/80">
            Bundled with {asset.harnessName} — recommended to keep local rather than syncing to other harnesses.
          </div>
        )}
        <div className="text-[11px] font-mono text-slate-500 truncate">{asset.sourcePath}</div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {onOpenPath && (
          <button
            onClick={() => void onOpenPath(asset.sourcePath)}
            title="Open in Explorer"
            className="p-1.5 rounded-lg bg-slate-800/70 hover:bg-slate-700 text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
        )}
        {asset.ignored && (
          <button
            disabled={busyId === asset.id}
            onClick={async () => {
              setBusyId(asset.id)
              try {
                await onRestore(asset.id)
              } finally {
                setBusyId(null)
              }
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer disabled:opacity-50"
          >
            <Eye className="w-3 h-3" />
            Restore
          </button>
        )}
        {asset.canImport && onImport && (
          <button
            disabled={busyId === asset.id}
            onClick={async () => {
              setBusyId(asset.id)
              try {
                await onImport(asset.id, 'move-and-link')
              } finally {
                setBusyId(null)
              }
            }}
            title="Transfer into central folder anyway"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-indigo-500/25 text-slate-300 hover:text-indigo-200 border border-slate-700 cursor-pointer disabled:opacity-50"
          >
            <FolderInput className="w-3 h-3" />
            Transfer Anyway
          </button>
        )}
      </div>
    </div>
  )

  return (
    <div className="pt-3 border-t border-slate-800/70">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <span>Hidden & Harness Defaults ({items.length})</span>
        {builtIns.length > 0 && (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <Package className="w-2.5 h-2.5" />
            {builtIns.length} bundled
          </span>
        )}
      </button>

      {open && (
        <div className="mt-3 space-y-4">
          {builtIns.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300/90">
                <Package className="w-3.5 h-3.5" />
                Bundled Harness Defaults ({builtIns.length})
              </div>
              <div className="space-y-2">{builtIns.map(renderRow)}</div>
            </div>
          )}

          {userIgnored.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Ignored by You ({userIgnored.length})
              </div>
              <div className="space-y-2">{userIgnored.map(renderRow)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
