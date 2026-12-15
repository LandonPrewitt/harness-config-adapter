import React from 'react'
import { AlignJustify, LayoutGrid, Rows3 } from 'lucide-react'

export type ViewDensity = 'compact' | 'normal' | 'expanded'

interface ViewDensityToggleProps {
  value: ViewDensity
  onChange: (next: ViewDensity) => void
}

const OPTIONS: Array<{ key: ViewDensity; label: string; icon: React.ReactNode }> = [
  { key: 'compact', label: 'Compact', icon: <AlignJustify className="w-3.5 h-3.5" /> },
  { key: 'normal', label: 'Normal', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
  { key: 'expanded', label: 'Expanded', icon: <Rows3 className="w-3.5 h-3.5" /> }
]

export const ViewDensityToggle: React.FC<ViewDensityToggleProps> = ({ value, onChange }) => {
  return (
    <div
      role="group"
      aria-label="View density"
      className="inline-flex items-center rounded-lg border border-slate-800 bg-[#0b0e14] p-0.5"
    >
      {OPTIONS.map((opt) => (
        <button
          key={opt.key}
          type="button"
          onClick={() => onChange(opt.key)}
          title={`${opt.label} view`}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
            value === opt.key
              ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-500/30'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          {opt.icon}
          <span className="hidden sm:inline">{opt.label}</span>
        </button>
      ))}
    </div>
  )
}
