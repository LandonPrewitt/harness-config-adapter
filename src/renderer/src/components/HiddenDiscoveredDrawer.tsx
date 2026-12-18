import { LocationLink } from './ui/LocationLink'
import React, { useState } from 'react'
import { Package } from 'lucide-react'
import { motion } from 'motion/react'
import type { DiscoveredHarnessAsset, TransferMode } from '@shared/ipc'
import {
  ChevronRightIcon,
  EyeIcon,
  FolderInputIcon,
  FolderOpenIcon
} from './icons/AnimatedIcons'
import { BuiltInAssetBadge } from './ui/BuiltInAssetBadge'
import { Collapsible, IconButton } from './ui/MotionPrimitives'
import { Tooltip } from './ui/Tooltip'
import { DeleteDiscoveredButton } from './DeleteDiscoveredAsset'

export const BuiltInBadge: React.FC<{ harnessName: string; reason?: string }> = ({
  harnessName,
  reason
}) => (
  <Tooltip content={reason || `Bundled with ${harnessName} — kept local by default`}>
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/30 shrink-0">
      <Package size={11} />
      {harnessName}
    </span>
  </Tooltip>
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
      className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 transition-all duration-200 ${
        asset.isBuiltIn
          ? 'border-sky-500/25 border-l-2 border-l-sky-400/70 bg-sky-950/15'
          : 'border-slate-800/70 bg-[#0b0e14]/80 opacity-85 hover:opacity-100'
      }`}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-slate-100">{asset.displayName}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-400">
            {asset.harnessName}
          </span>
          {asset.isBuiltIn && (
            <BuiltInAssetBadge harnessName={asset.harnessName} reason={asset.builtInReason} />
          )}
          {asset.ignored && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">
              Hidden
            </span>
          )}
        </div>
        {asset.description && (
          <div className="text-[11px] text-slate-400 truncate">{asset.description}</div>
        )}
        <div className="text-[11px] font-mono text-slate-500 truncate"><LocationLink path={asset.sourcePath} /></div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {onOpenPath && (
          <IconButton
            onClick={() => void onOpenPath(asset.sourcePath)}
            tooltip={
              window.api.platform === 'darwin'
                ? 'Open in Finder'
                : window.api.platform === 'win32'
                  ? 'Open in Explorer'
                  : 'Open folder'
            }
            variant="subtle"
            size="sm"
          >
            <FolderOpenIcon size={14} />
          </IconButton>
        )}
        {asset.ignored && (
          <IconButton
            disabled={busyId === asset.id}
            onClick={async () => {
              setBusyId(asset.id)
              try {
                await onRestore(asset.id)
              } finally {
                setBusyId(null)
              }
            }}
            tooltip="Restore"
            variant="subtle"
            size="sm"
          >
            <EyeIcon size={14} />
          </IconButton>
        )}
        <DeleteDiscoveredButton asset={asset} size="sm" />
        {asset.canImport && onImport && (
          <IconButton
            disabled={busyId === asset.id}
            onClick={async () => {
              setBusyId(asset.id)
              try {
                await onImport(asset.id, 'move-and-link')
              } finally {
                setBusyId(null)
              }
            }}
            tooltip="Transfer into central folder"
            variant="primary"
            size="sm"
          >
            <FolderInputIcon size={14} />
          </IconButton>
        )}
      </div>
    </div>
  )

  return (
    <div className="pt-3 border-t border-slate-800/70">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
      >
        <motion.span
          animate={{ rotate: open ? 90 : 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="inline-flex"
        >
          <ChevronRightIcon size={14} />
        </motion.span>
        <span>Hidden ({items.length})</span>
        {builtIns.length > 0 && (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/30">
            <Package size={10} />
            {builtIns.length}
          </span>
        )}
      </button>

      <Collapsible open={open}>
        <div className="mt-3 space-y-4">
          {builtIns.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300/90">
                <Package size={13} />
                Built-in ({builtIns.length})
              </div>
              <div className="space-y-2">{builtIns.map(renderRow)}</div>
            </div>
          )}

          {userIgnored.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Ignored ({userIgnored.length})
              </div>
              <div className="space-y-2">{userIgnored.map(renderRow)}</div>
            </div>
          )}
        </div>
      </Collapsible>
    </div>
  )
}
