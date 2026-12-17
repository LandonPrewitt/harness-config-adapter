import React from 'react'
import { Info, Package } from 'lucide-react'
import { EyeOffIcon } from '../icons/AnimatedIcons'
import { IconButton } from './MotionPrimitives'
import { Tooltip } from './Tooltip'

export interface BuiltInAssetBadgeProps {
  harnessName: string
  reason?: string
}

export const BuiltInAssetBadge: React.FC<BuiltInAssetBadgeProps> = ({ harnessName, reason }) => {
  const headline = reason || `Prepackaged with ${harnessName}`
  return (
    <Tooltip
      content={
        <div className="space-y-0.5 text-left">
          <div className="font-semibold text-sky-200">{headline}</div>
          <div className="text-[11px] text-slate-300">
            Keep in this harness — hide/ignore instead of centralizing.
          </div>
        </div>
      }
    >
      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border border-sky-500/30 bg-sky-500/10 text-sky-300 shrink-0">
        <Package size={11} className="shrink-0" />
        Built-in
      </span>
    </Tooltip>
  )
}

export interface BuiltInAssetNoticeProps {
  harnessName: string
  reason?: string
}

export const BuiltInAssetNotice: React.FC<BuiltInAssetNoticeProps> = ({ harnessName, reason }) => {
  const label = reason || `Prepackaged with ${harnessName}`
  return (
    <div className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/20 bg-sky-500/10 px-2.5 py-1 text-[11px] text-sky-200/90 max-w-full">
      <Info size={12} className="text-sky-400 shrink-0" />
      <span className="truncate">
        {label} — recommended to hide instead of centralizing.
      </span>
    </div>
  )
}

export interface HideAllBuiltInButtonProps {
  count: number
  busy?: boolean
  onClick: () => void
}

export const HideAllBuiltInButton: React.FC<HideAllBuiltInButtonProps> = ({
  count,
  busy = false,
  onClick
}) => {
  if (count < 2) return null
  return (
    <IconButton
      size="sm"
      variant="info"
      disabled={busy}
      tooltip={busy ? 'Hiding built-in items…' : `Hide all ${count} built-in items`}
      aria-label={`Hide all ${count} built-in items`}
      onClick={onClick}
      className="gap-1.5 px-2 border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 hover:border-sky-400/40"
    >
      <EyeOffIcon size={14} />
      <span className="text-[11px] font-mono font-medium">{count}</span>
    </IconButton>
  )
}
