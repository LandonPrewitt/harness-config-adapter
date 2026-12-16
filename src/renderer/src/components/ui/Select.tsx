import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { CheckIcon, ChevronDownIcon } from '../icons/AnimatedIcons'

export interface SelectOption {
  value: string
  label: string
  description?: string
}

export interface SelectProps {
  options: SelectOption[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  disabled?: boolean
  ariaLabel?: string
}

interface MenuCoords {
  top: number
  left: number
  width: number
  openUp: boolean
}

export const Select: React.FC<SelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Select…',
  className = '',
  disabled = false,
  ariaLabel
}) => {
  const [open, setOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1)
  const [coords, setCoords] = useState<MenuCoords | null>(null)

  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const selectedOption = options.find((opt) => opt.value === value)
  const selectedIndex = options.findIndex((opt) => opt.value === value)

  const updateCoords = useCallback(() => {
    const btn = triggerRef.current
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const estimatedHeight = Math.min(280, options.length * 40 + 12)
    const spaceBelow = window.innerHeight - rect.bottom
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight
    const width = Math.max(rect.width, 160)
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
    const top = openUp ? rect.top - 6 : rect.bottom + 6
    setCoords({ top, left, width, openUp })
  }, [options.length])

  useLayoutEffect(() => {
    if (!open) return
    updateCoords()
    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0)
  }, [open, updateCoords, selectedIndex])

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }

    const handleScrollOrResize = (): void => {
      updateCoords()
    }

    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('resize', handleScrollOrResize)
    window.addEventListener('scroll', handleScrollOrResize, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('resize', handleScrollOrResize)
      window.removeEventListener('scroll', handleScrollOrResize, true)
    }
  }, [open, updateCoords])

  const commitSelection = (nextValue: string): void => {
    onChange(nextValue)
    setOpen(false)
    triggerRef.current?.focus()
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (disabled) return

    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        setOpen(true)
      }
      return
    }

    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
      return
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlightedIndex((prev) => (options.length === 0 ? -1 : (prev + 1) % options.length))
      return
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlightedIndex((prev) =>
        options.length === 0 ? -1 : (prev - 1 + options.length) % options.length
      )
      return
    }

    if (e.key === 'Home') {
      e.preventDefault()
      setHighlightedIndex(0)
      return
    }

    if (e.key === 'End') {
      e.preventDefault()
      setHighlightedIndex(Math.max(0, options.length - 1))
      return
    }

    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const opt = options[highlightedIndex]
      if (opt) commitSelection(opt.value)
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={`inline-flex items-center justify-between gap-2 rounded-lg border bg-[#0b0e14] px-3 py-1.5 text-xs text-slate-100 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500/50 disabled:opacity-45 disabled:cursor-not-allowed ${
          open
            ? 'border-indigo-500/70 ring-1 ring-indigo-500/30'
            : 'border-slate-700/80 hover:border-slate-600'
        } ${className}`}
      >
        <span className={`truncate ${selectedOption ? 'text-slate-100' : 'text-slate-500'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="inline-flex text-slate-400 shrink-0"
        >
          <ChevronDownIcon size={14} />
        </motion.span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                ref={menuRef}
                role="listbox"
                aria-label={ariaLabel}
                initial={{
                  opacity: 0,
                  scale: 0.96,
                  y: coords.openUp ? 6 : -6
                }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  scale: 0.96,
                  y: coords.openUp ? 4 : -4
                }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  top: coords.top,
                  left: coords.left,
                  width: coords.width,
                  transformOrigin: coords.openUp ? 'bottom center' : 'top center',
                  ...(coords.openUp ? { translateY: '-100%' } : {})
                }}
                className="z-[9990] max-h-68 overflow-y-auto rounded-xl border border-slate-700/90 bg-[#111622]/98 p-1 shadow-2xl backdrop-blur-md"
              >
                {options.map((opt, idx) => {
                  const isSelected = opt.value === value
                  const isHighlighted = idx === highlightedIndex
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => commitSelection(opt.value)}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-500/20 text-indigo-100'
                          : isHighlighted
                            ? 'bg-slate-800/80 text-white'
                            : 'text-slate-200 hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium">{opt.label}</span>
                        {opt.description && (
                          <span className="block truncate text-[10px] text-slate-400 mt-0.5">
                            {opt.description}
                          </span>
                        )}
                      </span>
                      {isSelected && (
                        <CheckIcon size={14} className="text-indigo-400 shrink-0" />
                      )}
                    </button>
                  )
                })}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  )
}
