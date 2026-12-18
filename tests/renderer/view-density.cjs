const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

const [profile, expected, next] = process.argv.slice(2)

async function checkDensity() {
  const win = BrowserWindow.getAllWindows()[0]
  await new Promise(resolve => win.webContents.once('did-finish-load', resolve))
  const evaluate = script => win.webContents.executeJavaScript(script)
  async function waitFor(condition) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(condition)) return
      await delay(50)
    }
    throw new Error('Timed out waiting for ' + condition)
  }

  const selected = `document.querySelector('[aria-label="View density"] [aria-pressed="true"]')?.ariaLabel`
  async function checkSelected(label) {
    await waitFor(`document.querySelector('main h1')?.textContent === 'Overview'`)
    await evaluate(`[...document.querySelectorAll('nav button')].find(button => button.textContent.startsWith('Harnesses')).click()`)
    await waitFor(`document.querySelector('[aria-label="View density"]')`)
    assert.equal(await evaluate(selected), `${label} view`)
  }

  await checkSelected(expected)
  if (!next) {
    await evaluate(`localStorage.setItem('hca:view-density', 'invalid')`)
    const reloaded = new Promise(resolve => win.webContents.once('did-finish-load', resolve))
    win.reload()
    await reloaded
    assert.equal(await evaluate(`localStorage.getItem('hca:view-density')`), 'invalid')
    await checkSelected('Normal')
    return
  }

  await evaluate(`document.querySelector('[aria-label="${next} view"]').click()`)
  await waitFor(`${selected} === '${next} view'`)
  // Force quit shortly after selection, before Chromium normally flushes localStorage.
  await delay(100)
  process.stdout.write('Force quitting\n', () => process.kill(process.pid, 'SIGKILL'))
}

function testRelaunch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hca-density-'))
  try {
    fs.writeFileSync(path.join(profile, 'adapter-settings.json'), JSON.stringify({
      centralRoot: path.join(profile, 'central'), onboardingCompleted: true
    }))

    function launch(expected, next) {
      const args = next ? [expected, next] : [expected]
      const result = spawnSync(process.execPath, [__filename, profile, ...args], {
        env: { ...process.env, HOME: profile, USERPROFILE: profile },
        encoding: 'utf8',
        timeout: 15000
      })
      if (result.error) throw result.error
      if (next) {
        assert.match(result.stdout, /Force quitting/, result.stderr)
        assert.equal(result.signal ?? result.status, process.platform === 'win32' ? 1 : 'SIGKILL')
      } else {
        assert.equal(result.status, 0, result.stderr)
      }
    }

    launch('Normal', 'Compact')
    launch('Compact', 'Expanded')
    launch('Expanded', 'Normal')
    launch('Normal')
    console.log('View density persists across force quit and relaunch')
  } finally {
    fs.rmSync(profile, { recursive: true, force: true })
  }
}

function fail(error) {
  console.error(error)
  app.exit(1)
}

if (profile) {
  app.setPath('userData', profile)
  delete process.env.ELECTRON_RENDERER_URL
  require('../../out/main/index.js')
  app.whenReady().then(checkDensity).then(() => app.quit(), fail)
} else {
  app.whenReady().then(testRelaunch).then(() => app.quit(), fail)
}
