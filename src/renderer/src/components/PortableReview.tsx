import React, { useEffect, useRef, useState } from 'react'
import type { PortableSyncRequest, PortableSyncState } from '@shared/ipc'
import type { PortableSync } from '../usePortableSync'
import { CheckIcon, GitBranchIcon, RefreshCwIcon, XIcon } from './icons/AnimatedIcons'
import { AnimatedModal, IconButton } from './ui'
import { LocationLink } from './ui/LocationLink'
import { PortableChanges } from './PortableChanges'

type Resolutions = NonNullable<PortableSyncRequest['resolutions']>
type Props = {
  state?: PortableSyncState
  root: string
  sync: PortableSync
  onClose: () => void
  onConflict: (state: PortableSyncState) => void
}

export function PortableReview(props: Props) {
  const { state, onClose, sync } = props
  const title = state?.status === 'conflict' ? 'Resolve conflicts' : 'Review changes'
  return (
    <AnimatedModal
      open={!!state}
      ariaLabel={title}
      onClose={sync.busy ? undefined : onClose}
      closeOnBackdropClick={false}
      maxWidthClass="max-w-3xl"
      panelClassName="rounded-xl border border-slate-700 bg-[#0e121c] text-slate-200 shadow-2xl"
    >
      {state && <ReviewContent key={state.status + state.token} {...props} state={state} title={title} />}
    </AnimatedModal>
  )
}

function ReviewContent({
  state,
  title,
  root,
  sync,
  onClose,
  onConflict
}: Props & {
  state: PortableSyncState
  title: string
}) {
  const [choices, setChoices] = useState<Resolutions>({})
  const panel = useRef<HTMLDivElement>(null)
  const resolving = state.status === 'conflict'
  const remaining = state.conflicts.filter((file) => !Object.hasOwn(choices, file.path)).length
  const busy = !!sync.busy

  useEffect(() => {
    const previous = document.activeElement
    panel.current?.focus()
    return () => {
      if (previous instanceof HTMLElement) previous.focus()
    }
  }, [])

  async function confirm() {
    const result = await sync.run(
      resolving
        ? { action: 'resolve', token: state.token, resolutions: choices }
        : { action: 'review', token: state.token }
    )
    if (result?.status === 'conflict') onConflict(result)
    else onClose()
  }

  return (
    <div
      ref={panel}
      tabIndex={-1}
      className="flex max-h-[85vh] flex-col text-xs outline-none"
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return
        const controls = panel.current?.querySelectorAll<HTMLElement>(
          'button:enabled, textarea:enabled, [tabindex="0"]'
        )
        if (!controls?.length) return event.preventDefault()
        const first = controls[0]
        const last = controls[controls.length - 1]
        if (
          event.shiftKey ? event.target === first || event.target === panel.current : event.target === last
        ) {
          event.preventDefault()
          const next = event.shiftKey ? last : first
          next.focus()
        }
      }}
    >
      <div className="flex items-center justify-between border-b border-slate-800 p-4">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        <IconButton tooltip="Cancel" disabled={busy} onClick={onClose}>
          <XIcon size={16} />
        </IconButton>
      </div>
      <div className="space-y-4 overflow-y-auto p-4">
        {resolving ? (
          state.conflicts.map((file) => {
            const selected = choices[file.path]
            const manual = selected?.content ?? file.local ?? file.remote ?? ''
            const localPath = state.localChanges.find(change => change.path === file.path)?.localPath
            return (
              <fieldset
                key={file.path}
                className="min-w-0 space-y-3 rounded-lg border border-slate-700 p-3"
              >
                <legend className="max-w-full break-all px-2 font-mono text-indigo-200">
                  {file.local !== null && localPath ? <LocationLink path={localPath} basePath={root} displayPath={file.path} wrap /> : file.path}
                </legend>
                <div className="grid grid-cols-2 gap-3">
                  {(['local', 'remote'] as const).map((side) => (
                    <div key={side} className="min-w-0">
                      <IconButton
                        variant="subtle"
                        active={selected?.choice === side}
                        disabled={busy}
                        aria-pressed={selected?.choice === side}
                        className="mb-2 gap-1"
                        onClick={() => setChoices({ ...choices, [file.path]: { choice: side } })}
                      >
                        {selected?.choice === side && <CheckIcon size={13} />}
                        {side === 'local' ? 'Keep local' : 'Keep remote'}
                      </IconButton>
                      <pre
                        tabIndex={0}
                        className="max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-md bg-[#080b12] p-2 text-[11px]"
                      >
                        {file[side] === null
                          ? 'Deleted'
                          : !file.editable
                            ? 'Binary or non-editable file'
                            : file[side] || 'Empty file'}
                      </pre>
                    </div>
                  ))}
                </div>
                {file.editable && (
                  <IconButton
                    variant="subtle"
                    active={selected?.choice === 'manual'}
                    disabled={busy}
                    aria-pressed={selected?.choice === 'manual'}
                    onClick={() =>
                      setChoices({ ...choices, [file.path]: { choice: 'manual', content: manual } })
                    }
                  >
                    Edit manually
                  </IconButton>
                )}
                {selected?.choice === 'manual' && (
                  <textarea
                    aria-label={'Merged text for ' + file.path}
                    rows={7}
                    disabled={busy}
                    spellCheck={false}
                    className="w-full rounded-lg border border-indigo-500/60 bg-[#080b12] p-3 font-mono"
                    value={manual}
                    onChange={(event) =>
                      setChoices({
                        ...choices,
                        [file.path]: { choice: 'manual', content: event.target.value }
                      })
                    }
                  />
                )}
              </fieldset>
            )
          })
        ) : (
          <div className="grid grid-cols-2 gap-4">
            {([['This device', state.localChanges], ['Remote', state.remoteChanges]] as const).map(([label, changes]) => (
              <section key={label} aria-label={label} className="min-w-0">
                <h4 className="mb-2 font-medium text-indigo-200">
                  {label} ({changes.length})
                </h4>
                {changes.length ? <PortableChanges changes={changes} root={root} heading="h5" /> : (
                  <p className="text-slate-400">No file changes.</p>
                )}
              </section>
            ))}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-slate-800 p-4">
        <span role="status" className="text-slate-400">
          {resolving ? remaining + ' unresolved' : 'You can review any conflicts before resolving them.'}
        </span>
        <IconButton
          variant="primary"
          active
          disabled={busy || (resolving && (!!remaining || !state.conflicts.length))}
          className="gap-2"
          onClick={() => void confirm()}
        >
          {busy ? <RefreshCwIcon animate size={15} /> : <GitBranchIcon size={15} />}
          {busy ? 'Working…' : resolving ? 'Apply choices' : 'Combine changes'}
        </IconButton>
      </div>
    </div>
  )
}
