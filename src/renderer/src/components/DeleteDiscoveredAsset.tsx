import React, { createContext, useContext, useRef, useState } from 'react'
import type { DiscoveredHarnessAsset } from '@shared/ipc'
import { TrashIcon } from './icons/AnimatedIcons'
import { AnimatedModal, IconButton, type IconButtonSize } from './ui/MotionPrimitives'

const OpenDelete = createContext<((asset: DiscoveredHarnessAsset, trigger: HTMLButtonElement) => void) | null>(null)

export function DeleteDiscoveredButton({ asset, size = 'md' }: {
  asset: DiscoveredHarnessAsset
  size?: IconButtonSize
}): React.JSX.Element | null {
  const open = useContext(OpenDelete)
  if (!asset.deletionToken || !open) return null
  return (
    <IconButton
      size={size}
      variant="danger"
      tooltip={`Delete from ${asset.harnessName}`}
      aria-label={`Delete ${asset.displayName} from ${asset.harnessName}`}
      onClick={event => open(asset, event.currentTarget)}
    >
      <TrashIcon size={size === 'md' ? 15 : 14} />
    </IconButton>
  )
}

export function DiscoveredDeletion({ children, onDeleted }: {
  children: React.ReactNode
  onDeleted: (id: string, result: { message: string; backupPath: string }) => void
}): React.JSX.Element {
  const [asset, setAsset] = useState<DiscoveredHarnessAsset | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const confirm = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  const dismiss = (): void => {
    if (busy) return
    setAsset(null)
    trigger.current?.focus()
  }

  async function remove(): Promise<void> {
    if (!asset?.deletionToken || busy) return
    setBusy(true)
    setError('')
    panel.current?.focus()
    try {
      const result = await window.api.deleteDiscoveredAsset(asset.id, asset.deletionToken)
      onDeleted(asset.id, result)
      setAsset(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not delete the discovered item.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <OpenDelete.Provider value={(item, button) => {
      trigger.current = button
      setError('')
      setAsset(item)
    }}>
      {children}
      <AnimatedModal
        open={asset !== null}
        onClose={dismiss}
        ariaLabel="Delete discovered item"
        maxWidthClass="max-w-md"
        panelClassName="rounded-2xl border border-slate-700 bg-[#111623] p-5 shadow-2xl"
      >
        <div ref={panel} tabIndex={-1} aria-busy={busy} className="space-y-4 outline-none" onKeyDown={event => {
          if (event.key !== 'Tab') return
          event.preventDefault()
          if (!busy) {
            const next = event.target === (event.shiftKey ? confirm.current : cancel.current)
              ? (event.shiftKey ? cancel.current : confirm.current)
              : (event.shiftKey ? confirm.current : cancel.current)
            next?.focus()
          }
        }}>
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-slate-100">Delete from {asset?.harnessName}?</h2>
            <p className="text-sm text-slate-300">
              {asset?.kind === 'mcp' ? (
                <>Remove <strong>{asset.displayName}</strong> from {asset.harnessName}’s MCP configuration. The other entries will stay in place, and the original config will be backed up beside it.</>
              ) : (
                <>Move <strong>{asset?.displayName}</strong> out of {asset?.harnessName} into a recovery folder beside its original location.</>
              )}
            </p>
          </div>
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <div className="flex items-center justify-end gap-2">
            {busy && <span role="status" className="size-4 animate-spin rounded-full border border-rose-300 border-t-transparent" aria-label="Deleting" />}
            <button type="button" ref={cancel} autoFocus disabled={busy} onClick={dismiss}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50">
              Cancel
            </button>
            <button type="button" ref={confirm} disabled={busy} onClick={() => void remove()}
              className="rounded-lg border border-rose-500/45 bg-rose-700/35 px-3 py-1.5 text-sm font-medium text-rose-100 transition-colors hover:bg-rose-700/60 disabled:opacity-50">
              Delete
            </button>
          </div>
        </div>
      </AnimatedModal>
    </OpenDelete.Provider>
  )
}
