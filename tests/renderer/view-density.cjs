const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { assertNoVisibleWindows, enableHeadless, headlessEnv } = require('./headless.cjs')

enableHeadless()

const [profile, expected, scenario] = process.argv.slice(2)
const settingsPath = dir => path.join(dir, 'adapter-settings.json')
const readSettings = dir => JSON.parse(fs.readFileSync(settingsPath(dir), 'utf8'))

async function waitFor(condition, description) {
  for (let i = 0; i < 100; i++) {
    if (await condition()) return
    await delay(50)
  }
  throw new Error('Timed out waiting for ' + description)
}

async function checkDensity() {
  const win = BrowserWindow.getAllWindows()[0]
  await new Promise(resolve => win.webContents.once('did-finish-load', resolve))
  assertNoVisibleWindows(BrowserWindow)
  const evaluate = script => win.webContents.executeJavaScript(script)
  const waitForPage = script => waitFor(() => evaluate(script), script)
  const selected = `document.querySelector('[aria-label="View density"] [aria-pressed="true"]')?.ariaLabel`
  async function checkSelected(label) {
    await waitForPage(`document.querySelector('main h1')?.textContent === 'Overview'`)
    await evaluate(`[...document.querySelectorAll('nav button')].find(button => button.textContent.startsWith('Skills')).click()`)
    const centralTab = `[...document.querySelectorAll('main button')].find(button => button.textContent.trim().startsWith('Central ('))`
    await waitForPage(`Boolean(${centralTab})`)
    await evaluate(`${centralTab}.click()`)
    await waitForPage(`Boolean(document.querySelector('[aria-label="View density"]'))`)
    assert.equal(await evaluate(selected), `${label} view`)
  }

  const click = label => `document.querySelector('[aria-label="${label} view"]').click()`
  await checkSelected(expected)
  if (scenario === 'normal-quit') {
    await assert.rejects(evaluate(`window.api.setViewDensity('invalid')`), /Invalid view density/)
    assert.equal(readSettings(profile).viewDensity, 'invalid')
    await evaluate(`(() => {
      void window.api.setAutoSyncOnToggle(false)
      ${click('Compact')}
    })()`)
    await waitForPage(`${selected} === 'Compact view'`)
  } else if (scenario === 'force-quit') {
    assert.match(win.webContents.getURL(), /^http:\/\/127\.0\.0\.1:/)
    assert.equal(await evaluate(`localStorage.getItem('hca:view-density')`), null)
    await evaluate([click('Normal'), click('Compact'), click('Expanded')].join('; '))
    await waitForPage(`${selected} === 'Expanded view'`)
    await waitFor(() => readSettings(profile).viewDensity === 'expanded', 'expanded density to reach disk')
    process.stdout.write('Force quitting\n', () => process.kill(process.pid, 'SIGKILL'))
    await new Promise(() => {})
  } else if (scenario === 'export') {
    assert.match(win.webContents.getURL(), /^file:/)
    await evaluate(`localStorage.setItem('hca:view-density', 'compact')`)
    const reloaded = new Promise(resolve => win.webContents.once('did-finish-load', resolve))
    win.reload()
    await reloaded
    await checkSelected(expected)
    let result
    await waitFor(async () => {
      result = await evaluate(`window.api.syncConfigManifest()`)
      return result.ok || result.message !== 'Synchronization is already running.'
    }, 'startup sync check to finish before exporting manifest')
    assert.equal(result.ok, true, result.message)
  }
}

function testRelaunch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hca-density-'))
  try {
    const centralRoot = path.join(profile, 'central')
    fs.writeFileSync(settingsPath(profile), JSON.stringify({
      centralRoot, onboardingCompleted: true, viewDensity: 'invalid'
    }))

    function launch(expected, scenario) {
      const result = spawnSync(process.execPath, [__filename, profile, expected, scenario], {
        env: headlessEnv({ HOME: profile, USERPROFILE: profile }),
        encoding: 'utf8',
        timeout: 15000
      })
      if (result.error) throw result.error
      if (scenario === 'force-quit') {
        assert.match(result.stdout, /Force quitting/, result.stderr)
        assert.equal(result.signal ?? result.status, process.platform === 'win32' ? 1 : 'SIGKILL')
      } else {
        assert.equal(result.status, 0, result.stderr)
      }
    }

    launch('Normal', 'normal-quit')
    assert.equal(readSettings(profile).viewDensity, 'compact')
    assert.equal(readSettings(profile).autoSyncOnToggle, false)
    launch('Compact', 'force-quit')
    launch('Expanded', 'export')
    const files = fs.readdirSync(centralRoot, { recursive: true })
    assert.ok(files.includes('sources.json'))
    for (const file of files) {
      assert.notEqual(path.basename(file), 'adapter-settings.json')
      const fullPath = path.join(centralRoot, file)
      if (fs.statSync(fullPath).isFile()) assert.doesNotMatch(fs.readFileSync(fullPath, 'utf8'), /viewDensity/)
    }

    const { viewDensity, ...settings } = readSettings(profile)
    fs.writeFileSync(settingsPath(profile), JSON.stringify(settings))
    launch('Compact', 'migrate')
    assert.equal(readSettings(profile).viewDensity, 'compact')
    console.log('Skills → Central density survives quit, force quit and origin changes, stays out of portable files, and migrates legacy preferences')
  } finally {
    fs.rmSync(profile, { recursive: true, force: true })
  }
}

function fail(error) {
  console.error(error)
  app.exit(1)
}

async function runChild() {
  app.setPath('userData', profile)
  delete process.env.ELECTRON_RENDERER_URL
  if (scenario === 'force-quit') {
    const renderer = path.resolve(__dirname, '../../out/renderer')
    const files = new Set(fs.readdirSync(renderer, { recursive: true }))
    const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }
    const server = http.createServer((request, response) => {
      const file = request.url === '/' ? 'index.html' : request.url.slice(1).replaceAll('/', path.sep)
      if (!files.has(file) || !fs.statSync(path.join(renderer, file)).isFile()) {
        response.writeHead(404).end()
        return
      }
      response.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream')
      fs.createReadStream(path.join(renderer, file)).pipe(response)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    process.env.ELECTRON_RENDERER_URL = `http://127.0.0.1:${server.address().port}/`
  }
  require('../../out/main/index.js')
  await app.whenReady()
  await checkDensity()
}

if (profile) {
  runChild().then(() => app.quit(), fail)
} else {
  app.whenReady().then(testRelaunch).then(() => app.quit(), fail)
}
