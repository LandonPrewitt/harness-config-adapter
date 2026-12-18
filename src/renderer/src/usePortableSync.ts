import { useCallback, useEffect, useRef, useState } from 'react'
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

export function usePortableSync(
  root: string | undefined,
  visible: boolean,
  revision: number,
  refresh: () => Promise<void>
) {
  const [state, setState] = useState<PortableSyncState>()
  const [busy, setBusy] = useState<Request['action'] | null>(null)
  const [feedback, setFeedback] = useState<Feedback>()
  const [preview, setPreview] = useState(false)
  const running = useRef(false)
  const currentRoot = useRef(root)
  const generation = useRef(0)
  const pending = useRef(false)
  const [retry, setRetry] = useState(0)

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
          if (
            directory === currentRoot.current &&
            request.action !== 'save' &&
            request.action !== 'enableState' &&
            (outcome.ok || 'restore' in outcome)
          ) {
            setPreview(true)
          }
          await refresh()
          if (start !== generation.current) return
          setFeedback({ ...outcome, action: request.action })
          localAction = false
          setBusy('check')
          result = await window.api.portableSync({ action: 'check' })
        } else {
          result = await window.api.portableSync(request)
          if (result.applied && directory === currentRoot.current) setPreview(true)
          if (request.action !== 'check' && result.status !== 'conflict') await refresh()
        }
        if (start !== generation.current) return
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
        if (pending.current) {
          pending.current = false
          setRetry((value) => value + 1)
        }
      }
    },
    [refresh]
  )

  const previous = useRef<{ root?: string; visible: boolean; revision: number } | undefined>(undefined)
  const started = useRef<{ root: string; revision: number } | undefined>(undefined)
  useEffect(() => {
    const last = previous.current
    previous.current = { root, visible, revision }
    if (!root) return
    const changedRoot = last?.root !== root
    const changed = changedRoot || last?.revision !== revision
    if (changed) generation.current++
    if (changedRoot) {
      currentRoot.current = root
      setState(undefined)
      setPreview(false)
      setFeedback(undefined)
    }
    // Leaving Settings should not start a new request. Coalesce edits while away.
    if (!visible && started.current?.root === root && started.current.revision === revision) return
    if (running.current) {
      if (changed) pending.current = true
      return
    }
    if (visible) setBusy('check')
    const timer = window.setTimeout(
      () => {
        started.current = { root, revision }
        void run({ action: 'check' })
      },
      started.current?.root !== root || (visible && !last?.visible) ? 0 : visible ? 650 : 3000
    )
    return () => {
      window.clearTimeout(timer)
      if (!running.current) setBusy(null)
    }
  }, [root, visible, revision, retry, run])

  return { state, busy, feedback, preview, run, clearPreview: () => setPreview(false) }
}

export type PortableSync = ReturnType<typeof usePortableSync>
