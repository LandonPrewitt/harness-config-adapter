import React, { createContext, useContext, useState } from 'react'
import { motion, type Transition } from 'motion/react'

export const IconHoverContext = createContext<boolean>(false)

export function useIconHover(): boolean {
  return useContext(IconHoverContext)
}

export interface AnimatedIconProps {
  size?: number
  className?: string
  animate?: boolean
  strokeWidth?: number
}

const SPRING: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 22
}

const SMOOTH: Transition = {
  duration: 0.28,
  ease: [0.22, 1, 0.36, 1]
}

function useActiveState(animate?: boolean): {
  isActive: boolean
  handlers: { onMouseEnter: () => void; onMouseLeave: () => void }
} {
  const parentHovered = useIconHover()
  const [selfHovered, setSelfHovered] = useState(false)
  return {
    isActive: Boolean(animate) || parentHovered || selfHovered,
    handlers: {
      onMouseEnter: () => setSelfHovered(true),
      onMouseLeave: () => setSelfHovered(false)
    }
  }
}

interface BaseSvgProps {
  size?: number
  className?: string
  strokeWidth?: number
  handlers: { onMouseEnter: () => void; onMouseLeave: () => void }
  children: React.ReactNode
}

const IconSvg: React.FC<BaseSvgProps> = ({
  size = 16,
  className = '',
  strokeWidth = 2,
  handlers,
  children
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={`shrink-0 overflow-visible ${className}`}
    aria-hidden="true"
    {...handlers}
  >
    {children}
  </svg>
)

export const RefreshCwIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={animate ? { rotate: 360 } : { rotate: isActive ? 180 : 0 }}
        transition={
          animate
            ? { duration: 0.9, repeat: Infinity, ease: 'linear' }
            : { type: 'spring', stiffness: 260, damping: 20 }
        }
      >
        <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
        <path d="M21 3v5h-5" />
        <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
        <path d="M8 16H3v5" />
      </motion.g>
    </IconSvg>
  )
}

export const SettingsIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ rotate: isActive ? 90 : 0 }}
        transition={SPRING}
      >
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
        <circle cx="12" cy="12" r="3" />
      </motion.g>
    </IconSvg>
  )
}

export const FolderOpenIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
      <motion.path
        d="M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4"
        style={{ transformBox: 'view-box', transformOrigin: '4px 20px' }}
        animate={{ skewX: isActive ? -6 : 0, scaleY: isActive ? 0.94 : 1 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}

export const FolderInputIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1" />
      <motion.g animate={{ x: isActive ? 2.5 : 0 }} transition={SPRING}>
        <path d="M2 13h10" />
        <path d="m9 16 3-3-3-3" />
      </motion.g>
    </IconSvg>
  )
}

export const FolderPlusIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 13px' }}
        animate={{ rotate: isActive ? 90 : 0, scale: isActive ? 1.15 : 1 }}
        transition={SPRING}
      >
        <path d="M12 10v6" />
        <path d="M9 13h6" />
      </motion.g>
    </IconSvg>
  )
}

export const FolderIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path
        d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ y: isActive ? -1 : 0, scale: isActive ? 1.05 : 1 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}

export const PlusIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ rotate: isActive ? 90 : 0, scale: isActive ? 1.08 : 1 }}
        transition={SPRING}
      >
        <path d="M5 12h14" />
        <path d="M12 5v14" />
      </motion.g>
    </IconSvg>
  )
}

export const TrashIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '6px 6px' }}
        animate={{ rotate: isActive ? -14 : 0, y: isActive ? -1.2 : 0 }}
        transition={SPRING}
      >
        <path d="M3 6h18" />
        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      </motion.g>
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <line x1="10" x2="10" y1="11" y2="17" />
      <line x1="14" x2="14" y1="11" y2="17" />
    </IconSvg>
  )
}

export const PencilIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '4px 20px' }}
        animate={{ rotate: isActive ? [0, -10, 6, 0] : 0 }}
        transition={{ duration: 0.4, ease: 'easeInOut' }}
      >
        <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
        <path d="m15 5 4 4" />
      </motion.g>
    </IconSvg>
  )
}

export const CheckIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path
        d="M20 6 9 17l-5-5"
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ scale: isActive ? [0.92, 1.15, 1] : 1 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      />
    </IconSvg>
  )
}

