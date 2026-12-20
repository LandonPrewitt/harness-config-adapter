import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, type HTMLMotionProps } from 'motion/react'
import { IconHoverContext } from '../icons/AnimatedIcons'
import { Tooltip, type TooltipSide } from './Tooltip'

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1]

export interface AnimatedModalProps {
  open: boolean
  onClose?: () => void
  children: React.ReactNode
  maxWidthClass?: string
  panelClassName?: string
  backdropClassName?: string
  closeOnBackdropClick?: boolean
  closeOnEscape?: boolean
  ariaLabel?: string
}

export const AnimatedModal: React.FC<AnimatedModalProps> = ({
  open,
  onClose,
  children,
  maxWidthClass = 'max-w-2xl',
  panelClassName = '',
  backdropClassName = '',
  closeOnBackdropClick = true,
  closeOnEscape = true,
  ariaLabel
}) => {
  useEffect(() => {
    if (!open || !closeOnEscape || !onClose) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, closeOnEscape, onClose])

  if (typeof document === 'undefined') return null

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          onMouseDown={(e) => {
            if (closeOnBackdropClick && onClose && e.target === e.currentTarget) {
              onClose()
            }
          }}
          className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 pr-[calc(1rem+var(--dialog-side-room,0px))] transition-[padding] duration-200 ${backdropClassName}`}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.9 }}
            className={`w-full ${maxWidthClass} ${panelClassName}`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )
}

export interface CollapsibleProps {
  open: boolean
  children: React.ReactNode | (() => React.ReactNode)
  className?: string
}

const COLLAPSIBLE_OPEN = { height: 'auto', opacity: 1 }
const COLLAPSIBLE_CLOSED = { height: 0, opacity: 0 }

export const Collapsible: React.FC<CollapsibleProps> = ({ open, children, className = '' }) => {
  const [settledClosed, setSettledClosed] = useState(!open)

  if (open && settledClosed) {
    setSettledClosed(false)
  }

  const hideContent = !open && settledClosed

  return (
    <motion.div
      initial={false}
      animate={open ? COLLAPSIBLE_OPEN : COLLAPSIBLE_CLOSED}
      transition={{ duration: 0.24, ease: EASE_OUT }}
      onAnimationComplete={(definition) => {
        if (!open && definition === COLLAPSIBLE_CLOSED) {
          setSettledClosed(true)
        }
      }}
      aria-hidden={!open}
      className={`overflow-hidden ${open ? '' : 'pointer-events-none'} ${className}`}
    >
      {/* Hide settled closed children from layout so native drag snapshots never capture collapsed panels */}
      <div className={hideContent ? 'hidden' : undefined}>
        {typeof children === 'function' ? (hideContent ? null : children()) : children}
      </div>
    </motion.div>
  )
}

export interface FadeSlideProps {
  children: React.ReactNode
  className?: string
  direction?: 'up' | 'down' | 'left' | 'right' | 'none'
  distance?: number
  duration?: number
}

export const FadeSlide: React.FC<FadeSlideProps> = ({
  children,
  className = '',
  direction = 'up',
  distance = 8,
  duration = 0.14
}) => {
  const initialOffset =
    direction === 'up'
      ? { x: 0, y: distance }
      : direction === 'down'
        ? { x: 0, y: -distance }
        : direction === 'left'
          ? { x: distance, y: 0 }
          : direction === 'right'
            ? { x: -distance, y: 0 }
            : { x: 0, y: 0 }

  return (
    <motion.div
      initial={{ opacity: 0, ...initialOffset }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      exit={{ opacity: 0, x: initialOffset.x * 0.6, y: initialOffset.y * 0.6 }}
      transition={{ duration, ease: EASE_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  )
}

/** A button with text whose icons animate while any part of it is hovered. */
export const HoverActionButton = React.forwardRef<HTMLButtonElement, HTMLMotionProps<'button'>>(
  ({ disabled, ...rest }, ref) => {
    const [hovered, setHovered] = useState(false)
    return (
      <IconHoverContext.Provider value={hovered && !disabled}>
        <motion.button
          ref={ref}
          type="button"
          disabled={disabled}
          whileHover={disabled ? undefined : { scale: 1.02 }}
          whileTap={disabled ? undefined : { scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 460, damping: 28 }}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          {...rest}
        />
      </IconHoverContext.Provider>
    )
  }
)

HoverActionButton.displayName = 'HoverActionButton'

export type IconButtonVariant =
  | 'ghost'
  | 'subtle'
  | 'primary'
  | 'danger'
  | 'success'
  | 'warning'
  | 'info'
export type IconButtonSize = 'xs' | 'sm' | 'md'

export interface IconButtonProps
  extends Omit<HTMLMotionProps<'button'>, 'title' | 'children'> {
  tooltip?: React.ReactNode
  tooltipSide?: TooltipSide
  variant?: IconButtonVariant
  size?: IconButtonSize
  active?: boolean
  children: React.ReactNode
}

const VARIANT_CLASSES: Record<IconButtonVariant, { idle: string; active: string }> = {
  ghost: {
    idle: 'border-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-800/80',
    active: 'border-indigo-500/35 bg-indigo-500/20 text-indigo-200'
  },
  subtle: {
    idle: 'border-slate-800 bg-slate-800/70 text-slate-300 hover:text-white hover:bg-slate-700/80 hover:border-slate-700',
    active: 'border-indigo-500/40 bg-indigo-500/20 text-indigo-200'
  },
  primary: {
    idle: 'border-indigo-500/35 bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/30 hover:text-white',
    active: 'border-indigo-400/60 bg-indigo-500 text-white'
  },
  danger: {
    idle: 'border-transparent text-slate-400 hover:text-rose-300 hover:bg-rose-500/15',
    active: 'border-rose-500/40 bg-rose-500/20 text-rose-200'
  },
  success: {
    idle: 'border-transparent text-emerald-300 hover:text-emerald-200 hover:bg-emerald-500/15',
    active: 'border-emerald-500/40 bg-emerald-500/20 text-emerald-200'
  },
  warning: {
    idle: 'border-transparent text-amber-300 hover:text-amber-200 hover:bg-amber-500/15',
    active: 'border-amber-500/40 bg-amber-500/20 text-amber-200'
  },
  info: {
    idle: 'border-transparent text-sky-300/80 hover:text-sky-200 hover:bg-sky-500/15',
    active: 'border-sky-500/40 bg-sky-500/20 text-sky-200'
  }
}

const SIZE_CLASSES: Record<IconButtonSize, string> = {
  xs: 'p-1 rounded-md',
  sm: 'p-1.5 rounded-lg',
  md: 'p-2 rounded-lg'
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      tooltip,
      tooltipSide = 'top',
      variant = 'ghost',
      size = 'sm',
      active = false,
      disabled,
      className = '',
      type = 'button',
      onMouseEnter,
      onMouseLeave,
      children,
      ...rest
    },
    ref
  ) => {
    const [hovered, setHovered] = useState(false)
    const palette = VARIANT_CLASSES[variant]
    const inferredLabel =
      rest['aria-label'] ?? (typeof tooltip === 'string' ? tooltip : undefined)

    const button = (
      <IconHoverContext.Provider value={hovered && !disabled}>
        <motion.button
          ref={ref}
          type={type}
          disabled={disabled}
          aria-label={inferredLabel}
          whileHover={disabled ? undefined : { scale: 1.05 }}
          whileTap={disabled ? undefined : { scale: 0.93 }}
          transition={{ type: 'spring', stiffness: 460, damping: 26 }}
          onMouseEnter={(e) => {
            setHovered(true)
            onMouseEnter?.(e)
          }}
          onMouseLeave={(e) => {
            setHovered(false)
            onMouseLeave?.(e)
          }}
          className={`inline-flex items-center justify-center border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${SIZE_CLASSES[size]} ${
            active ? palette.active : palette.idle
          } ${className}`}
          {...rest}
        >
          {children}
        </motion.button>
      </IconHoverContext.Provider>
    )

    if (!tooltip) return button
    return (
      <Tooltip content={tooltip} side={tooltipSide}>
        {button}
      </Tooltip>
    )
  }
)

IconButton.displayName = 'IconButton'
