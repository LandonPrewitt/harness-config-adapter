import React from 'react'
import { AlertTriangle, CheckCircle2, PlusCircle, RefreshCw, X } from 'lucide-react'
import type { SyncPlanPreview } from '@shared/ipc'

interface SyncPreviewModalProps {
  plan: SyncPlanPreview
  applying: boolean
  onConfirm: () => Promise<void>
  onClose: () => void
}

export const SyncPreviewModal: React.FC<SyncPreviewModalProps> = ({
  plan,
  applying,
  onConfirm,
  onClose
}) => {
  const actionable = plan.summary.toCreate + plan.summary.toUpdate
  const skippedCount = plan.items.filter((i) => i.action === 'skip').length

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
          <div>
            <h2 className="text-base font-semibold text-white">Sync Preview</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Review changes before linking to your active harnesses. Conflicts are safely skipped.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary pills */}
        <div className="px-6 py-3 border-b border-slate-800/80 bg-[#0b0e14]/70 flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
            <PlusCircle className="w-3.5 h-3.5" />
            {plan.summary.toCreate} to create
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/25">
            <RefreshCw className="w-3.5 h-3.5" />
            {plan.summary.toUpdate} to update
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {plan.summary.unchanged} up to date
          </span>
          {plan.summary.conflicts > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/25">
              <AlertTriangle className="w-3.5 h-3.5" />
              {plan.summary.conflicts} conflict{plan.summary.conflicts === 1 ? '' : 's'} (skipped)
            </span>
          )}
          {skippedCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
              {skippedCount} skipped
            </span>
          )}
        </div>

        {/* Items list */}
        <div className="p-6 overflow-y-auto space-y-2 flex-1">
          {plan.items.length === 0 ? (
            <div className="text-center py-10 text-sm text-slate-400">
              Nothing to sync yet. Enable at least one harness and add a skill or MCP server.
            </div>
          ) : (
            plan.items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-800/80 bg-[#0b0e14] px-4 py-3 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      {item.kind}
                    </span>
                    <span className="text-sm font-medium text-slate-100">{item.assetId}</span>
                    <span className="text-xs text-slate-500">→ {item.harnessName}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate mt-1">
                    {item.targetPath}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">{item.reason}</div>
                </div>

                <span
                  className={`text-xs font-medium px-2.5 py-1 rounded-full shrink-0 ${
                    item.action === 'create'
                      ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/25'
                      : item.action === 'update'
                        ? 'bg-sky-500/15 text-sky-300 border border-sky-500/25'
                        : item.action === 'remove'
                          ? 'bg-rose-500/15 text-rose-300 border border-rose-500/25'
                          : item.action === 'conflict'
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
                            : item.action === 'skip'
                              ? 'bg-slate-800 text-slate-300 border border-slate-700'
                              : 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                  }`}
                >
                  {item.action}
                </span>
              </div>
            ))
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-800 bg-[#0e121c] flex items-center justify-end gap-2.5">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={() => void onConfirm()}
            disabled={applying || actionable === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white transition-colors cursor-pointer"
          >
            {applying ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Applying...
              </>
            ) : actionable === 0 ? (
              'Everything Up to Date'
            ) : (
              `Apply ${actionable} Change${actionable === 1 ? '' : 's'}`
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