export const XIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path
        d="M18 6 6 18"
        initial={false}
        animate={{
          pathLength: isActive ? [1, 0, 1] : 1,
          opacity: isActive ? [1, 0.35, 1] : 1
        }}
        transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      />
      <motion.path
        d="m6 6 12 12"
        initial={false}
        animate={{
          pathLength: isActive ? [1, 0, 1] : 1,
          opacity: isActive ? [1, 0.35, 1] : 1
        }}
        transition={{ duration: 0.42, delay: isActive ? 0.1 : 0, ease: [0.22, 1, 0.36, 1] }}
      />
    </IconSvg>
  )
}

export const CopyIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.rect
        width="14"
        height="14"
        x="8"
        y="8"
        rx="2"
        ry="2"
        animate={{ x: isActive ? 1.2 : 0, y: isActive ? 1.2 : 0 }}
        transition={SPRING}
      />
      <motion.path
        d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"
        animate={{ x: isActive ? -1.2 : 0, y: isActive ? -1.2 : 0 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}

export const ClipboardPasteIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M15 2H9a1 1 0 0 0-1 1v2c0 .6.4 1 1 1h6c.6 0 1-.4 1-1V3c0-.6-.4-1-1-1Z" />
      <path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2" />
      <path d="M16 4h2a2 2 0 0 1 2 2v2" />
      <motion.g animate={{ x: isActive ? 2 : 0 }} transition={SPRING}>
        <path d="M11 14h10" />
        <path d="m17 10 4 4-4 4" />
      </motion.g>
    </IconSvg>
  )
}

export const ChevronDownIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path d="m6 9 6 6 6-6" animate={{ y: isActive ? 2 : 0 }} transition={SPRING} />
    </IconSvg>
  )
}

export const ChevronRightIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path d="m9 18 6-6-6-6" animate={{ x: isActive ? 2 : 0 }} transition={SPRING} />
    </IconSvg>
  )
}

export const ChevronsUpDownIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path d="m7 9 5-5 5 5" animate={{ y: isActive ? -1.8 : 0 }} transition={SPRING} />
      <motion.path d="m7 15 5 5 5-5" animate={{ y: isActive ? 1.8 : 0 }} transition={SPRING} />
    </IconSvg>
  )
}

export const ChevronsDownUpIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path d="m7 4 5 5 5-5" animate={{ y: isActive ? 1.8 : 0 }} transition={SPRING} />
      <motion.path d="m7 20 5-5 5 5" animate={{ y: isActive ? -1.8 : 0 }} transition={SPRING} />
    </IconSvg>
  )
}

export const EyeIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
      <motion.circle
        cx="12"
        cy="12"
        r="3"
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ scale: isActive ? [1, 0.7, 1.15, 1] : 1 }}
        transition={{ duration: 0.35 }}
      />
    </IconSvg>
  )
}

export const EyeOffIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
      <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
      <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
      <motion.path
        d="m2 2 20 20"
        animate={{ x: isActive ? [0, 1, -1, 0] : 0 }}
        transition={{ duration: 0.3 }}
      />
    </IconSvg>
  )
}

export const ArchiveRestoreIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <rect width="20" height="5" x="2" y="3" rx="1" />
      <path d="M4 8v11a2 2 0 0 0 2 2h2" />
      <path d="M20 8v11a2 2 0 0 1-2 2h-2" />
      <motion.g animate={{ y: isActive ? -2 : 0 }} transition={SPRING}>
        <path d="m9 15 3-3 3 3" />
        <path d="M12 12v9" />
      </motion.g>
    </IconSvg>
  )
}

export const ShieldOffIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ rotate: isActive ? [0, -6, 6, 0] : 0 }}
        transition={{ duration: 0.36 }}
      >
        <path d="m2 2 20 20" />
        <path d="M5 5a1 1 0 0 0-1 1v7c0 5 3.5 7.5 7.67 8.94a1 1 0 0 0 .67.01c2.35-.82 4.48-1.97 5.9-3.71" />
        <path d="M9.309 3.652A12.252 12.252 0 0 0 11.24 2.28a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1v7a9.784 9.784 0 0 1-.08 1.264" />
      </motion.g>
    </IconSvg>
  )
}

export const AlertTriangleIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 14px' }}
        animate={{ rotate: isActive ? [0, -6, 6, -3, 0] : 0 }}
        transition={{ duration: 0.42 }}
      >
        <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
        <path d="M12 9v4" />
        <path d="M12 17h.01" />
      </motion.g>
    </IconSvg>
  )
}

