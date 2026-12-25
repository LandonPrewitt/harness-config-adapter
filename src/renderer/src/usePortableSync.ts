import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PortableSyncRequest, PortableSyncState, SyncApplyResult } from '@shared/ipc'

type LocalAction =
  | { action: 'save' }
  | { action: 'restoreLocal' }
  | { action: 'clone'; url: string }
  | { action: 'switch'; url: string }
  | { action: 'enableState'; enabled: boolean }
type Request = PortableSyncRequest | LocalAction
type Feedback = { ok: boolean; message: string; action: Request['action'] }
const localActions: ReadonlySet<string> = new Set(['save', 'restoreLocal', 'clone', 'switch', 'enableState'])
const isLocal = (request: Request): request is LocalAction => localActions.has(request.action)

/**
 * Whether the "Configuration updated" notice should stay after the harness preview closes.
 * Reviewing the preview acknowledges it, whether the user applies or dismisses it; only a
 * failed apply leaves harness changes waiting.
 */
export function keepsPreviewNotice(applied?: Pick<SyncApplyResult, 'errors'>): boolean {
  return !!applied?.errors.length
}

export interface UsePortableSyncOptions {
  onBeforeMutation?: () => void
  onAppliedChanges?: () => void
}

export function usePortableSync(
  root: string | undefined,
  visible: boolean,
  revision: number,
  refresh: () => Promise<void>,
  paused: boolean,
  options?: UsePortableSyncOptions
) {
  const [state, setState] = useState<PortableSyncState>()
  const [busy, setBusy] = useState<Request['action'] | null>(null)
  const [feedback, setFeedback] = useState<Feedback>()
  const [preview, setPreview] = useState(false)
  const [lastChecked, setLastChecked] = useState<number>()
  const [nextCheck, setNextCheck] = useState<{ delay: number }>()
  const running = useRef(false)
  const currentRoot = useRef(root)
  const generation = useRef(0)
  const onBeforeMutationRef = useRef(options?.onBeforeMutation)
  const onAppliedChangesRef = useRef(options?.onAppliedChanges)
  onBeforeMutationRef.current = options?.onBeforeMutation
  onAppliedChangesRef.current = options?.onAppliedChanges

  useEffect(() => {
    if (!feedback?.ok || feedback.action !== 'enableState') return
    const timer = window.setTimeout(() => {
      setFeedback((current) => (current === feedback ? undefined : current))
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [feedback])

  const run = useCallback(
    async (request: Request) => {
      if (running.current) return
      running.current = true
      const start = generation.current
      const directory = currentRoot.current
      setBusy(request.action)
      setFeedback(undefined)
      if (request.action !== 'check') {
        onBeforeMutationRef.current?.()
      }
      let localAction = false
      try {
        let result: PortableSyncState
        if (isLocal(request)) {
          localAction = true
          const outcome = await (request.action === 'enableState'
            ? window.api.setPortableEnableState(request.enabled).then(() => ({
                ok: true,
                message: request.enabled ? 'Enable states will sync.' : 'Enable states stay on this device.'
              }))
            : request.action === 'clone'
              ? window.api.cloneConfigRepo(request.url)
              : request.action === 'switch'
                ? window.api.switchConfigRepo(request.url)
                : request.action === 'save'
                  ? window.api.syncConfigManifest()
                  : window.api.restoreConfigSources())
          // Import can succeed even if some sources still need restoration.
          const appliedOnMachine =
            directory === currentRoot.current &&
            request.action !== 'save' &&
            request.action !== 'enableState' &&
            (outcome.ok || 'restore' in outcome)
          if (appliedOnMachine) {
            setPreview(true)
          }
          await refresh()
          if (start !== generation.current) return
          if (appliedOnMachine) {
            onAppliedChangesRef.current?.()
          }
          setFeedback({ ...outcome, action: request.action })
          if ((outcome.ok || 'restore' in outcome) && (request.action === 'switch' || request.action === 'clone')) {
            setLastChecked(undefined)
          }
          localAction = false
          setBusy('check')
          setNextCheck(undefined)
          result = await window.api.portableSync({ action: 'check' })
        } else {
          if (request.action === 'check') setNextCheck(undefined)
          result = await window.api.portableSync(request)
          const appliedOnMachine = Boolean(result.applied && directory === currentRoot.current)
          if (appliedOnMachine) setPreview(true)
          if (request.action !== 'check' && result.status !== 'conflict' && !result.approvalExpired) await refresh()
          if (start !== generation.current) return
          if (result.checkedAt !== undefined) setLastChecked(result.checkedAt)
          setState(result)
          if (appliedOnMachine) {
            onAppliedChangesRef.current?.()
          }
          return result
        }
        if (start !== generation.current) return
        if (result.checkedAt !== undefined) setLastChecked(result.checkedAt)
        setState(result)
        return result
      } catch (error) {
        if (start !== generation.current) return
        const message = error instanceof Error ? error.message : 'Could not sync configuration.'
        if (localAction) {
          setFeedback({ ok: false, message, action: request.action })
        } else {
          setState((previous) => ({
            status: 'error',
            message,
            lastSync: previous?.lastSync ?? null,
            local: [],
            remote: [],
            localChanges: [],
            remoteChanges: [],
            conflicts: [],
            token: ''
          }))
        }
      } finally {
        running.current = false
        setBusy(null)
      }
    },
    [refresh]
  )

  const previous = useRef<{ root?: string; visible: boolean; revision: number } | undefined>(undefined)
  useLayoutEffect(() => {
    const last = previous.current
    previous.current = { root, visible, revision }
    const changedRoot = last?.root !== root
    const changed = changedRoot || last?.revision !== revision
    if (changed) generation.current++
    if (changedRoot) {
      currentRoot.current = root
      setState(undefined)
      setLastChecked(undefined)
      setPreview(false)
      setFeedback(undefined)
    }
    const entering = visible && !last?.visible
    if (!root) setNextCheck(undefined)
    else if (changed || entering) {
      // Remember the check until it starts, even if Settings opens during an export or check.
      setNextCheck({ delay: changedRoot || entering ? 0 : visible ? 650 : 3000 })
    }
  }, [root, visible, revision])

  useEffect(() => {
    if (!root || !nextCheck || busy || paused) return
    const timer = window.setTimeout(() => void run({ action: 'check' }), nextCheck.delay)
    return () => window.clearTimeout(timer)
  }, [root, nextCheck, busy, paused, run])

  return {
    state,
    busy: busy ?? (visible && nextCheck ? 'check' : null),
    lastChecked,
    feedback,
    preview,
    run,
    clearPreview: () => setPreview(false)
  }
}

export type PortableSync = ReturnType<typeof usePortableSync>
