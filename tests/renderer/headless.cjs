const assert = require('node:assert/strict')

function showTestWindow(env = process.env) {
  return env.HCA_SHOW_TEST_WINDOW === '1'
}

function isHeadless(env = process.env) {
  return env.HCA_HEADLESS === '1' && !showTestWindow(env)
}

/**
 * Enables headless mode for Electron tests by default unless the developer
 * explicitly opts into watching the window via HCA_SHOW_TEST_WINDOW=1.
 */
function enableHeadless(env = process.env) {
  if (!showTestWindow(env)) {
    env.HCA_HEADLESS = '1'
  }
  return env
}

/**
 * Builds an environment object for spawned Electron test child processes,
 * preserving headless mode by default and stripping ELECTRON_RUN_AS_NODE.
 */
function headlessEnv(extra = {}) {
  const env = { ...process.env, ...extra }
  delete env.ELECTRON_RUN_AS_NODE
  return enableHeadless(env)
}

/**
 * Hides the macOS dock icon when running headless renderer-only tests.
 */
function hideDockIfHeadless(app, env = process.env) {
  if (isHeadless(env)) {
    app?.dock?.hide?.()
  }
}

/**
 * Verifies that no BrowserWindow is visible on screen when running headless.
 */
function assertNoVisibleWindows(BrowserWindow, env = process.env) {
  if (!isHeadless(env)) return
  const visible = BrowserWindow.getAllWindows().filter((win) => win.isVisible())
  assert.equal(
    visible.length,
    0,
    `Expected all BrowserWindows to stay hidden in headless mode, found ${visible.length} visible`
  )
}

module.exports = {
  showTestWindow,
  isHeadless,
  enableHeadless,
  headlessEnv,
  hideDockIfHeadless,
  assertNoVisibleWindows
}
