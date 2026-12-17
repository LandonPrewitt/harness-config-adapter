import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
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
    const previous = document.activeElement
    try {
      textarea.select()
      return document.execCommand('copy')
    } finally {
      textarea.remove()
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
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
  return (
    <ClipboardAction
      action="copy"
      run={async () => (await writeTextToClipboard(url)) ? null : 'Could not copy'}
      successLabel={copiedTooltip}
      {...{ tooltip, tooltipSide, size, iconSize, variant, className }}
      disabled={disabled || !url.trim()}
    />
  )
}

interface ClipboardActionProps extends Omit<CopyUrlButtonProps, 'url' | 'copiedTooltip'> {
  action: 'copy' | 'paste'
  run: () => Promise<string | null>
  successLabel: string
}

const ClipboardAction: React.FC<ClipboardActionProps> = ({
  action, run, successLabel, tooltip, tooltipSide, size, iconSize, variant, className, disabled
}) => {
  const [status, setStatus] = useState<'idle' | 'pending' | 'success' | 'error'>('idle')
  const [error, setError] = useState('')
  const pending = status === 'pending'
  const success = status === 'success'

  useEffect(() => {
    if (status !== 'success' && status !== 'error') return
    const timer = window.setTimeout(() => setStatus('idle'), success ? 1500 : 3000)
    return () => window.clearTimeout(timer)
  }, [status, success])

  const handleClick = async (event: React.MouseEvent<HTMLButtonElement>): Promise<void> => {
    event.stopPropagation()
    if (pending) return
    setStatus('pending')
    try {
      const message = await run()
      if (message) setError(message)
      setStatus(message ? 'error' : 'success')
    } catch {
      setError(`Could not ${action}`)
      setStatus('error')
    }
  }

  return (
    <>
      <IconButton
        size={size}
        variant={success ? 'success' : variant}
        active={success}
        disabled={disabled}
        aria-busy={pending}
        aria-disabled={pending || disabled}
        tooltip={success ? successLabel : tooltip}
        tooltipSide={tooltipSide}
        className={`relative ${className}`}
        onClick={(event) => void handleClick(event)}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={pending ? 'pending' : success ? 'success' : action}
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={ICON_SWAP_TRANSITION}
            className="inline-flex"
          >
            {pending ? (
              <span
                className="animate-spin rounded-full border-2 border-current border-t-transparent"
                style={{ width: iconSize, height: iconSize }}
              />
            ) : success ? (
              <CheckIcon size={iconSize} animate />
            ) : action === 'copy' ? (
              <CopyIcon size={iconSize} />
            ) : (
              <ClipboardPasteIcon size={iconSize} />
            )}
          </motion.span>
        </AnimatePresence>
      </IconButton>
      {!!error && typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {status === 'error' && (
            <motion.div
              role="alert"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={ICON_SWAP_TRANSITION}
              className="pointer-events-none fixed bottom-6 left-1/2 z-[10000] -translate-x-1/2 rounded-lg border border-rose-400/30 bg-slate-900 px-3 py-2 text-xs text-rose-200 shadow-xl"
            >
              {error}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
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
  return (
    <ClipboardAction
      action="paste"
      run={async () => {
        const text = (await navigator.clipboard.readText()).trim()
        if (!text) return 'No text to paste'
        onPaste(text)
        return null
      }}
      successLabel={pastedTooltip}
      {...{ tooltip, tooltipSide, size, iconSize, variant, className, disabled }}
    />
  )
}
