import React, { useState } from 'react'
import { AlertTriangle, ArchiveRestore, CheckCircle2, FolderInput, ShieldOff } from 'lucide-react'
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
      <div>
        <h1 className="text-xl font-semibold text-white">Conflicts & Migration</h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Existing non-managed files are never silently overwritten. Choose how to handle each item.
        </p>
      </div>

      {conflicts.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-[#0e121c] p-10 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
          <div className="text-sm font-medium text-white">No conflicts detected</div>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            All enabled harnesses are clean. If a harness already has a local skill or MCP entry with
            the same name, it will appear here with safe migration options.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {conflicts.map((conflict) => (
            <div
              key={conflict.id}
              className="rounded-xl border border-amber-500/30 bg-[#14141c] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-sm font-semibold text-white">{conflict.assetId}</span>
                    <span className="text-xs text-slate-400">in {conflict.harnessName}</span>
                    <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      {conflict.kind}
                    </span>
                  </div>
                  <div className="text-xs text-amber-200/90">
                    {conflict.kind === 'instruction'
                      ? `The managed instructions block in ${conflict.harnessName} was edited locally — skipped to avoid overwriting your changes.`
                      : `A duplicate ${conflict.kind} named "${conflict.assetId}" already exists in ${conflict.harnessName} (separate from central or edited locally) — skipped to avoid overwriting it.`}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    {conflict.targetPath}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {conflict.kind !== 'instruction' && conflict.kind !== 'plugin' && (
                  <button
                    disabled={busyId === conflict.id}
                    onClick={() => void handleAction(conflict.id, 'adopt')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/30 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <FolderInput className="w-3.5 h-3.5" />
                    Adopt into Central Folder
                  </button>
                )}
                <button
                  disabled={busyId === conflict.id}
                  onClick={() => void handleAction(conflict.id, 'backup-and-replace')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-500/25 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ArchiveRestore className="w-3.5 h-3.5" />
                  Back up & Replace
                </button>
                <button
                  disabled={busyId === conflict.id}
                  onClick={() => void handleAction(conflict.id, 'ignore')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ShieldOff className="w-3.5 h-3.5" />
                  Keep Local
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