export const CheckCircleIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <circle cx="12" cy="12" r="10" />
      <motion.path
        d="m9 12 2 2 4-4"
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ scale: isActive ? [0.9, 1.18, 1] : 1 }}
        transition={SMOOTH}
      />
    </IconSvg>
  )
}

export const LayoutDashboardIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.rect
        width="7"
        height="9"
        x="3"
        y="3"
        rx="1"
        animate={{ y: isActive ? -0.8 : 0 }}
        transition={SPRING}
      />
      <motion.rect
        width="7"
        height="5"
        x="14"
        y="3"
        rx="1"
        animate={{ x: isActive ? 0.8 : 0 }}
        transition={SPRING}
      />
      <motion.rect
        width="7"
        height="9"
        x="14"
        y="12"
        rx="1"
        animate={{ y: isActive ? 0.8 : 0 }}
        transition={SPRING}
      />
      <motion.rect
        width="7"
        height="5"
        x="3"
        y="16"
        rx="1"
        animate={{ x: isActive ? -0.8 : 0 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}

export const CpuIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <rect width="16" height="16" x="4" y="4" rx="2" />
      <motion.rect
        width="6"
        height="6"
        x="9"
        y="9"
        rx="1"
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ scale: isActive ? 1.18 : 1 }}
        transition={SPRING}
      />
      <path d="M15 2v2" />
      <path d="M15 20v2" />
      <path d="M2 15h2" />
      <path d="M2 9h2" />
      <path d="M20 15h2" />
      <path d="M20 9h2" />
      <path d="M9 2v2" />
      <path d="M9 20v2" />
    </IconSvg>
  )
}

export const BookOpenIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M12 7v14" />
      <motion.path
        d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"
        style={{ transformBox: 'view-box', transformOrigin: '12px 14px' }}
        animate={{ scaleX: isActive ? 1.06 : 1, y: isActive ? -0.8 : 0 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}

export const FileTextIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <motion.path d="M10 9H8" animate={{ x: isActive ? 1 : 0 }} transition={SPRING} />
      <motion.path
        d="M16 13H8"
        animate={{ x: isActive ? 1 : 0 }}
        transition={{ ...SPRING, delay: 0.03 }}
      />
      <motion.path
        d="M16 17H8"
        animate={{ x: isActive ? 1 : 0 }}
        transition={{ ...SPRING, delay: 0.06 }}
      />
    </IconSvg>
  )
}

export const BotIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g animate={{ y: isActive ? -1.2 : 0 }} transition={SPRING}>
        <path d="M12 8V4H8" />
      </motion.g>
      <rect width="16" height="12" x="4" y="8" rx="2" />
      <path d="M2 14h2" />
      <path d="M20 14h2" />
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 14px' }}
        animate={{ scaleY: isActive ? [1, 0.3, 1] : 1 }}
        transition={{ duration: 0.3 }}
      >
        <path d="M15 13v2" />
        <path d="M9 13v2" />
      </motion.g>
    </IconSvg>
  )
}

export const PlugIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        animate={{ x: isActive ? 1.2 : 0, y: isActive ? -1.2 : 0 }}
        transition={SPRING}
      >
        <path d="M12 22v-5" />
        <path d="M9 8V2" />
        <path d="M15 8V2" />
        <path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
      </motion.g>
    </IconSvg>
  )
}

export const PuzzleIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path
        d="M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z"
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ rotate: isActive ? 10 : 0 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}

export const LayersIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path
        d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"
        animate={{ y: isActive ? -1.6 : 0 }}
        transition={SPRING}
      />
      <path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" />
      <motion.path
        d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"
        animate={{ y: isActive ? 1.6 : 0 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}

export const SearchIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '11px 11px' }}
        animate={{ scale: isActive ? 1.08 : 1, rotate: isActive ? -8 : 0 }}
        transition={SPRING}
      >
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </motion.g>
    </IconSvg>
  )
}

export const RotateCcwIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={animate ? { rotate: -360 } : { rotate: isActive ? -55 : 0 }}
        transition={
          animate ? { duration: 0.9, repeat: Infinity, ease: 'linear' } : SPRING
        }
      >
        <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <path d="M3 3v5h5" />
      </motion.g>
    </IconSvg>
  )
}

export const DownloadIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <motion.g animate={{ y: isActive ? 2 : 0 }} transition={SPRING}>
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" x2="12" y1="15" y2="3" />
      </motion.g>
    </IconSvg>
  )
}

