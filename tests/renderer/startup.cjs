const { app, BrowserWindow, ipcMain, session } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hca-startup-'))
process.env.HOME = process.env.USERPROFILE = profile
app.setPath('userData', profile)
fs.writeFileSync(path.join(profile, 'adapter-settings.json'), JSON.stringify({
  centralRoot: path.join(profile, 'central'), onboardingCompleted: true
}))

const settings = Promise.withResolvers()
const scan = Promise.withResolvers()
const workspace = Promise.withResolvers()
const startupRequests = new Map([
  ['settings:get', settings.promise],
  ['sync:scan', scan.promise],
  ['configRepo:status', workspace.promise]
])
const handle = ipcMain.handle
let waitingFor = 'Electron to be ready'
ipcMain.handle = function (channel, handler) {
  const allowed = startupRequests.get(channel)
  if (!allowed) return handle.call(this, channel, handler)
  return handle.call(this, channel, async (...args) => {
    await allowed
    return handler(...args)
  })
}

async function testStartup() {
  const { promise: bundleAllowed, resolve: allowBundle } = Promise.withResolvers()
  const { promise: bundleRequested, resolve: notifyBundleRequested } = Promise.withResolvers()
  const bundle = /\/(?:assets\/main-[^/]+\.js|src\/main\.tsx)$/
  session.defaultSession.webRequest.onBeforeRequest((request, done) => {
    if (bundle.test(new URL(request.url).pathname)) {
      notifyBundleRequested()
      void bundleAllowed.then(() => done({}))
    } else {
      done({})
    }
  })

  const { promise: firstShow, resolve: notifyShow } = Promise.withResolvers()
  app.once('browser-window-created', (_event, win) => {
    win.once('show', () => notifyShow(win))
  })
  require('../../out/main/index.js')
  // The actual main process registers its startup callback on app.whenReady().
  await app.whenReady()
  ipcMain.handle = handle
  assert.equal(BrowserWindow.getAllWindows()[0].isVisible(), false)
  waitingFor = 'the window to show'
  const win = await firstShow
  waitingFor = 'the first frame capture'
  const [width, height] = win.getContentSize()
  const frame = await win.capturePage({ x: Math.floor(width / 2) - 60, y: Math.floor(height / 2) - 24, width: 120, height: 48 })
  assert.ok(frame.toBitmap().some((blue, i, pixels) => i % 4 === 0 && blue > pixels[i + 2] + 30 && blue > 150),
    'first visible frame has the indigo icon')

  // DevTools can evaluate while requests are held; executeJavaScript waits for the page to load.
  const debuggerClient = win.webContents.debugger
  debuggerClient.attach()
  const evaluate = async expression => {
    const { result, exceptionDetails } = await debuggerClient.sendCommand('Runtime.evaluate', {
      expression, returnByValue: true
    })
    assert.equal(exceptionDetails, undefined)
    return result.value
  }
  const visible = `document.getElementById('startup-status').checkVisibility()`
  async function checkStage(label) {
    waitingFor = `the ${label} stage`
    while (await evaluate(`document.getElementById('startup-label').textContent`) !== label) await delay(50)
    assert.equal(await evaluate(visible), true)
  }
  assert.equal(await evaluate(visible), true)
  assert.equal(await evaluate(`(() => {
    const status = document.querySelector('[role="status"]')
    window.startupAnimation = status.querySelector('svg').getAnimations()[0]
    return status.textContent.trim() === 'Starting app…' && !!window.startupAnimation && !document.getElementById('root').hasChildNodes()
  })()`), true)

  waitingFor = 'the renderer bundle request'
  await bundleRequested
  allowBundle()
  await checkStage('Loading settings…')
  settings.resolve()
  await checkStage('Checking harnesses…')
  assert.equal(await evaluate(`document.querySelector('#startup-status svg').getAnimations()[0] === window.startupAnimation`), true)
  await debuggerClient.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
  })
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('#startup-status svg')).animationName`), 'none')
  assert.equal(await evaluate(visible), true)

  scan.resolve()
  await checkStage('Preparing workspace…')
  workspace.resolve()
  waitingFor = 'Overview to render'
  while (!await evaluate(`document.querySelector('main h1')?.textContent === 'Overview'`)) await delay(50)
  assert.equal(await evaluate(visible), false)
  console.log('The first visible frame shows the startup indicator before the renderer loads, through the scan, and until Overview renders')
}

function finish(error) {
  clearTimeout(timeout)
  if (error) console.error(error)
  fs.rmSync(profile, { recursive: true, force: true })
  app.exit(error ? 1 : 0)
}

const timeout = setTimeout(() => finish(new Error(`Timed out waiting for ${waitingFor}`)), 15000)
app.whenReady().then(testStartup).then(() => finish(), finish)
