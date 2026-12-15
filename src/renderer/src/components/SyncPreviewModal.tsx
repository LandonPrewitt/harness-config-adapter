import React, { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  PlusCircle,
  RefreshCw,
  X
} from 'lucide-react'
import type { SyncPlanItem, SyncPlanPreview } from '@shared/ipc'

interface SyncPreviewModalProps {
  plan: SyncPlanPreview
  applying: boolean
  onConfirm: () => Promise<void>
  onClose: () => void
}

type PreviewFilter = 'all' | 'create' | 'update' | 'unchanged' | 'conflict' | 'skip'

export const SyncPreviewModal: React.FC<SyncPreviewModalProps> = ({
  plan,
  applying,
  onConfirm,
  onClose
}) => {
  const [filter, setFilter] = useState<PreviewFilter>('all')
  const [showUnchanged, setShowUnchanged] = useState(false)

  const actionable = plan.summary.toCreate + plan.summary.toUpdate
  const skippedCount = plan.items.filter((i) => i.action === 'skip').length

  const toggleFilter = (next: PreviewFilter): void => {
    setFilter((prev) => (prev === next ? 'all' : next))
  }

  const nonUnchangedItems = plan.items.filter((i) => i.action !== 'unchanged')
  const unchangedItems = plan.items.filter((i) => i.action === 'unchanged')

  const filteredItems =
    filter === 'all'
      ? nonUnchangedItems
      : filter === 'update'
        ? plan.items.filter((i) => i.action === 'update' || i.action === 'remove')
        : plan.items.filter((i) => i.action === filter)

  const renderItem = (item: SyncPlanItem): React.JSX.Element => (
    <div
      key={item.id}
      className="rounded-xl border border-slate-800/80 bg-[#0b0e14] px-4 py-3 flex items-center justify-between gap-4"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
            {item.kind}
          </span>
          <span className="text-sm font-medium text-slate-100">{item.assetId}</span>
          <span className="text-xs text-slate-500">→ {item.harnessName}</span>
        </div>
        <div className="text-[11px] font-mono text-slate-500 truncate mt-1">{item.targetPath}</div>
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
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-[#111622] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-[#0e121c]">
          <div>
            <h2 className="text-base font-semibold text-white">Sync Preview</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Click any status pill to filter. Conflicts are safely skipped.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clickable Filter Pills */}
        <div className="px-6 py-3 border-b border-slate-800/80 bg-[#0b0e14]/70 flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => toggleFilter('create')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
              filter === 'create'
                ? 'bg-indigo-500/30 text-indigo-100 border-indigo-400 ring-1 ring-indigo-400/50'
                : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/25 hover:bg-indigo-500/25'
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5" />
            {plan.summary.toCreate} to create
          </button>
          <button
            type="button"
            onClick={() => toggleFilter('update')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
              filter === 'update'
                ? 'bg-sky-500/30 text-sky-100 border-sky-400 ring-1 ring-sky-400/50'
                : 'bg-sky-500/15 text-sky-300 border-sky-500/25 hover:bg-sky-500/25'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {plan.summary.toUpdate} to update
          </button>
          <button
            type="button"
            onClick={() => toggleFilter('unchanged')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
              filter === 'unchanged'
                ? 'bg-emerald-500/25 text-emerald-100 border-emerald-400 ring-1 ring-emerald-400/50'
                : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20 hover:bg-emerald-500/20'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {plan.summary.unchanged} up to date
          </button>
          {plan.summary.conflicts > 0 && (
            <button
              type="button"
              onClick={() => toggleFilter('conflict')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
                filter === 'conflict'
                  ? 'bg-amber-500/30 text-amber-100 border-amber-400 ring-1 ring-amber-400/50'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/25 hover:bg-amber-500/25'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {plan.summary.conflicts} conflict{plan.summary.conflicts === 1 ? '' : 's'}
            </button>
          )}
          {skippedCount > 0 && (
            <button
              type="button"
              onClick={() => toggleFilter('skip')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer ${
                filter === 'skip'
                  ? 'bg-slate-700 text-white border-slate-400 ring-1 ring-slate-400/50'
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
              }`}
            >
              {skippedCount} skipped
            </button>
          )}
          {filter !== 'all' && (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="ml-auto text-[11px] text-slate-400 hover:text-slate-200 underline cursor-pointer"
            >
              Clear filter
            </button>
          )}
        </div>

        {/* Items list */}
        <div className="p-6 overflow-y-auto space-y-3 flex-1">
          {plan.items.length === 0 ? (
            <div className="text-center py-10 text-sm text-slate-400">
              Nothing to sync yet. Enable at least one harness and add a skill, instruction, agent,
              or MCP server.
            </div>
          ) : filter !== 'all' ? (
            filteredItems.length === 0 ? (
              <div className="text-center py-10 text-xs text-slate-400">
                No items match this filter.
              </div>
            ) : (
              <div className="space-y-2">{filteredItems.map(renderItem)}</div>
            )
          ) : (
            <>
              {nonUnchangedItems.length === 0 ? (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-5 text-center space-y-1.5">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
                  <div className="text-sm font-medium text-emerald-100">
                    Everything is up to date
                  </div>
                  <p className="text-xs text-emerald-200/75">
                    All {unchangedItems.length} item{unchangedItems.length === 1 ? '' : 's'} across
                    your active harnesses match your central configuration.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">{nonUnchangedItems.map(renderItem)}</div>
              )}

              {unchangedItems.length > 0 && (
                <div className="pt-2 border-t border-slate-800/70">
                  <button
                    type="button"
                    onClick={() => setShowUnchanged((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    {showUnchanged ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>
                      Up to date ({unchangedItems.length})
                    </span>
                  </button>
                  {showUnchanged && (
                    <div className="mt-2.5 space-y-2">{unchangedItems.map(renderItem)}</div>
                  )}
                </div>
              )}
            </>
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
