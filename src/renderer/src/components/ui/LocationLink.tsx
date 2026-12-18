import React, { useEffect, useState } from 'react'
import { CopyUrlButton } from './ClipboardButtons'
import { Tooltip } from './Tooltip'

type LocationProps = (
  | { path: string; url?: never; basePath?: string; displayPath?: string }
  | { url: string; path?: never; basePath?: never; displayPath?: never }
) & { hideCopy?: boolean; wrap?: boolean }

export function LocationLink({ path, url, basePath, displayPath, hideCopy, wrap }: LocationProps): React.JSX.Element {
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const label = url ?? path
  const separator = basePath && /^[A-Za-z]:\\|^\\\\/.test(basePath) ? '\\' : '/'
  const value = basePath
    ? label === '.' ? basePath : basePath.replace(/[\\/]+$/, '') + separator + label.replaceAll('/', separator)
    : label
  const action = url ? 'Open in browser' : 'Show in file manager'
  const wrapping = wrap ? (displayPath === undefined ? 'whitespace-normal break-all' : 'whitespace-pre-wrap break-all') : 'truncate'

  useEffect(() => {
    if (!failed) return
    const timer = window.setTimeout(() => setFailed(false), 2500)
    return () => window.clearTimeout(timer)
  }, [failed])

  async function open(): Promise<void> {
    if (pending) return
    setPending(true)
    setFailed(false)
    try {
      if (url) await window.api.openExternalUrl(url, 'web')
      else await window.api.openPathInExplorer(value)
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <span
      className="relative z-10 inline-flex min-w-0 max-w-full items-center gap-1 align-middle"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
      }}
    >
      <Tooltip className="min-w-0" content={<span className="break-all">{action} · {value}</span>}>
        <button
          type="button"
          aria-label={action + ' ' + value}
          aria-busy={pending}
          onClick={() => void open()}
          className={`min-w-0 cursor-pointer text-left underline-offset-2 transition-colors hover:text-indigo-300 hover:underline focus-visible:text-indigo-300 active:text-indigo-200 ${wrapping}`}
        >
          {displayPath ?? label}
        </button>
      </Tooltip>
      {pending && <span className="size-3 shrink-0 animate-spin rounded-full border border-indigo-400 border-t-transparent" />}
      {failed && <span role="alert" className="shrink-0 text-rose-300">Could not open</span>}
      {!hideCopy && <CopyUrlButton url={value} tooltip={url ? 'Copy URL' : 'Copy path'} size="xs" iconSize={13} />}
    </span>
  )
}
