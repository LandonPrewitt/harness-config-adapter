import React from 'react'
import { ChevronsDownUp, ChevronsUpDown } from 'lucide-react'

interface CollapseExpandAllButtonProps {
  anyExpanded: boolean
  onToggle: () => void
}

export const CollapseExpandAllButton: React.FC<CollapseExpandAllButtonProps> = ({
  anyExpanded,
  onToggle
}) => {
  const label = anyExpanded ? 'Collapse All' : 'Expand All'

  return (
    <button
      type="button"
      onClick={onToggle}
      title={label}
      aria-label={label}
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-[#0b0e14] hover:border-indigo-500/40 hover:bg-indigo-500/10 text-[11px] font-medium text-slate-300 hover:text-indigo-200 transition-colors cursor-pointer shrink-0"
    >
      {anyExpanded ? (
        <ChevronsDownUp className="w-3.5 h-3.5 text-indigo-400" />
      ) : (
        <ChevronsUpDown className="w-3.5 h-3.5 text-indigo-400" />
      )}
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}