export const UploadIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <motion.g animate={{ y: isActive ? -2 : 0 }} transition={SPRING}>
        <polyline points="7 8 12 3 17 8" />
        <line x1="12" x2="12" y1="15" y2="3" />
      </motion.g>
    </IconSvg>
  )
}

export const SparklesIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path
        d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ scale: isActive ? 1.08 : 1, rotate: isActive ? 10 : 0 }}
        transition={SPRING}
      />
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '20px 5px' }}
        animate={{ scale: isActive ? [1, 1.35, 1] : 1 }}
        transition={{ duration: 0.4 }}
      >
        <path d="M20 3v4" />
        <path d="M22 5h-4" />
      </motion.g>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '4px 18px' }}
        animate={{ scale: isActive ? [1, 1.35, 1] : 1 }}
        transition={{ duration: 0.4, delay: 0.08 }}
      >
        <path d="M4 17v2" />
        <path d="M5 18H3" />
      </motion.g>
    </IconSvg>
  )
}

export const ExternalLinkIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <motion.g animate={{ x: isActive ? 1.8 : 0, y: isActive ? -1.8 : 0 }} transition={SPRING}>
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" x2="21" y1="14" y2="3" />
      </motion.g>
    </IconSvg>
  )
}

export const AlignJustifyIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path d="M3 6h18" animate={{ y: isActive ? -0.8 : 0 }} transition={SPRING} />
      <path d="M3 12h18" />
      <motion.path d="M3 18h18" animate={{ y: isActive ? 0.8 : 0 }} transition={SPRING} />
    </IconSvg>
  )
}

export const LayoutGridIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.rect
        width="7"
        height="7"
        x="3"
        y="3"
        rx="1"
        animate={{ x: isActive ? -0.7 : 0, y: isActive ? -0.7 : 0 }}
        transition={SPRING}
      />
      <motion.rect
        width="7"
        height="7"
        x="14"
        y="3"
        rx="1"
        animate={{ x: isActive ? 0.7 : 0, y: isActive ? -0.7 : 0 }}
        transition={SPRING}
      />
      <motion.rect
        width="7"
        height="7"
        x="14"
        y="14"
        rx="1"
        animate={{ x: isActive ? 0.7 : 0, y: isActive ? 0.7 : 0 }}
        transition={SPRING}
      />
      <motion.rect
        width="7"
        height="7"
        x="3"
        y="14"
        rx="1"
        animate={{ x: isActive ? -0.7 : 0, y: isActive ? 0.7 : 0 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}

export const Rows3Icon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <motion.path d="M21 9H3" animate={{ y: isActive ? -0.8 : 0 }} transition={SPRING} />
      <motion.path d="M21 15H3" animate={{ y: isActive ? 0.8 : 0 }} transition={SPRING} />
    </IconSvg>
  )
}

export const GitBranchIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <line x1="6" x2="6" y1="3" y2="15" />
      <motion.circle
        cx="18"
        cy="6"
        r="3"
        style={{ transformBox: 'view-box', transformOrigin: '18px 6px' }}
        animate={{ scale: isActive ? 1.25 : 1 }}
        transition={SPRING}
      />
      <circle cx="6" cy="18" r="3" />
      <path d="M18 9a9 9 0 0 1-9 9" />
    </IconSvg>
  )
}

export const GlobeIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ rotate: isActive ? 18 : 0 }}
        transition={SPRING}
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
        <path d="M2 12h20" />
      </motion.g>
    </IconSvg>
  )
}

export const TerminalIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.polyline points="4 17 10 11 4 5" animate={{ x: isActive ? 1.5 : 0 }} transition={SPRING} />
      <motion.line
        x1="12"
        x2="20"
        y1="19"
        y2="19"
        animate={{ opacity: isActive ? [1, 0.25, 1] : 1 }}
        transition={{ duration: 0.45 }}
      />
    </IconSvg>
  )
}

export const FileCodeIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <path d="M10 12.5 8 15l2 2.5" />
      <path d="m14 12.5 2 2.5-2 2.5" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <motion.path
        d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"
        animate={{ y: isActive ? -0.6 : 0 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}

export const LinkIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path
        d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"
        animate={{ x: isActive ? -0.8 : 0, y: isActive ? 0.8 : 0 }}
        transition={SPRING}
      />
      <motion.path
        d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"
        animate={{ x: isActive ? 0.8 : 0, y: isActive ? -0.8 : 0 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}

export const UnlinkIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path
        d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"
        animate={{ x: isActive ? 1.2 : 0, y: isActive ? -1.2 : 0 }}
        transition={SPRING}
      />
      <motion.path
        d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71"
        animate={{ x: isActive ? -1.2 : 0, y: isActive ? 1.2 : 0 }}
        transition={SPRING}
      />
      <line x1="8" x2="8" y1="2" y2="5" />
      <line x1="2" x2="5" y1="8" y2="8" />
      <line x1="16" x2="16" y1="19" y2="22" />
      <line x1="19" x2="22" y1="16" y2="16" />
    </IconSvg>
  )
}

