import React, { useId, useState } from 'react'
import { motion } from 'motion/react'
import type { ViewDensity } from '../../../shared/ipc'
import {
  AlignJustifyIcon,
  IconHoverContext,
  LayoutGridIcon,
  Rows3Icon
} from './icons/AnimatedIcons'
import { Tooltip } from './ui/Tooltip'

export type { ViewDensity } from '../../../shared/ipc'

interface ViewDensityToggleProps {
  value: ViewDensity
  onChange: (next: ViewDensity) => void
}

const OPTIONS: Array<{
  key: ViewDensity
  label: string
  renderIcon: () => React.ReactNode
}> = [
  { key: 'compact', label: 'Compact view', renderIcon: () => <AlignJustifyIcon size={14} /> },
  { key: 'normal', label: 'Normal view', renderIcon: () => <LayoutGridIcon size={14} /> },
  { key: 'expanded', label: 'Expanded view', renderIcon: () => <Rows3Icon size={14} /> }
]

export const ViewDensityToggle: React.FC<ViewDensityToggleProps> = ({ value, onChange }) => {
  const indicatorId = useId()
  const [hoveredKey, setHoveredKey] = useState<ViewDensity | null>(null)

  return (
    <div
      role="group"
      aria-label="View density"
      className="inline-flex items-center gap-0.5 rounded-lg border border-slate-800 bg-[#0b0e14] p-0.5 shrink-0"
    >
      {OPTIONS.map((opt) => {
        const isActive = value === opt.key
        return (
          <Tooltip key={opt.key} content={opt.label}>
            <IconHoverContext.Provider value={hoveredKey === opt.key}>
              <motion.button
                type="button"
                aria-label={opt.label}
                aria-pressed={isActive}
                onClick={() => onChange(opt.key)}
                onMouseEnter={() => setHoveredKey(opt.key)}
                onMouseLeave={() => setHoveredKey((prev) => (prev === opt.key ? null : prev))}
                whileTap={{ scale: 0.93 }}
                className={`relative inline-flex items-center justify-center px-2 py-1.5 rounded-md transition-colors cursor-pointer ${
                  isActive ? 'text-indigo-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId={`density-pill-${indicatorId}`}
                    transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                    className="absolute inset-0 rounded-md bg-indigo-500/20 border border-indigo-500/35"
                  />
                )}
                <span className="relative z-10 inline-flex">{opt.renderIcon()}</span>
              </motion.button>
            </IconHoverContext.Provider>
          </Tooltip>
        )
      })}
    </div>
  )
}
