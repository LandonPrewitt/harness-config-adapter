import React from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Loader2 } from 'lucide-react'
import { Tooltip } from './Tooltip'

export interface InlineSyncIndicatorProps {
  syncing?: boolean
  size?: number
  className?: string
}

export const InlineSyncIndicator: React.FC<InlineSyncIndicatorProps> = ({
  syncing = false,
  size = 13,
  className = ''
}) => {
  return (
    <AnimatePresence initial={false}>
      {syncing && (
        <motion.span
          key="inline-sync-indicator"
          initial={{ opacity: 0, scale: 0.7 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.7 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          className={`inline-flex items-center justify-center shrink-0 ${className}`}
        >
          <Tooltip content="Syncing…">
            <span
              role="status"
              aria-label="Syncing"
              className="inline-flex items-center justify-center text-indigo-400"
            >
              <Loader2 size={size} className="animate-spin" aria-hidden="true" />
            </span>
          </Tooltip>
        </motion.span>
      )}
    </AnimatePresence>
  )
}
