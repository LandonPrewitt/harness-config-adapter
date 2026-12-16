import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right'

export interface TooltipProps {
  content?: React.ReactNode
  side?: TooltipSide
  delayMs?: number
  className?: string
  children: React.ReactNode
}

interface Coords {
  top: number
  left: number
  resolvedSide: TooltipSide
}

const GAP = 8
const VIEWPORT_PADDING = 8

function computePosition(
  triggerRect: DOMRect,
  tipRect: DOMRect,
  preferredSide: TooltipSide
): Coords {
  const vw = window.innerWidth
  const vh = window.innerHeight

  let side = preferredSide
  if (side === 'top' && triggerRect.top - tipRect.height - GAP < VIEWPORT_PADDING) {
    side = 'bottom'
  } else if (side === 'bottom' && triggerRect.bottom + tipRect.height + GAP > vh - VIEWPORT_PADDING) {
    side = 'top'
  } else if (side === 'left' && triggerRect.left - tipRect.width - GAP < VIEWPORT_PADDING) {
    side = 'right'
  } else if (side === 'right' && triggerRect.right + tipRect.width + GAP > vw - VIEWPORT_PADDING) {
    side = 'left'
  }

  let top = 0
  let left = 0

  if (side === 'top') {
    top = triggerRect.top - tipRect.height - GAP
    left = triggerRect.left + triggerRect.width / 2 - tipRect.width / 2
  } else if (side === 'bottom') {
    top = triggerRect.bottom + GAP
    left = triggerRect.left + triggerRect.width / 2 - tipRect.width / 2
  } else if (side === 'left') {
    top = triggerRect.top + triggerRect.height / 2 - tipRect.height / 2
    left = triggerRect.left - tipRect.width - GAP
  } else {
    top = triggerRect.top + triggerRect.height / 2 - tipRect.height / 2
    left = triggerRect.right + GAP
  }

  left = Math.max(VIEWPORT_PADDING, Math.min(left, vw - tipRect.width - VIEWPORT_PADDING))
  top = Math.max(VIEWPORT_PADDING, Math.min(top, vh - tipRect.height - VIEWPORT_PADDING))

  return { top, left, resolvedSide: side }
}

function getMotionOffset(side: TooltipSide): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: 0, y: 4 }
    case 'bottom':
      return { x: 0, y: -4 }
    case 'left':
      return { x: 4, y: 0 }
    case 'right':
      return { x: -4, y: 0 }
  }
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  side = 'top',
  delayMs = 220,
  className = '',
  children
}) => {
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<Coords | null>(null)
  const triggerRef = useRef<HTMLSpanElement | null>(null)
  const tipRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<number | null>(null)

  const hasContent = content !== undefined && content !== null && content !== ''

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const show = useCallback(() => {
    if (!hasContent) return
    clearTimer()
    if (delayMs <= 0) {
      setOpen(true)
    } else {
      timerRef.current = window.setTimeout(() => {
        setOpen(true)
      }, delayMs)
    }
  }, [hasContent, delayMs, clearTimer])

  const hide = useCallback(() => {
    clearTimer()
    setOpen(false)
  }, [clearTimer])

  useEffect(() => {
    return () => clearTimer()
  }, [clearTimer])

  useEffect(() => {
    if (!open) return
    const handleDismiss = (): void => setOpen(false)
    const handleKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('scroll', handleDismiss, true)
    window.addEventListener('resize', handleDismiss)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('scroll', handleDismiss, true)
      window.removeEventListener('resize', handleDismiss)
      window.removeEventListener('keydown', handleKey)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !tipRef.current) return
    const triggerRect = triggerRef.current.getBoundingClientRect()
    const tipRect = tipRef.current.getBoundingClientRect()
    setCoords(computePosition(triggerRect, tipRect, side))
  }, [open, side, content])

  if (!hasContent) {
    return <>{children}</>
  }

  const offset = getMotionOffset(coords?.resolvedSide ?? side)

  return (
    <>
      <span
        ref={triggerRef}
        onMouseEnter={show}
        onMouseLeave={hide}
        onMouseDown={hide}
        onFocus={show}
        onBlur={hide}
        className={`inline-flex items-center ${className}`}
      >
        {children}
      </span>
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={tipRef}
                role="tooltip"
                initial={{ opacity: 0, scale: 0.94, x: offset.x, y: offset.y }}
                animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, x: offset.x * 0.5, y: offset.y * 0.5 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  top: coords ? coords.top : -9999,
                  left: coords ? coords.left : -9999,
                  zIndex: 9999
                }}
                className="pointer-events-none select-none max-w-xs rounded-lg bg-slate-900/95 border border-slate-700/80 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-slate-100 shadow-xl backdrop-blur-md"
              >
                {content}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  )
}
