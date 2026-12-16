import React from 'react'
import { ChevronsDownUpIcon, ChevronsUpDownIcon } from './icons/AnimatedIcons'
import { IconButton } from './ui/MotionPrimitives'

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
      <IconButton
        onClick={onExpandAll}
        tooltip="Expand all"
        size="xs"
        className="px-2 py-1.5 hover:text-indigo-200 hover:bg-indigo-500/15 hover:border-indigo-500/30"
      >
        <ChevronsUpDownIcon size={14} />
      </IconButton>
      <IconButton
        onClick={onCollapseAll}
        tooltip="Collapse all"
        size="xs"
        className="px-2 py-1.5 hover:text-indigo-200 hover:bg-indigo-500/15 hover:border-indigo-500/30"
      >
        <ChevronsDownUpIcon size={14} />
      </IconButton>
    </div>
  )
}
