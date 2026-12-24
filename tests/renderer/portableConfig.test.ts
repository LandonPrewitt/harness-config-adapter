import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ConfigRepoStatus, PortableSyncState } from '../../src/shared/ipc'
import { PortableConfig } from '../../src/renderer/src/components/PortableConfig'
import { PortableReview } from '../../src/renderer/src/components/PortableReview'
import type { PortableSync } from '../../src/renderer/src/usePortableSync'

// The real dialog renders through a portal, which isn't available during server rendering.
vi.mock('../../src/renderer/src/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/renderer/src/components/ui')>()),
  AnimatedModal: ({ open, children }: React.PropsWithChildren<{ open: boolean }>) => (open ? children : null)
}))

function model(status: PortableSyncState['status']): PortableSync {
  return {
    state: {
      status,
      token: 'snapshot',
      lastSync: 12345,
      message: 'Details',
      local: ['local.json'],
      remote: ['remote.json'],
      localChanges: [{ path: 'local.json', status: 'modified', localPath: 'local.json' }],
      remoteChanges: [{ path: 'remote.json', status: 'added' }],
      conflicts: []
    },
    feedback: undefined,
    busy: null,
    lastChecked: undefined,
    preview: false,
    run: vi.fn(),
    clearPreview: vi.fn()
  }
}

function card(sync: PortableSync, repo: ConfigRepoStatus | null = null, enableState = true) {
  return renderToStaticMarkup(
    createElement(PortableConfig, {
      sync,
      repo,
      root: '/config',
      enableState,
      onPickDirectory: vi.fn(),
      onPreview: vi.fn(),
      planning: false
    })
  )
}

describe('Portable Config', () => {
  it.each([
    ['disconnected', 'Connect'],
    ['current', 'Check for updates'],
    ['push', 'Upload changes'],
    ['pull', 'Get updates'],
    ['review', 'Review changes'],
    ['conflict', 'Resolve conflicts'],
    ['restore', 'Restore sources'],
    ['error', 'Retry']
  ] as const)('offers the next action for %s', (status, label) => {
    const markup = card(model(status))
    expect(markup).toContain(label)
    expect(markup).toContain('Last synced')
    expect(markup).not.toContain('Preview harness changes')
    expect(markup.includes('aria-label="Check for updates"')).toBe(
      ['push', 'pull', 'review', 'conflict', 'restore'].includes(status)
    )
  })

  it('explains local Git changes only when the latest completed check is synced', () => {
    const note = 'Git has local changes outside Portable Config.'
    const sync = model('current')
    expect(card(sync)).not.toContain(note)
    sync.state!.hasLocalGitChanges = false
    expect(card(sync)).not.toContain(note)
    sync.state!.hasLocalGitChanges = true
    const markup = card(sync)
    expect(markup).toContain('Synced')
    expect(markup).toContain('Check for updates')
    expect(markup).toContain(note)
    expect(card({ ...sync, busy: 'check' })).not.toContain(note)
    sync.state!.status = 'push'
    expect(card(sync)).not.toContain(note)
    expect(card(sync)).toContain('Upload changes')
  })

  it('offers a different directory when cloning here would fail', () => {
    expect(card(model('disconnected'), { isGitRepo: true } as ConfigRepoStatus)).toContain(
      'Choose directory'
    )
  })
  it('reflects the device setting in the options switch', () => {
    expect(card(model('current'))).toMatch(/id="portable-enable-state"[^>]+aria-checked="true"/)
    expect(card(model('current'), null, false)).toMatch(/id="portable-enable-state"[^>]+aria-checked="false"/)
  })

  it('shows the repository, copy control and optional harness preview', () => {
    const markup = card({ ...model('current'), preview: true }, {
      remoteUrl: 'git@github.com:example/config.git'
    } as ConfigRepoStatus)
    expect(markup).toContain('href="https://github.com/example/config"')
    expect(markup).toContain('Copy Git URL')
    expect(markup).toContain('Preview harness changes')
  })

  it('offers to change the repository only once one is connected', () => {
    const connected = card(model('current'), {
      remoteUrl: 'https://github.com/example/config.git'
    } as ConfigRepoStatus)
    expect(connected).toContain('Change repository')
    expect(card(model('disconnected'))).not.toContain('Change repository')
  })

  it('renders a top-level page heading when standalone', () => {
    const markup = renderToStaticMarkup(
      createElement(PortableConfig, {
        sync: model('current'),
        repo: null,
        root: '/config',
        enableState: true,
        onPickDirectory: vi.fn(),
        onPreview: vi.fn(),
        planning: false,
        standalone: true
      })
    )
    expect(markup).toContain('<h1 class="text-xl font-semibold text-white">Portable Config</h1>')
    expect(markup).toContain('Repository Sync')
    expect(markup).toContain('aria-label="Portable Config"')
  })

  it('shows both sets of changes before offering to combine them', () => {
    const sync = model('review')
    const markup = renderToStaticMarkup(
      createElement(PortableReview, {
        sync,
        state: sync.state,
        root: '/config',
        onClose: vi.fn(),
        onConflict: vi.fn()
      })
    )
    expect(markup).toContain('local.json')
    expect(markup).toContain('remote.json')
    expect(markup).toContain('Show in file manager /config/local.json')
    expect(markup).not.toContain('Show in file manager /config/remote.json')
    expect(markup).toContain('Modified')
    expect(markup).toContain('Added')
    expect(markup).toContain('Combine changes')
  })

  it('offers manual editing only for editable conflicts and requires a choice per file', () => {
    const sync = model('conflict')
    sync.state!.conflicts = [
      { path: 'a', local: null, remote: 'updated', editable: true },
      { path: 'b', local: 'opaque', remote: 'opaque', editable: false }
    ]
    const markup = renderToStaticMarkup(
      createElement(PortableReview, {
        sync,
        state: sync.state,
        root: '/config',
        onClose: vi.fn(),
        onConflict: vi.fn()
      })
    )
    expect(markup).toContain('Deleted')
    expect(markup).toContain('2 unresolved')
    expect(markup.match(/Edit manually/g)).toHaveLength(1)
    expect(markup).not.toContain('opaque')
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<button).)*Apply choices/s)
  })
})
