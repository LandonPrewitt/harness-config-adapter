import React, { useEffect, useId, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { CheckCircle2, Cloud, TriangleAlert } from 'lucide-react'
import type { ConfigRepoStatus, PortableCheckoutMigration, PortableSyncState } from '@shared/ipc'
import { repositoryInputError } from '@shared/gitUrl'
import type { PortableSync } from '../usePortableSync'
import {
  ArchiveRestoreIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  DownloadIcon,
  EyeIcon,
  FolderOpenIcon,
  GitBranchIcon,
  LinkIcon,
  PencilIcon,
  RefreshCwIcon,
  SaveIcon,
  UploadIcon,
  XIcon
} from './icons/AnimatedIcons'
import { Collapsible, CopyUrlButton, FadeSlide, IconButton, PasteUrlButton, RepoUrlLink } from './ui'
import { LocationLink } from './ui/LocationLink'
import { PortableChanges } from './PortableChanges'
import { PortableReview } from './PortableReview'

const actions = {
  disconnected: ['Not connected', 'Connect', LinkIcon],
  current: ['Synced', 'Check for updates', RefreshCwIcon],
  push: ['Changes on this device', 'Upload changes', UploadIcon],
  pull: ['Updates available', 'Get updates', DownloadIcon],
  restore: ['Missing sources', 'Restore sources', ArchiveRestoreIcon],
  review: ['Changes on both sides', 'Review changes', GitBranchIcon],
  conflict: ['Conflicts need attention', 'Resolve conflicts', GitBranchIcon],
  error: ['Sync failed', 'Retry', RefreshCwIcon]
} as const

const progress = {
  check: 'Checking',
  push: 'Uploading',
  pull: 'Updating',
  restore: 'Restoring',
  review: 'Combining',
  resolve: 'Resolving',
  clone: 'Importing',
  save: 'Saving',
  restoreLocal: 'Restoring',
  switch: 'Switching',
  moveCheckout: 'Moving checkout',
  enableState: 'Saving options'
}

interface RepoUrlFormProps {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onCancel: () => void
  disabled: boolean
  label: string
  cancelTooltip: string
  children?: React.ReactNode
}

// Shared by importing a first repository and switching to another one.
function RepoUrlForm({ value, onChange, onSubmit, onCancel, disabled, label, cancelTooltip, children }: RepoUrlFormProps) {
  return (
    <div className="flex items-center gap-2">
      <input
        autoFocus
        aria-label={label}
        placeholder="Git clone URL or local repository path"
        className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0b0e14] p-2 font-mono focus:border-indigo-400 focus:outline-none"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onSubmit()
          if (event.key === 'Escape') onCancel()
        }}
      />
      <PasteUrlButton onPaste={onChange} disabled={disabled} />
      {children}
      <IconButton disabled={disabled} tooltip={cancelTooltip} onClick={onCancel}>
        <XIcon size={15} />
      </IconButton>
    </div>
  )
}

interface Props {
  sync: PortableSync
  repo: ConfigRepoStatus | null
  root: string
  enableState: boolean
  onPickDirectory: () => Promise<void>
  onPreview: () => Promise<void>
  planning: boolean
}

