const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { assertNoVisibleWindows, enableHeadless, headlessEnv } = require('./headless.cjs')

enableHeadless()

const profile = process.argv[2]
const skillPath = home => path.join(home, '.config', 'opencode', 'skills', 'local.md')

async function checkDeletion() {
  app.setPath('userData', profile)
  delete process.env.ELECTRON_RENDERER_URL
  require('../../out/main/index.js')
  await app.whenReady()
  const win = BrowserWindow.getAllWindows()[0]
  await new Promise(resolve => win.webContents.once('did-finish-load', resolve))
  assertNoVisibleWindows(BrowserWindow)
  const evaluate = script => win.webContents.executeJavaScript(script)
  async function waitFor(script) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(script)) return
      await delay(50)
    }
    throw new Error('Timed out waiting for ' + script)
  }

  const source = skillPath(profile)
  const toolbar = label => `document.querySelector('[aria-label="${label}"]')`
  const button = label => `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === '${label}')`
  const dialog = `document.querySelector('[role="dialog"][aria-label="Delete discovered item"]')`
  const deleteIcon = toolbar('Delete local.md from OpenCode')

  await waitFor(`document.querySelector('main h1')?.textContent === 'Overview'`)
  await evaluate(`[...document.querySelectorAll('nav button')].find(button => button.textContent.startsWith('Skills')).click()`)
  await waitFor(`Boolean(${button('Discovered (1)')})`)
  await evaluate(`${button('Discovered (1)')}.click()`)
  await waitFor(`Boolean(${deleteIcon})`)
  await evaluate(`${deleteIcon}.click()`)
  await waitFor(`${dialog}?.textContent.includes('local.md') && ${dialog}?.textContent.includes('OpenCode')`)
  assert.match(await evaluate(`${dialog}.textContent`), /recovery folder/)
  assert.equal(await evaluate('document.activeElement.textContent.trim()'), 'Cancel')
  await evaluate(`${button('Cancel')}.click()`)
  await waitFor(`!${dialog}`)
  assert.equal(fs.readFileSync(source, 'utf8'), '# Local fixture\n')
  assert.equal(await evaluate(`document.activeElement === ${deleteIcon}`), true)

  await evaluate(`${deleteIcon}.click()`)
  await waitFor(`Boolean(${dialog})`)
  fs.appendFileSync(source, '\nChanged since confirmation.\n')
  await evaluate(`${button('Delete')}.click()`)
  await waitFor(`${dialog}?.querySelector('[role="alert"]')?.textContent.includes('changed')`)
  assert.equal(await evaluate(`Boolean(${deleteIcon})`), true)
  assert.equal(fs.existsSync(source), true)
  await evaluate(`${button('Cancel')}.click()`)
  await waitFor(`!${dialog}`)

  await evaluate(`${toolbar('Refresh from disk')}.click()`)
  await waitFor(`!${toolbar('Refresh from disk')}?.disabled && Boolean(${deleteIcon})`)
  await evaluate(`${toolbar('Ignore (keep local in harness)')}.click()`)
  await waitFor(`Boolean(${button('Hidden (1)')})`)
  await evaluate(`${button('Hidden (1)')}.click()`)
  await waitFor(`Boolean(${deleteIcon})`)
  await evaluate(`${deleteIcon}.click()`)
  await waitFor(`Boolean(${dialog})`)
  await evaluate(`${button('Delete')}.click()`)
  await waitFor(`!${dialog} && !${deleteIcon} && !${button('Hidden (1)')} && Boolean(${button('Discovered (0)')})`)
  assert.equal(fs.existsSync(source), false)
  const backup = fs.readdirSync(path.dirname(source)).find(name => name.startsWith('.hca-deleted-'))
  assert.match(fs.readFileSync(path.join(path.dirname(source), backup, 'local.md'), 'utf8'), /Changed since confirmation/)
}

if (profile) {
  checkDeletion().then(() => app.quit(), error => {
    console.error(error)
    app.exit(1)
  })
} else {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hca-delete-ui-')))
  try {
    fs.mkdirSync(path.dirname(skillPath(home)), { recursive: true })
    fs.writeFileSync(skillPath(home), '# Local fixture\n')
    fs.writeFileSync(path.join(home, 'adapter-settings.json'), JSON.stringify({
      centralRoot: path.join(home, 'central'), onboardingCompleted: true, autoSyncOnToggle: false
    }))
    const result = spawnSync(process.execPath, [__filename, home], {
      env: headlessEnv({ HOME: home, USERPROFILE: home, APPDATA: home }),
      encoding: 'utf8', timeout: 20000
    })
    if (result.error) throw result.error
    assert.equal(result.status, 0, result.stderr)
    console.log('Discovered deletion names the item and harness, supports cancellation, reports stale changes, and removes only after a successful delete.')
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10 })
  }
  app.exit(process.exitCode ?? 0)
}
