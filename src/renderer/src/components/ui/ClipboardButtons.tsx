import React, { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { normalizeGitRepoWebUrl } from '@shared/gitUrl'
import { CheckIcon, ClipboardPasteIcon, CopyIcon } from '../icons/AnimatedIcons'
import { IconButton, type IconButtonSize, type IconButtonVariant } from './MotionPrimitives'
import { Tooltip, type TooltipSide } from './Tooltip'

const ICON_SWAP_TRANSITION = { duration: 0.14, ease: [0.22, 1, 0.36, 1] as const }

async function writeTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to legacy textarea fallback
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

export interface CopyUrlButtonProps {
  url: string
  tooltip?: string
  copiedTooltip?: string
  tooltipSide?: TooltipSide
  size?: IconButtonSize
  iconSize?: number
  variant?: IconButtonVariant
  className?: string
  disabled?: boolean
}

export const CopyUrlButton: React.FC<CopyUrlButtonProps> = ({
  url,
  tooltip = 'Copy Git URL',
  copiedTooltip = 'Copied!',
  tooltipSide = 'top',
  size = 'sm',
  iconSize = 15,
  variant = 'ghost',
  className = '',
  disabled = false
}) => {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>): Promise<void> => {
    e.stopPropagation()
    const trimmed = url.trim()
    if (!trimmed) return

    const ok = await writeTextToClipboard(trimmed)
    if (!ok) return

    setCopied(true)
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false)
      timerRef.current = null
    }, 1500)
  }

  return (
    <IconButton
      size={size}
      variant={copied ? 'success' : variant}
      active={copied}
      disabled={disabled || !url.trim()}
      tooltip={copied ? copiedTooltip : tooltip}
      tooltipSide={tooltipSide}
      className={className}
      onClick={(e) => void handleCopy(e)}
    >
      <AnimatePresence mode="wait" initial={false}>
        {copied ? (
          <motion.span
            key="copied"
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={ICON_SWAP_TRANSITION}
            className="inline-flex"
          >
            <CheckIcon size={iconSize} animate />
          </motion.span>
        ) : (
          <motion.span
            key="copy"
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={ICON_SWAP_TRANSITION}
            className="inline-flex"
          >
            <CopyIcon size={iconSize} />
          </motion.span>
        )}
      </AnimatePresence>
    </IconButton>
  )
}

export interface RepoUrlLinkProps {
  url: string
  tooltip?: string
  tooltipSide?: TooltipSide
  className?: string
}

export const RepoUrlLink: React.FC<RepoUrlLinkProps> = ({
  url,
  tooltip = 'Open in browser',
  tooltipSide = 'bottom',
  className = ''
}) => {
  const webUrl = normalizeGitRepoWebUrl(url)

  if (!webUrl) {
    return <span className={className}>{url}</span>
  }

  return (
    <Tooltip content={tooltip} side={tooltipSide}>
      <a
        href={webUrl}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void window.api.openExternalUrl(url)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.stopPropagation()
          }
        }}
        className={`inline-block max-w-full hover:text-indigo-300 hover:underline decoration-indigo-400/60 underline-offset-2 transition-colors cursor-pointer ${className}`}
      >
        {url}
      </a>
    </Tooltip>
  )
}

export interface PasteUrlButtonProps {

  onPaste: (url: string) => void
  tooltip?: string
  pastedTooltip?: string
  tooltipSide?: TooltipSide
  size?: IconButtonSize
  iconSize?: number
  variant?: IconButtonVariant
  className?: string
  disabled?: boolean
}

export const PasteUrlButton: React.FC<PasteUrlButtonProps> = ({
  onPaste,
  tooltip = 'Paste URL',
  pastedTooltip = 'Pasted!',
  tooltipSide = 'top',
  size = 'md',
  iconSize = 15,
  variant = 'subtle',
  className = '',
  disabled = false
}) => {
  const [pasted, setPasted] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  const handlePaste = async (e: React.MouseEvent<HTMLButtonElement>): Promise<void> => {
    e.stopPropagation()
    try {
      if (!navigator.clipboard?.readText) return
      const raw = await navigator.clipboard.readText()
      const text = raw.trim()
      if (!text) return

      onPaste(text)
      setPasted(true)
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
      timerRef.current = window.setTimeout(() => {
        setPasted(false)
        timerRef.current = null
      }, 1200)
    } catch {
      // Ignore clipboard read permission errors gracefully
    }
  }

  return (
    <IconButton
      size={size}
      variant={pasted ? 'success' : variant}
      active={pasted}
      disabled={disabled}
      tooltip={pasted ? pastedTooltip : tooltip}
      tooltipSide={tooltipSide}
      className={className}
      onClick={(e) => void handlePaste(e)}
    >
      <AnimatePresence mode="wait" initial={false}>
        {pasted ? (
          <motion.span
            key="pasted"
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={ICON_SWAP_TRANSITION}
            className="inline-flex"
          >
            <CheckIcon size={iconSize} animate />
          </motion.span>
        ) : (
          <motion.span
            key="paste"
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={ICON_SWAP_TRANSITION}
            className="inline-flex"
          >
            <ClipboardPasteIcon size={iconSize} />
          </motion.span>
        )}
      </AnimatePresence>
    </IconButton>
  )
}
