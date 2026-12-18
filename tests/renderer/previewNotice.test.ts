import { describe, expect, it } from 'vitest'
import { keepsPreviewNotice } from '../../src/renderer/src/usePortableSync'

describe('harness preview notice after a sync', () => {
  it('goes away when the preview is dismissed, including when there is nothing to apply', () => {
    expect(keepsPreviewNotice()).toBe(false)
  })

  it('goes away once the previewed changes apply cleanly', () => {
    expect(keepsPreviewNotice({ errors: [] })).toBe(false)
  })

  it('stays while harness changes failed to apply', () => {
    expect(keepsPreviewNotice({ errors: [{ itemId: 'skill', message: 'denied' }] })).toBe(true)
  })
})
