import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AnimatedModal } from './MotionPrimitives'

export interface ConfirmDeleteModalProps {
  open: boolean
  title: string
  description: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  ariaLabel?: string
  busy?: boolean
  error?: string
  onCancel: () => void
  onConfirm: () => void | Promise<void>
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  ariaLabel,
  busy = false,
  error = '',
  onCancel,
  onConfirm
}) => {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open && busy) {
      panelRef.current?.focus()
    }
  }, [open, busy])

  return (
    <AnimatedModal
      open={open}
      onClose={onCancel}
      closeOnBackdropClick={!busy}
      closeOnEscape={!busy}
      ariaLabel={ariaLabel ?? title}
      maxWidthClass="max-w-md"
      panelClassName="rounded-2xl border border-slate-700 bg-[#111623] p-5 shadow-2xl"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        aria-busy={busy}
        className="space-y-4 outline-none"
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return
          event.preventDefault()
          if (!busy) {
            const next =
              event.target === (event.shiftKey ? confirmRef.current : cancelRef.current)
                ? event.shiftKey
                  ? cancelRef.current
                  : confirmRef.current
                : event.shiftKey
                  ? confirmRef.current
                  : cancelRef.current
            next?.focus()
          }
        }}
      >
        <div className="space-y-2">
          <h2 className="text-base font-semibold text-slate-100">{title}</h2>
          <p className="text-sm text-slate-300">{description}</p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-rose-300">
            {error}
          </p>
        )}
        <div className="flex items-center justify-end gap-2">
          {busy && (
            <span
              role="status"
              className="size-4 animate-spin rounded-full border border-rose-300 border-t-transparent"
              aria-label="Deleting"
            />
          )}
          <button
            type="button"
            ref={cancelRef}
            autoFocus
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            ref={confirmRef}
            disabled={busy}
            onClick={() => void onConfirm()}
            className="rounded-lg border border-rose-500/45 bg-rose-700/35 px-3 py-1.5 text-sm font-medium text-rose-100 transition-colors hover:bg-rose-700/60 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </AnimatedModal>
  )
}

export interface ConfirmDeleteRequest {
  title: string
  description: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  ariaLabel?: string
  errorMessage?: string
  onConfirm: () => void | Promise<void>
}

export type ConfirmDeleteFn = (
  request: ConfirmDeleteRequest,
  trigger?: HTMLElement | null
) => void

const ConfirmDeleteContext = createContext<ConfirmDeleteFn | null>(null)

export function useConfirmDelete(): ConfirmDeleteFn {
  const open = useContext(ConfirmDeleteContext)
  return (
    open ??
    (() => {
      throw new Error('useConfirmDelete must be used within ConfirmDeleteProvider')
    })
  )
}

export const ConfirmDeleteProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [request, setRequest] = useState<ConfirmDeleteRequest | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const triggerRef = useRef<HTMLElement | null>(null)
  const lastRequestRef = useRef<ConfirmDeleteRequest | null>(null)

  if (request) {
    lastRequestRef.current = request
  }

  const shown = request ?? lastRequestRef.current

  const openConfirm = useCallback<ConfirmDeleteFn>((nextRequest, trigger) => {
    triggerRef.current =
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    setError('')
    setRequest(nextRequest)
  }, [])

  const dismiss = useCallback(() => {
    if (busy) return
    setRequest(null)
    triggerRef.current?.focus()
  }, [busy])

  const handleConfirm = useCallback(async () => {
    if (!request || busy) return
    setBusy(true)
    setError('')
    try {
      await request.onConfirm()
      setRequest(null)
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : (request.errorMessage ?? 'Could not complete deletion.')
      )
    } finally {
      setBusy(false)
    }
  }, [request, busy])

  return (
    <ConfirmDeleteContext.Provider value={openConfirm}>
      {children}
      <ConfirmDeleteModal
        open={request !== null}
        title={shown?.title ?? ''}
        description={shown?.description ?? null}
        confirmLabel={shown?.confirmLabel}
        cancelLabel={shown?.cancelLabel}
        ariaLabel={shown?.ariaLabel}
        busy={busy}
        error={error}
        onCancel={dismiss}
        onConfirm={handleConfirm}
      />
    </ConfirmDeleteContext.Provider>
  )
}
