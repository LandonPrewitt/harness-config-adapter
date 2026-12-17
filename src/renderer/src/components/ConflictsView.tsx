import { LocationLink } from './ui/LocationLink'
import React, { useState } from 'react'
import { AnimatePresence } from 'motion/react'
import {
  AlertTriangleIcon,
  ArchiveRestoreIcon,
  CheckCircleIcon,
  FolderInputIcon,
  ShieldOffIcon
} from './icons/AnimatedIcons'
import { FadeSlide, IconButton } from './ui'
import type { ConflictItem, ConflictResolutionAction } from '@shared/ipc'

interface ConflictsViewProps {
  conflicts: ConflictItem[]
  onResolve: (conflictId: string, action: ConflictResolutionAction) => Promise<void>
}

export const ConflictsView: React.FC<ConflictsViewProps> = ({ conflicts, onResolve }) => {
  const [busyId, setBusyId] = useState<string | null>(null)

  const handleAction = async (id: string, action: ConflictResolutionAction): Promise<void> => {
    setBusyId(id)
    try {
      await onResolve(id, action)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold text-white">Conflicts</h1>

      {conflicts.length === 0 ? (
        <FadeSlide>
          <div className="rounded-2xl border border-slate-800 bg-[#0e121c] p-10 text-center space-y-2">
            <CheckCircleIcon size={32} className="text-emerald-400 mx-auto" />
            <div className="text-sm font-medium text-white">No conflicts</div>
          </div>
        </FadeSlide>
      ) : (
        <div className="space-y-3">
          <AnimatePresence>
            {conflicts.map((conflict) => (
              <FadeSlide key={conflict.id}>
                <div className="rounded-xl border border-amber-500/30 bg-[#14141c] p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <AlertTriangleIcon size={16} className="text-amber-400 shrink-0" />
                      <span className="text-sm font-semibold text-white">{conflict.assetId}</span>
                      <span className="text-xs text-slate-400">{conflict.harnessName}</span>
                      <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                        {conflict.kind}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-500/25">
                        {conflict.kind === 'instruction' ? 'Edited locally' : 'Local duplicate'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 truncate">
                      <LocationLink path={conflict.targetPath} />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {conflict.kind !== 'instruction' && conflict.kind !== 'plugin' && (
                      <IconButton
                        size="md"
                        variant="primary"
                        disabled={busyId === conflict.id}
                        tooltip="Adopt into central"
                        onClick={() => void handleAction(conflict.id, 'adopt')}
                      >
                        <FolderInputIcon size={15} />
                      </IconButton>
                    )}
                    <IconButton
                      size="md"
                      variant="success"
                      disabled={busyId === conflict.id}
                      tooltip="Back up & replace"
                      className="border-emerald-500/25 bg-emerald-500/15"
                      onClick={() => void handleAction(conflict.id, 'backup-and-replace')}
                    >
                      <ArchiveRestoreIcon size={15} />
                    </IconButton>
                    <IconButton
                      size="md"
                      variant="subtle"
                      disabled={busyId === conflict.id}
                      tooltip="Keep local"
                      onClick={() => void handleAction(conflict.id, 'ignore')}
                    >
                      <ShieldOffIcon size={15} />
                    </IconButton>
                  </div>
                </div>
              </FadeSlide>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  )
}
