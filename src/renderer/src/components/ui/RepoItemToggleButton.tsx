import React, { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { CheckIcon, PlusIcon, XIcon } from '../icons/AnimatedIcons'
import { IconButton, type IconButtonSize } from './MotionPrimitives'

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1]

export interface RepoItemToggleButtonProps {
  enabled: boolean
  addTooltip: string
  removeTooltip: string
  onClick: () => void
  size?: IconButtonSize
  iconSize?: number
}

export const RepoItemToggleButton: React.FC<RepoItemToggleButtonProps> = ({
  enabled,
  addTooltip,
  removeTooltip,
  onClick,
  size = 'sm',
  iconSize = 14
}) => {
  const [hovered, setHovered] = useState(false)

  useEffect(() => {
    setHovered(false)
  }, [enabled])

  if (!enabled) {
    return (
      <IconButton
        size={size}
        variant="primary"
        active={false}
        tooltip={addTooltip}
        onClick={onClick}
      >
        <PlusIcon size={iconSize} />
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
      onClick={onClick}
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
