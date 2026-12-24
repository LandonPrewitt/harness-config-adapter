import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import {
  ConfirmDeleteModal,
  ConfirmDeleteProvider,
  useConfirmDelete
} from '../../src/renderer/src/components/ui/ConfirmDeleteModal'

// The real dialog renders through a portal, which isn't available during server rendering.
vi.mock('../../src/renderer/src/components/ui/MotionPrimitives', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/renderer/src/components/ui/MotionPrimitives')>()),
  AnimatedModal: ({
    open,
    ariaLabel,
    children
  }: React.PropsWithChildren<{ open: boolean; ariaLabel?: string }>) =>
    open ? createElement('div', { role: 'dialog', 'aria-label': ariaLabel }, children) : null
}))

describe('ConfirmDeleteModal', () => {
  it('renders nothing when closed', () => {
    const markup = renderToStaticMarkup(
      createElement(ConfirmDeleteModal, {
        open: false,
        title: 'Delete skill?',
        description: 'Remove demo-skill.',
        onCancel: vi.fn(),
        onConfirm: vi.fn()
      })
    )
    expect(markup).toBe('')
  })

  it('renders title, description, custom confirm label, and safe Cancel button when open', () => {
    const markup = renderToStaticMarkup(
      createElement(ConfirmDeleteModal, {
        open: true,
        title: 'Unlink skill?',
        description: createElement('span', null, 'Remove demo-skill from central skills.'),
        confirmLabel: 'Unlink',
        onCancel: vi.fn(),
        onConfirm: vi.fn()
      })
    )
    expect(markup).toContain('role="dialog"')
    expect(markup).toContain('aria-label="Unlink skill?"')
    expect(markup).toContain('Unlink skill?')
    expect(markup).toContain('Remove demo-skill from central skills.')
    expect(markup).toContain('>Cancel</button>')
    expect(markup).toContain('>Unlink</button>')
  })

  it('renders error alert and busy spinner state', () => {
    const markup = renderToStaticMarkup(
      createElement(ConfirmDeleteModal, {
        open: true,
        title: 'Delete agent?',
        description: 'Delete reviewer.',
        busy: true,
        error: 'Permission denied',
        onCancel: vi.fn(),
        onConfirm: vi.fn()
      })
    )
    expect(markup).toContain('aria-busy="true"')
    expect(markup).toContain('role="status"')
    expect(markup).toContain('aria-label="Deleting"')
    expect(markup).toContain('role="alert"')
    expect(markup).toContain('Permission denied')
  })

  it('never silently bypasses confirmation if useConfirmDelete is invoked without a provider', () => {
    const onConfirm = vi.fn()
    let captured: ReturnType<typeof useConfirmDelete> | null = null
    function Probe(): null {
      captured = useConfirmDelete()
      return null
    }
    renderToStaticMarkup(createElement(Probe))
    expect(() =>
      captured?.({
        title: 'Delete?',
        description: 'Test',
        onConfirm
      })
    ).toThrow(/ConfirmDeleteProvider/)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('provides a callable confirm opener inside ConfirmDeleteProvider', () => {
    let captured: ReturnType<typeof useConfirmDelete> | null = null
    function Probe(): null {
      captured = useConfirmDelete()
      return null
    }
    renderToStaticMarkup(createElement(ConfirmDeleteProvider, null, createElement(Probe)))
    expect(typeof captured).toBe('function')
  })
})