export const SlidersIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <line x1="21" x2="14" y1="4" y2="4" />
      <line x1="10" x2="3" y1="4" y2="4" />
      <line x1="21" x2="12" y1="12" y2="12" />
      <line x1="8" x2="3" y1="12" y2="12" />
      <line x1="21" x2="16" y1="20" y2="20" />
      <line x1="12" x2="3" y1="20" y2="20" />
      <motion.line x1="14" x2="14" y1="2" y2="6" animate={{ x: isActive ? -2 : 0 }} transition={SPRING} />
      <motion.line x1="8" x2="8" y1="10" y2="14" animate={{ x: isActive ? 2 : 0 }} transition={SPRING} />
      <motion.line x1="16" x2="16" y1="18" y2="22" animate={{ x: isActive ? -2 : 0 }} transition={SPRING} />
    </IconSvg>
  )
}

export const SaveIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g animate={{ y: isActive ? 1 : 0 }} transition={SPRING}>
        <path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
        <path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7" />
        <path d="M7 3v4a1 1 0 0 0 1 1h7" />
      </motion.g>
    </IconSvg>
  )
}

export const ArrowRightIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g animate={{ x: isActive ? 2.5 : 0 }} transition={SPRING}>
        <path d="M5 12h14" />
        <path d="m12 5 7 7-7 7" />
      </motion.g>
    </IconSvg>
  )
}

export const InfoIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <circle cx="12" cy="12" r="10" />
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ scale: isActive ? [1, 1.15, 1] : 1 }}
        transition={SMOOTH}
      >
        <path d="M12 16v-4" />
        <path d="M12 8h.01" />
      </motion.g>
    </IconSvg>
  )
}

export const WandIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path
        d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"
        style={{ transformBox: 'view-box', transformOrigin: '5px 19px' }}
        animate={{ rotate: isActive ? -8 : 0 }}
        transition={SPRING}
      />
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ scale: isActive ? [1, 1.3, 1] : 1, opacity: isActive ? [1, 0.7, 1] : 1 }}
        transition={{ duration: 0.35 }}
      >
        <path d="m14 7 3 3" />
        <path d="M5 6v4" />
        <path d="M19 14v4" />
        <path d="M10 2v2" />
        <path d="M7 8H3" />
        <path d="M21 16h-4" />
        <path d="M11 3H9" />
      </motion.g>
    </IconSvg>
  )
}

export const CompassIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <circle cx="12" cy="12" r="10" />
      <motion.path
        d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z"
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ rotate: isActive ? 360 : 0 }}
        transition={{ type: 'spring', stiffness: 120, damping: 15 }}
      />
    </IconSvg>
  )
}

export const PackageIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.g
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ y: isActive ? -1.2 : 0 }}
        transition={SPRING}
      >
        <path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" />
        <path d="M12 22V12" />
        <polyline points="3.29 7 12 12 20.71 7" />
        <path d="m7.5 4.27 9 5.15" />
      </motion.g>
    </IconSvg>
  )
}

export const TableIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <motion.path d="M3 9h18" animate={{ y: isActive ? -0.6 : 0 }} transition={SPRING} />
      <motion.path d="M3 15h18" animate={{ y: isActive ? 0.6 : 0 }} transition={SPRING} />
      <motion.path d="M9 9v12" animate={{ x: isActive ? 0.7 : 0 }} transition={SPRING} />
    </IconSvg>
  )
}

export const CloudIcon: React.FC<AnimatedIconProps> = ({
  size = 16,
  className,
  animate,
  strokeWidth
}) => {
  const { isActive, handlers } = useActiveState(animate)
  return (
    <IconSvg size={size} className={className} strokeWidth={strokeWidth} handlers={handlers}>
      <motion.path
        d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"
        style={{ transformBox: 'view-box', transformOrigin: '12px 12px' }}
        animate={{ y: isActive ? -1.4 : 0, scale: isActive ? 1.04 : 1 }}
        transition={SPRING}
      />
    </IconSvg>
  )
}
