import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const {
  assertNoVisibleWindows,
  enableHeadless,
  headlessEnv,
  hideDockIfHeadless,
  isHeadless,
  showTestWindow
} = require('./renderer/headless.cjs') as {
  showTestWindow: (env?: Record<string, string | undefined>) => boolean
  isHeadless: (env?: Record<string, string | undefined>) => boolean
  enableHeadless: (env?: Record<string, string | undefined>) => Record<string, string | undefined>
  headlessEnv: (extra?: Record<string, string | undefined>) => Record<string, string | undefined>
  hideDockIfHeadless: (
    app?: { dock?: { hide?: () => void } },
    env?: Record<string, string | undefined>
  ) => void
  assertNoVisibleWindows: (
    BrowserWindow: { getAllWindows: () => Array<{ isVisible: () => boolean }> },
    env?: Record<string, string | undefined>
  ) => void
}

describe('Electron headless test helper', () => {
  it('enables headless mode by default and respects HCA_SHOW_TEST_WINDOW=1 opt-out', () => {
    const env: Record<string, string | undefined> = {}
    enableHeadless(env)
    expect(env.HCA_HEADLESS).toBe('1')
    expect(isHeadless(env)).toBe(true)
    expect(showTestWindow(env)).toBe(false)

    const visibleEnv: Record<string, string | undefined> = { HCA_SHOW_TEST_WINDOW: '1' }
    enableHeadless(visibleEnv)
    expect(visibleEnv.HCA_HEADLESS).toBeUndefined()
    expect(isHeadless(visibleEnv)).toBe(false)
    expect(showTestWindow(visibleEnv)).toBe(true)

    expect(isHeadless({ HCA_HEADLESS: '1', HCA_SHOW_TEST_WINDOW: '1' })).toBe(false)
  })

  it('builds child environments with HCA_HEADLESS=1 and strips ELECTRON_RUN_AS_NODE', () => {
    const prevRunAsNode = process.env.ELECTRON_RUN_AS_NODE
    const prevShow = process.env.HCA_SHOW_TEST_WINDOW
    try {
      process.env.ELECTRON_RUN_AS_NODE = '1'
      delete process.env.HCA_SHOW_TEST_WINDOW
      const childEnv = headlessEnv({ HOME: '/tmp/test-home' })
      expect(childEnv.HCA_HEADLESS).toBe('1')
      expect(childEnv.HOME).toBe('/tmp/test-home')
      expect('ELECTRON_RUN_AS_NODE' in childEnv).toBe(false)
    } finally {
      if (prevRunAsNode === undefined) delete process.env.ELECTRON_RUN_AS_NODE
      else process.env.ELECTRON_RUN_AS_NODE = prevRunAsNode
      if (prevShow === undefined) delete process.env.HCA_SHOW_TEST_WINDOW
      else process.env.HCA_SHOW_TEST_WINDOW = prevShow
    }
  })

  it('asserts no windows are visible when headless and skips when showing windows', () => {
    const hiddenWindow = { isVisible: () => false }
    const visibleWindow = { isVisible: () => true }

    expect(() =>
      assertNoVisibleWindows({ getAllWindows: () => [hiddenWindow] }, { HCA_HEADLESS: '1' })
    ).not.toThrow()

    expect(() =>
      assertNoVisibleWindows({ getAllWindows: () => [hiddenWindow, visibleWindow] }, { HCA_HEADLESS: '1' })
    ).toThrow(/Expected all BrowserWindows to stay hidden in headless mode/)

    expect(() =>
      assertNoVisibleWindows(
        { getAllWindows: () => [visibleWindow] },
        { HCA_HEADLESS: '1', HCA_SHOW_TEST_WINDOW: '1' }
      )
    ).not.toThrow()
  })

  it('hides the macOS dock only when headless', () => {
    const hide = vi.fn()
    hideDockIfHeadless({ dock: { hide } }, { HCA_HEADLESS: '1', HCA_SHOW_TEST_WINDOW: '1' })
    expect(hide).not.toHaveBeenCalled()

    hideDockIfHeadless({ dock: { hide } }, { HCA_HEADLESS: '1' })
    expect(hide).toHaveBeenCalledTimes(1)
  })
})
