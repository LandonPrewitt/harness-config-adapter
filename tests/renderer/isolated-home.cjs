const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { enableHeadless, headlessEnv } = require('./headless.cjs')

/**
 * Returns a temporary home folder for an Electron test that loads the app in its own process.
 *
 * On Windows, Electron holds files in its profile until it exits, so a test cannot delete its own
 * folder. The first process therefore only runs the test again in a child, removes the folder once
 * the child is gone, and exits with the child's result.
 */
module.exports = function isolatedHome(testFile, prefix) {
  enableHeadless()
  if (process.env.HCA_TEST_HOME) return process.env.HCA_TEST_HOME

  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  const { status, error } = spawnSync(process.execPath, [testFile], {
    env: headlessEnv({ HCA_TEST_HOME: home }), stdio: 'inherit', timeout: 120000
  })
  let exitCode = status ?? 1
  if (error) console.error(error)
  try {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10 })
  } catch (cleanupError) {
    console.error(cleanupError)
    exitCode ||= 1
  }
  process.exit(exitCode)
}
