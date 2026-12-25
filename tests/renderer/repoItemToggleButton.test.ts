import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { RepoItemToggleButton } from '../../src/renderer/src/components/ui/RepoItemToggleButton'

describe('RepoItemToggleButton', () => {
  it('renders the add button when disabled and idle', () => {
    const html = renderToStaticMarkup(
      createElement(RepoItemToggleButton, {
        enabled: false,
        addTooltip: 'Add to central skills',
        removeTooltip: 'Remove from central skills',
        onClick: vi.fn()
      })
    )
    expect(html).toContain('aria-label="Add to central skills"')
    expect(html).not.toContain('aria-busy="true"')
    expect(html).not.toContain('animate-spin')
  })

  it('renders a spinning adding state when loading while disabled', () => {
    const html = renderToStaticMarkup(
      createElement(RepoItemToggleButton, {
        enabled: false,
        loading: true,
        addTooltip: 'Add to central skills',
        removeTooltip: 'Remove from central skills',
        addingTooltip: 'Adding to central skills…',
        onClick: vi.fn()
      })
    )
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('data-pending-action="adding"')
    expect(html).toContain('aria-label="Adding to central skills…"')
    expect(html).toContain('animate-spin')
    expect(html).toContain('disabled=""')
  })

  it('renders a spinning removing state when loading while enabled', () => {
    const html = renderToStaticMarkup(
      createElement(RepoItemToggleButton, {
        enabled: true,
        loading: true,
        addTooltip: 'Add to central plugins',
        removeTooltip: 'Remove from central plugins',
        removingTooltip: 'Removing from central plugins…',
        onClick: vi.fn()
      })
    )
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('data-pending-action="removing"')
    expect(html).toContain('aria-label="Removing from central plugins…"')
    expect(html).toContain('animate-spin')
    expect(html).toContain('disabled=""')
  })

  it('renders the checkmark remove button when enabled and idle', () => {
    const html = renderToStaticMarkup(
      createElement(RepoItemToggleButton, {
        enabled: true,
        addTooltip: 'Add to central skills',
        removeTooltip: 'Remove from central skills',
        onClick: vi.fn()
      })
    )
    expect(html).toContain('aria-label="Remove from central skills"')
    expect(html).not.toContain('aria-busy="true"')
    expect(html).not.toContain('animate-spin')
  })
})
