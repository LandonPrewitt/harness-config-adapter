import React from 'react'
import { AlertTriangle } from 'lucide-react'
import type { HarnessVersionInfo } from '@shared/ipc'
import { Tooltip } from './ui'

export interface HarnessVersionBadgeProps {
  versionInfo?: HarnessVersionInfo
  prefix?: string
  compact?: boolean
  className?: string
}

export const HarnessVersionBadge: React.FC<HarnessVersionBadgeProps> = ({
  versionInfo,
  prefix,
  compact = false,
  className = ''
}) => {
  if (!versionInfo?.installedVersion) return null

  const { installedVersion, supportedRange, status, message } = versionInfo
  const versionText = `v${installedVersion}`
  const isSevere = status === 'much-older' || status === 'much-newer'

  let pillClasses = 'bg-slate-800/85 text-slate-300 border-slate-700/70'
  let suffix: string | null = null
  let tooltipText = message ?? versionText

  switch (status) {
    case 'supported':
      pillClasses = 'bg-emerald-500/10 text-emerald-300/90 border-emerald-500/20'
      tooltipText = supportedRange
        ? `${versionText} · Supported (${supportedRange})`
        : `${versionText} · Supported`
      break
    case 'older':
      pillClasses = 'bg-amber-500/10 text-amber-300 border-amber-500/25'
      suffix = 'older'
      tooltipText =
        message ??
        `${versionText} is older than supported${supportedRange ? ` (${supportedRange})` : ''}`
      break
    case 'newer':
      pillClasses = 'bg-sky-500/10 text-sky-300 border-sky-500/25'
      suffix = 'newer'
      tooltipText =
        message ??
        `${versionText} is newer than supported${supportedRange ? ` (${supportedRange})` : ''}`
      break
    case 'much-older':
      pillClasses = 'bg-rose-500/12 text-rose-300 border-rose-500/30'
      suffix = 'older'
      tooltipText =
        message ??
        `${versionText} is much older than supported${supportedRange ? ` (${supportedRange})` : ''} and may have incompatibilities.`
      break
    case 'much-newer':
      pillClasses = 'bg-rose-500/12 text-rose-300 border-rose-500/30'
      suffix = 'newer'
      tooltipText =
        message ??
        `${versionText} is much newer than supported${supportedRange ? ` (${supportedRange})` : ''} and may have incompatibilities.`
      break
    default:
      pillClasses = 'bg-slate-800/80 text-slate-400 border-slate-700/60'
      tooltipText = supportedRange ? `${versionText} (${supportedRange})` : versionText
      break
  }

  const fullTooltip = prefix ? `${prefix}: ${tooltipText}` : tooltipText

  return (
    <Tooltip content={fullTooltip}>
      <span
        className={`inline-flex items-center gap-1 font-mono text-[10px] font-medium rounded-full border whitespace-nowrap shrink-0 tabular-nums transition-colors ${
          compact ? 'px-1.5 py-0.5' : 'px-1.5 py-0.5'
        } ${pillClasses} ${className}`}
      >
        {isSevere && (
          <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
        )}
        {prefix && <span className="font-sans opacity-80">{prefix}</span>}
        <span>{versionText}</span>
        {suffix && <span className="font-sans opacity-85">· {suffix}</span>}
      </span>
    </Tooltip>
  )
}