export function PortableConfig({ sync, repo, root, enableState, onPickDirectory, onPreview, planning }: Props) {
  const { state, busy, run, feedback, lastChecked } = sync
  const reduceMotion = useReducedMotion()
  const [showChanges, setShowChanges] = useState(false)
  const changesId = useId()
  const [connecting, setConnecting] = useState(false)
  const [url, setUrl] = useState('')
  const [review, setReview] = useState<PortableSyncState>()
  const [change, setChange] = useState<'edit' | 'confirm' | null>(null)
  const [nextUrl, setNextUrl] = useState('')
  const [nextEnableState, setNextEnableState] = useState<boolean>()
  const [migration, setMigration] = useState<PortableCheckoutMigration>()
  const [loadingMigration, setLoadingMigration] = useState(false)
  const syncsEnableState = nextEnableState ?? enableState
  const enableStateSaved = feedback?.ok && feedback.action === 'enableState'
  const status = state?.status ?? 'current'
  const changes = state?.status === 'push' ? state.localChanges : state?.status === 'pull' ? state.remoteChanges : undefined
  const pick = status === 'disconnected' && repo?.isGitRepo
  const importing = status === 'disconnected' && !pick && connecting
  const [title, label, ActionIcon] = actions[status]
  const Icon = pick ? FolderOpenIcon : importing ? DownloadIcon : ActionIcon
  const attention = ['conflict', 'error', 'restore', 'review'].includes(status)
  const StatusIcon = attention ? TriangleAlert : status === 'current' ? CheckCircle2 : Cloud
  const pending = busy || (!state ? 'check' : null)
  const locked = !!pending || planning || loadingMigration
  const canRecheck = status !== 'current' && status !== 'error' && status !== 'disconnected'
  const changeError = repositoryInputError(nextUrl, repo?.remoteUrl)

  // A new remote means the switch finished, so the form has nothing left to do.
  useEffect(() => {
    setChange(null)
    setNextUrl('')
  }, [repo?.remoteUrl])

  useEffect(() => {
    setShowChanges(false)
  }, [status, root, repo?.remoteUrl])

  function closeChange() {
    setChange(null)
    setNextUrl('')
  }

  async function switchRepo() {
    if (locked || changeError) return
    await run({ action: 'switch', url: nextUrl.trim() })
    // Still on the old repository: return to the address so it can be corrected.
    setChange((current) => (current === 'confirm' ? 'edit' : current))
  }

  async function toggleEnableState() {
    setNextEnableState(!syncsEnableState)
    try {
      await run({ action: 'enableState', enabled: !syncsEnableState })
    } finally {
      setNextEnableState(undefined)
    }
  }

  async function reviewMigration() {
    setLoadingMigration(true)
    try {
      setMigration(await window.api.portableCheckoutMigration())
    } catch {
      setMigration({ token: '', message: 'Could not load the checkout move.' })
    } finally {
      setLoadingMigration(false)
    }
  }

  async function primary() {
    if (locked || !state) return
    if (pick) return onPickDirectory()
    if (status === 'disconnected') {
      if (!importing) return setConnecting(true)
      if (url.trim()) {
        const result = await run({ action: 'clone', url: url.trim() })
        if (result && result.status !== 'disconnected') {
          setConnecting(false)
          setUrl('')
        }
      }
    } else if (status === 'review' || status === 'conflict') {
      setReview(state)
    } else if (status === 'current' || status === 'error') {
      await run({ action: 'check' })
    } else {
      await run({ action: status, token: state.token })
    }
  }

  return (
    <section
      aria-label="Portable Config"
      className="rounded-xl border border-slate-800 bg-[#0e121c] p-5 text-xs text-slate-300"
    >
      <h2 className="text-sm font-semibold text-white">Portable Config</h2>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div role="status">
          <div
            className={`flex items-center gap-2 font-medium ${
              pending
                ? 'text-slate-300'
                : attention
                  ? 'text-amber-300'
                  : status === 'current'
                    ? 'text-emerald-300'
                    : 'text-indigo-300'
            }`}
          >
            {pending ? <Cloud size={16} /> : <StatusIcon size={16} />}
            {pending ? progress[pending] + '…' : title}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {!pending && state?.status === 'current' && state.hasLocalGitChanges && (
              <div>Git has local changes outside Portable Config.</div>
            )}
            {lastChecked !== undefined && (
              <div>Last checked <time dateTime={new Date(lastChecked).toISOString()}>{new Date(lastChecked).toLocaleString()}</time></div>
            )}
            {state?.lastSync != null
              ? 'Last synced ' + new Date(state.lastSync).toLocaleString()
              : 'No sync recorded'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {changes && (
            <IconButton
              variant="subtle"
              size="md"
              className="gap-1.5 px-2"
              aria-expanded={showChanges}
              aria-controls={changesId}
              onClick={() => setShowChanges(!showChanges)}
            >
              {showChanges ? 'Hide changes' : 'View changes'} ({changes.length})
              <ChevronDownIcon
                size={14}
                className={`motion-safe:transition-transform ${showChanges ? 'rotate-180' : ''}`}
              />
            </IconButton>
          )}
          {canRecheck && (
            <IconButton
              tooltip="Check for updates"
              variant="subtle"
              size="md"
              disabled={locked}
              onClick={() => void run({ action: 'check' })}
            >
              <RefreshCwIcon size={16} />
            </IconButton>
          )}
          <IconButton
            aria-busy={!!pending}
            variant="primary"
            active
            size="md"
            className="gap-2 px-3 font-semibold"
            disabled={locked || (importing && !url.trim())}
            onClick={() => void primary()}
          >
            {pending ? <RefreshCwIcon animate size={16} /> : <Icon size={16} />}
            {!state ? 'Please wait' : pick ? 'Choose directory' : importing ? 'Import config' : label}
          </IconButton>
        </div>
      </div>

      {changes && (
        <Collapsible open={showChanges}>
          <section
            id={changesId}
            aria-label={status === 'push' ? 'Files in this upload' : 'Incoming files'}
            inert={!showChanges}
            className="mt-3 rounded-lg border border-slate-800 bg-[#0b0e14] p-3"
          >
            {changes.length ? (
              <PortableChanges changes={changes} root={root} />
            ) : (
              <p className="text-slate-400">{status === 'push' ? 'No file changes in this upload.' : 'No incoming file changes.'}</p>
            )}
          </section>
        </Collapsible>
      )}

      {repo?.remoteUrl && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0b0e14] px-3 py-1.5">
          <RepoUrlLink url={repo.remoteUrl} className="min-w-0 break-all font-mono text-[11px]" />
          <div className="flex shrink-0 items-center gap-1">
            <CopyUrlButton url={repo.remoteUrl} size="xs" iconSize={14} />
            <IconButton
              size="xs"
              tooltip={repo.canMoveCheckout ? 'Move the checkout before changing repositories' : 'Change repository'}
              active={!!change}
              aria-expanded={!!change}
              disabled={locked || !!repo.canMoveCheckout}
              onClick={() => (change ? closeChange() : setChange('edit'))}
            >
              <PencilIcon size={14} />
            </IconButton>
          </div>
        </div>
      )}
      {repo?.checkout && (
        <div className="mt-3 flex flex-wrap items-baseline gap-2 text-slate-400">
          <span>Portable Git checkout</span>
          <LocationLink path={repo.checkout} wrap />
        </div>
      )}
      {repo?.canMoveCheckout && (
        <IconButton className="mt-3 gap-2" disabled={locked} aria-busy={loadingMigration}
          onClick={() => void reviewMigration()}>
          {loadingMigration ? <RefreshCwIcon animate size={14} /> : <FolderOpenIcon size={14} />}
          Review checkout move
        </IconButton>
      )}
      <AnimatePresence>
        {repo?.canMoveCheckout && migration && (
          <FadeSlide key="checkout-move" className="mt-3 rounded-lg border border-slate-800 bg-[#0b0e14] p-3">
            <section aria-label="Move Portable Git checkout" className="space-y-2">
              <p>Your live configuration and local edits stay in place. The new checkout keeps the same Git history, origin and branch.</p>
              {migration.origin && (
                <div className="flex flex-wrap items-baseline gap-2">
                  <RepoUrlLink url={migration.origin} className="break-all font-mono" />
                  <CopyUrlButton url={migration.origin} size="xs" iconSize={14} />
                  <span className="font-mono">{migration.branch}</span>
                </div>
              )}
              <dl className="space-y-2">
                {migration.liveRoot && <div><dt>Live configuration</dt><dd><LocationLink path={migration.liveRoot} wrap /></dd></div>}
                {migration.checkout && <div><dt>New Git checkout</dt><dd><LocationLink path={migration.checkout} wrap /></dd></div>}
                {migration.backup && <div><dt>Original Git metadata backup</dt><dd><LocationLink path={migration.backup} wrap /></dd></div>}
              </dl>
              {migration.message && <p role="alert" className="text-amber-300">{migration.message}</p>}
              <div className="flex justify-end gap-2">
                <IconButton tooltip="Cancel checkout move" disabled={locked} onClick={() => setMigration(undefined)}>
                  <XIcon size={15} />
                </IconButton>
                <IconButton variant="primary" disabled={locked || !migration.token} className="gap-2"
                  onClick={() => void run({ action: 'moveCheckout', token: migration.token })}>
                  {pending === 'moveCheckout' && <RefreshCwIcon animate size={14} />} Move checkout
                </IconButton>
              </div>
            </section>
          </FadeSlide>
        )}
        {change === 'edit' && repo?.remoteUrl && (
          <FadeSlide key="change" className="mt-3">
            <RepoUrlForm
              value={nextUrl}
              onChange={setNextUrl}
              onSubmit={() => !changeError && setChange('confirm')}
              onCancel={closeChange}
              disabled={locked}
              label="New config repository Git URL or path"
              cancelTooltip="Keep current repository"
            >
              <IconButton
                variant="primary"
                tooltip="Continue"
                disabled={locked || !!changeError}
                onClick={() => setChange('confirm')}
              >
                <ArrowRightIcon size={15} />
              </IconButton>
            </RepoUrlForm>
            <AnimatePresence>
              {nextUrl.trim() && changeError && (
                <FadeSlide key="change-error" className="mt-2 text-rose-300">
                  {changeError}
                </FadeSlide>
              )}
            </AnimatePresence>
          </FadeSlide>
        )}
        {change === 'confirm' && repo?.remoteUrl && (
          <FadeSlide
            key="confirm-change"
            className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3"
          >
            <div role="alertdialog" aria-label="Replace configuration" className="flex items-start gap-2">
              <TriangleAlert size={15} className="mt-0.5 shrink-0 text-amber-300" />
              <div className="min-w-0 space-y-1">
                <p className="text-amber-100">Replace your local agent configuration with</p>
                <p className="break-all font-mono text-[11px] text-white">{nextUrl.trim()}</p>
                <p className="text-slate-400">
                  The current configuration is backed up, and future syncs use the new repository.
                </p>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-end gap-2">
              <IconButton disabled={locked} tooltip="Back" onClick={() => setChange('edit')}>
                <XIcon size={15} />
              </IconButton>
              <IconButton
                aria-busy={pending === 'switch'}
                variant="primary"
                active
                className="gap-2 px-3 font-semibold"
                disabled={locked}
                onClick={() => void switchRepo()}
              >
                <RefreshCwIcon animate={pending === 'switch'} size={14} />
                Replace configuration
              </IconButton>
            </div>
          </FadeSlide>
        )}
        {importing && (
          <FadeSlide key="connect" className="mt-3">
            <RepoUrlForm
              value={url}
              onChange={setUrl}
              onSubmit={() => void primary()}
              onCancel={() => setConnecting(false)}
              disabled={locked}
              label="Config repository Git URL"
              cancelTooltip="Cancel import"
            />
            <p className="mt-2 text-slate-400">
              Import backs up existing configuration and replaces it with the repository contents.
            </p>
          </FadeSlide>
        )}
        {!pending && (pick || state?.message) && (status !== 'current' || state?.approvalExpired) && (
          <FadeSlide key={state?.message} className="mt-2 break-words text-slate-400">
            {pick
              ? 'This repository has no remote. Choose another directory to import a repository.'
              : state?.message}
          </FadeSlide>
        )}
        {feedback && !enableStateSaved && (
          <FadeSlide key={'feedback-' + feedback.message} className="mt-2 break-words">
            <span role="status" className={feedback.ok ? 'text-emerald-300' : 'text-rose-300'}>
              {feedback.message}
            </span>
          </FadeSlide>
        )}
        {sync.preview && (
          <FadeSlide
            key="preview"
            className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-indigo-500/10 p-2"
          >
            <span>Configuration updated on this device.</span>
            <IconButton
              disabled={locked}
              variant="primary"
              className="gap-1.5"
              onClick={() => void onPreview()}
            >
              {planning ? <RefreshCwIcon animate size={14} /> : <EyeIcon size={14} />} Preview harness
              changes
            </IconButton>
          </FadeSlide>
        )}
      </AnimatePresence>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
        <div className="mb-1 flex w-full items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
            <label htmlFor="portable-enable-state" className="font-medium text-slate-200">Sync enable states</label>
            <span role="status" className="text-[11px] text-emerald-300">
              <AnimatePresence mode="wait">
                {feedback && enableStateSaved && (
                  <motion.span
                    key={feedback.message}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.24 }}
                  >
                    {feedback.message}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
          </div>
          <div className="flex items-center gap-2">
            {nextEnableState !== undefined && <RefreshCwIcon animate size={13} />}
            <button
              id="portable-enable-state"
              type="button"
              role="switch"
              aria-checked={syncsEnableState}
              aria-busy={nextEnableState !== undefined}
              disabled={locked || nextEnableState !== undefined}
              onClick={() => void toggleEnableState()}
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-default ${
                syncsEnableState ? 'bg-indigo-500' : 'bg-slate-700'
              }`}
            >
              <motion.span
                layout
                transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white ${
                  syncsEnableState ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>
        <IconButton
          variant="subtle"
          disabled={locked}
          className="gap-2"
          onClick={() => void run({ action: 'save' })}
        >
          <SaveIcon size={14} /> Save locally
        </IconButton>
        <IconButton
          variant="subtle"
          disabled={locked || !repo?.hasManifest}
          className="gap-2"
          onClick={() => void run({ action: 'restoreLocal' })}
        >
          <ArchiveRestoreIcon size={14} /> Restore sources
        </IconButton>
        <IconButton
          tooltip="Change configuration directory"
          disabled={locked}
          onClick={() => void onPickDirectory()}
        >
          <FolderOpenIcon size={15} />
        </IconButton>
        {repo?.branch && <span className="break-all font-mono text-slate-400">{repo.branch}</span>}
        {repo?.hasManifest && <LocationLink path="sources.json" basePath={root} />}
      </div>
      <PortableReview
        state={review === state ? review : undefined}
        root={root}
        sync={sync}
        onClose={() => setReview(undefined)}
        onConflict={setReview}
      />
    </section>
  )
}
