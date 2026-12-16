import React, { useId } from 'react'
import { motion } from 'motion/react'
import { Tooltip } from './ui'
import {
  filterByEnabledStatus,
  type EnabledStatusFilter,
  type StatusFilterCounts
} from '../utils/statusFilter'

export { filterByEnabledStatus, type EnabledStatusFilter, type StatusFilterCounts }

interface StatusFilterToggleProps {
  value: EnabledStatusFilter
  onChange: (next: EnabledStatusFilter) => void
  counts?: StatusFilterCounts
}

const OPTIONS: Array<{
  key: EnabledStatusFilter
  label: string
  tooltip: string
}> = [
  { key: 'all', label: 'All', tooltip: 'Show all items' },
  { key: 'enabled', label: 'Enabled', tooltip: 'Show enabled items only' },
  { key: 'disabled', label: 'Disabled', tooltip: 'Show disabled items only' }
]

export const StatusFilterToggle: React.FC<StatusFilterToggleProps> = ({
  value,
  onChange,
  counts
}) => {
  const pillId = useId()

  return (
    <div
      role="group"
      aria-label="Filter by status"
      className="inline-flex items-center gap-0.5 rounded-lg border border-slate-800 bg-[#0b0e14] p-0.5 shrink-0"
    >
      {OPTIONS.map((opt) => {
        const isActive = value === opt.key
        return (
          <Tooltip key={opt.key} content={opt.tooltip}>
            <motion.button
              type="button"
              aria-pressed={isActive}
              onClick={() => onChange(opt.key)}
              whileTap={{ scale: 0.95 }}
              className={`relative inline-flex items-center gap-1.5 px-2.5 py-[5px] rounded-md text-xs leading-4 font-medium transition-colors cursor-pointer ${
                isActive ? 'text-indigo-200' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId={`status-filter-pill-${pillId}`}
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  className="absolute inset-0 rounded-md bg-indigo-500/20 border border-indigo-500/35"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <span>{opt.label}</span>
                {counts !== undefined && (
                  <span
                    className={`text-[10px] font-mono tabular-nums ${
                      isActive ? 'text-indigo-300/90' : 'text-slate-500'
                    }`}
                  >
                    {counts[opt.key]}
                  </span>
                )}
              </span>
            </motion.button>
          </Tooltip>
        )
      })}
    </div>
  )
}
