import React from 'react'
import { motion } from 'motion/react'
import type { ViewDensity } from '@shared/ipc'
import { InlineSyncIndicator } from './InlineSyncIndicator'
import { Collapsible } from './MotionPrimitives'
import { Tooltip } from './Tooltip'

export interface TabularColumn {
  key: string
  label: string
  width: string
  align?: 'left' | 'right'
}

export function getTabularGridTemplate(columns: readonly TabularColumn[]): string {
  return columns.map((col) => col.width).join(' ')
}

export function tabularSubTabClass(active: boolean): string {
  return `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer border ${
    active
      ? 'bg-indigo-500/[0.18] text-indigo-300 border-indigo-500/30'
      : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border-transparent'
  }`
}

export function configRowIconClass(enabled: boolean): string {
  return `shrink-0 transition-[color,filter] duration-200 ${
    enabled
      ? 'text-purple-400 drop-shadow-[0_0_5px_rgba(192,132,252,0.6)]'
      : 'text-neutral-400'
  }`
}

export interface TabularHeaderBarProps {
  title: string
  leftExtra?: React.ReactNode
  controls?: React.ReactNode
  actions?: React.ReactNode
}

export const TabularHeaderBar: React.FC<TabularHeaderBarProps> = ({
  title,
  leftExtra,
  controls,
  actions
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-white/[0.08]">
    <div className="flex flex-wrap items-center gap-2 min-w-0">
      <h1 className="text-[17px] font-semibold text-white tracking-[-0.01em]">{title}</h1>
      {leftExtra}
    </div>
    <div className="flex flex-wrap items-center gap-1.5">
      {controls}
      {controls && actions && (
        <div className="h-[18px] w-px bg-white/[0.12] mx-0.5 shrink-0" aria-hidden="true" />
      )}
      {actions}
    </div>
  </div>
)

export interface TabularRowProps {
  gridTemplate: string
  dragProps?: React.HTMLAttributes<HTMLElement>
  enabled: boolean
  expanded?: boolean
  density: ViewDensity
  interactive?: boolean
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void
  children: React.ReactNode
  expandedContent?: React.ReactNode | (() => React.ReactNode)
}

const ROW_DENSITY_CLASS: Record<ViewDensity, string> = {
  compact: 'min-h-[34px] py-1',
  normal: 'min-h-[44px] py-1.5',
  expanded: 'min-h-[52px] py-2.5'
}

export const TabularRow: React.FC<TabularRowProps> = ({
  gridTemplate,
  dragProps,
  enabled,
  expanded = false,
  density,
  interactive = false,
  onClick,
  children,
  expandedContent
}) => (
  <div className="border-b border-white/[0.045] last:border-b-0">
    <div
      {...dragProps}
      onClick={onClick ?? dragProps?.onClick}
      style={{ ...dragProps?.style, gridTemplateColumns: gridTemplate }}
      className={`group/row grid items-center gap-2 px-3 transition-colors ${ROW_DENSITY_CLASS[density]} ${
        expanded ? 'bg-indigo-500/[0.07]' : 'hover:bg-white/[0.03]'
      } ${enabled ? '' : 'opacity-55 hover:opacity-85'} ${interactive ? 'cursor-pointer' : ''}`}
    >
      {children}
    </div>
    {expandedContent && <Collapsible open={expanded}>{expandedContent}</Collapsible>}
  </div>
)

export interface TabularActionsProps {
  softShow?: boolean
  style?: React.CSSProperties
  children: React.ReactNode
}

export const TabularActions: React.FC<TabularActionsProps> = ({
  softShow = false,
  style,
  children
}) => (
  <div
    style={style}
    onClick={(e) => e.stopPropagation()}
    className={`flex items-center justify-end gap-0.5 transition-all duration-150 ${
      softShow ? 'opacity-60 translate-x-0' : 'opacity-0 translate-x-1'
    } group-hover/row:opacity-100 group-hover/row:translate-x-0 focus-within:opacity-100 focus-within:translate-x-0 [&:has([aria-expanded="true"])]:opacity-100 [&:has([aria-expanded="true"])]:translate-x-0`}
  >
    {children}
  </div>
)

export interface TabularActiveCellProps {
  checked: boolean
  syncing?: boolean
  tooltip: string
  ariaLabel?: string
  onToggle: () => void
}

export const TabularActiveCell: React.FC<TabularActiveCellProps> = ({
  checked,
  syncing,
  tooltip,
  ariaLabel,
  onToggle
}) => (
  <div
    onClick={(e) => e.stopPropagation()}
    className="flex items-center justify-end gap-1"
  >
    <InlineSyncIndicator syncing={syncing} />
    <Tooltip content={tooltip}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        onClick={onToggle}
        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
          checked ? 'bg-[#5b5fe6]' : 'bg-[#272e3f]'
        }`}
      >
        <motion.span
          initial={false}
          animate={{ x: checked ? 14 : 2 }}
          transition={{ type: 'spring', stiffness: 500, damping: 32 }}
          className={`inline-block h-3 w-3 rounded-full shadow-sm ${
            checked ? 'bg-white' : 'bg-slate-300'
          }`}
        />
      </button>
    </Tooltip>
  </div>
)

export interface TabularOriginCellProps {
  enabled: boolean
  origin: 'local' | 'repo'
  repoSlug?: string
}

export const TabularOriginCell: React.FC<TabularOriginCellProps> = ({
  enabled,
  origin,
  repoSlug
}) => {
  if (!enabled) {
    return (
      <div className="min-w-0 overflow-hidden">
        <span className="font-mono text-[10.5px] text-slate-600 truncate block">disabled</span>
      </div>
    )
  }
  if (origin === 'repo' && repoSlug) {
    return (
      <div className="min-w-0 overflow-hidden">
        <Tooltip content={`repo: ${repoSlug}`} className="max-w-full min-w-0">
          <span className="inline-flex items-center gap-1 max-w-full min-w-0 overflow-hidden font-mono text-[10.5px] text-sky-300/90">
            <svg
              width="10"
              height="10"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              className="shrink-0"
              aria-hidden="true"
            >
              <circle cx="4" cy="3" r="2" />
              <circle cx="12" cy="5" r="2" />
              <path d="M4 5v9M12 7c0 3.5-3 5.5-8 5.5" />
            </svg>
            <span className="min-w-0 truncate">{repoSlug}</span>
          </span>
        </Tooltip>
      </div>
    )
  }
  return (
    <div className="min-w-0 overflow-hidden">
      <span className="font-mono text-[10.5px] text-slate-400 truncate block">local</span>
    </div>
  )
}
