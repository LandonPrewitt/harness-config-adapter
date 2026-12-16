import React from 'react'
import { ChevronsDownUp, ChevronsUpDown } from 'lucide-react'

interface CollapseExpandAllButtonProps {
  onExpandAll: () => void
  onCollapseAll: () => void
}

export const CollapseExpandAllButton: React.FC<CollapseExpandAllButtonProps> = ({
  onExpandAll,
  onCollapseAll
}) => {
  return (
    <div
      role="group"
      aria-label="Expand or collapse all"
      className="inline-flex items-center gap-0.5 rounded-lg border border-slate-800 bg-[#0b0e14] p-0.5 shrink-0"
    >
      <button
        type="button"
        onClick={onExpandAll}
        title="Expand All"
        aria-label="Expand All"
        className="inline-flex items-center justify-center px-2 py-1.5 rounded-md border border-transparent text-slate-400 hover:text-indigo-200 hover:bg-indigo-500/15 hover:border-indigo-500/30 transition-colors cursor-pointer"
      >
        <ChevronsUpDown className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onCollapseAll}
        title="Collapse All"
        aria-label="Collapse All"
        className="inline-flex items-center justify-center px-2 py-1.5 rounded-md border border-transparent text-slate-400 hover:text-indigo-200 hover:bg-indigo-500/15 hover:border-indigo-500/30 transition-colors cursor-pointer"
      >
        <ChevronsDownUp className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}
