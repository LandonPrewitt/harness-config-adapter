import React, { createContext, useContext, useRef, useState } from 'react'
import type { DiscoveredHarnessAsset } from '@shared/ipc'
import { TrashIcon } from './icons/AnimatedIcons'
import { ConfirmDeleteModal } from './ui/ConfirmDeleteModal'
import { IconButton, type IconButtonSize } from './ui/MotionPrimitives'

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
  const lastAsset = useRef<DiscoveredHarnessAsset | null>(null)

  if (asset) {
    lastAsset.current = asset
  }
  const shown = asset ?? lastAsset.current

  const dismiss = (): void => {
    if (busy) return
    setAsset(null)
    trigger.current?.focus()
  }

  async function remove(): Promise<void> {
    if (!asset?.deletionToken || busy) return
    setBusy(true)
    setError('')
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
      <ConfirmDeleteModal
        open={asset !== null}
        title={`Delete from ${shown?.harnessName ?? ''}?`}
        ariaLabel="Delete discovered item"
        description={
          shown?.kind === 'mcp' ? (
            <>Remove <strong>{shown.displayName}</strong> from {shown.harnessName}’s MCP configuration. The other entries will stay in place, and the original config will be backed up beside it.</>
          ) : (
            <>Move <strong>{shown?.displayName}</strong> out of {shown?.harnessName} into a recovery folder beside its original location.</>
          )
        }
        confirmLabel="Delete"
        busy={busy}
        error={error}
        onCancel={dismiss}
        onConfirm={remove}
      />
    </OpenDelete.Provider>
  )
}
