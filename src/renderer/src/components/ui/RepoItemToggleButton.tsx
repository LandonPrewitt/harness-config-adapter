import React, { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { motion } from 'motion/react'
import { CheckIcon, PlusIcon, XIcon } from '../icons/AnimatedIcons'
import { IconButton, type IconButtonSize } from './MotionPrimitives'

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1]

export type RepoItemPendingAction = 'adding' | 'removing'

export interface RepoItemToggleButtonProps {
  enabled: boolean
  addTooltip: string
  removeTooltip: string
  addingTooltip?: string
  removingTooltip?: string
  loading?: boolean
  onClick: () => void | Promise<void>
  size?: IconButtonSize
  iconSize?: number
}

export const RepoItemToggleButton: React.FC<RepoItemToggleButtonProps> = ({
  enabled,
  addTooltip,
  removeTooltip,
  addingTooltip = 'Adding…',
  removingTooltip = 'Removing…',
  loading = false,
  onClick,
  size = 'sm',
  iconSize = 14
}) => {
  const [hovered, setHovered] = useState(false)
  const [pendingAction, setPendingAction] = useState<RepoItemPendingAction | null>(null)
  const pendingRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    setHovered(false)
  }, [enabled])

  const effectivePending: RepoItemPendingAction | null =
    pendingAction ?? (loading ? (enabled ? 'removing' : 'adding') : null)
  const isBusy = effectivePending !== null

  const handleClick = (): void => {
    if (pendingRef.current || loading) return
    const action: RepoItemPendingAction = enabled ? 'removing' : 'adding'
    pendingRef.current = true
    setHovered(false)
    setPendingAction(action)
    void (async () => {
      try {
        await onClick()
      } finally {
        pendingRef.current = false
        if (mountedRef.current) {
          setPendingAction(null)
        }
      }
    })()
  }

  if (isBusy) {
    const isRemoving = effectivePending === 'removing'
    const tooltip = isRemoving ? removingTooltip : addingTooltip
    return (
      <IconButton
        size={size}
        variant={isRemoving ? 'danger' : 'primary'}
        active={false}
        disabled
        aria-busy="true"
        data-pending-action={effectivePending}
        tooltip={tooltip}
        className={`duration-200 disabled:opacity-100 disabled:cursor-wait ${
          isRemoving
            ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
            : 'border-indigo-400/50 bg-indigo-500/25 text-indigo-200'
        }`}
      >
        <motion.span
          key={effectivePending}
          initial={{ opacity: 0, scale: 0.7 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.16, ease: EASE_OUT }}
          className="inline-flex items-center justify-center"
          style={{ width: iconSize, height: iconSize }}
        >
          <Loader2 size={iconSize} className="animate-spin" aria-hidden="true" />
        </motion.span>
      </IconButton>
    )
  }

  if (!enabled) {
    return (
      <IconButton
        size={size}
        variant="primary"
        active={false}
        tooltip={addTooltip}
        onClick={handleClick}
      >
        <motion.span
          key="add"
          initial={{ opacity: 0, scale: 0.75 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.16, ease: EASE_OUT }}
          className="inline-flex items-center justify-center"
          style={{ width: iconSize, height: iconSize }}
        >
          <PlusIcon size={iconSize} />
        </motion.span>
      </IconButton>
    )
  }

  return (
    <IconButton
      size={size}
      variant={hovered ? 'danger' : 'success'}
      active
      tooltip={removeTooltip}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      onClick={handleClick}
      className={`duration-200 ${
        hovered ? 'border-rose-500/40 bg-rose-500/15 text-rose-300' : ''
      }`}
    >
      <span
        className="relative inline-flex items-center justify-center"
        style={{ width: iconSize, height: iconSize }}
      >
        <motion.span
          initial={false}
          animate={{
            opacity: hovered ? 0 : 1,
            scale: hovered ? 0.65 : 1,
            rotate: hovered ? 45 : 0
          }}
          transition={{ duration: 0.16, ease: EASE_OUT }}
          className="absolute inset-0 inline-flex items-center justify-center"
          aria-hidden={hovered}
        >
          <CheckIcon size={iconSize} />
        </motion.span>
        <motion.span
          initial={false}
          animate={{
            opacity: hovered ? 1 : 0,
            scale: hovered ? 1 : 0.65,
            rotate: hovered ? 0 : -45
          }}
          transition={{ duration: 0.16, ease: EASE_OUT }}
          className="absolute inset-0 inline-flex items-center justify-center"
          aria-hidden={!hovered}
        >
          <XIcon size={iconSize} />
        </motion.span>
      </span>
    </IconButton>
  )
}
