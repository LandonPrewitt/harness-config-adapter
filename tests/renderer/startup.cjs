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
  let windowShown = false
  const bundle = /\/(?:assets\/main-[^/]+\.js|src\/main\.tsx)$/
  session.defaultSession.webRequest.onBeforeRequest((request, done) => {
    if (bundle.test(new URL(request.url).pathname)) {
      notifyBundleRequested(windowShown)
      void bundleAllowed.then(() => done({}))
    } else {
      done({})
    }
  })

  const { promise: firstShow, resolve: notifyShow } = Promise.withResolvers()
  app.once('browser-window-created', (_event, win) => {
    win.once('show', () => {
      windowShown = true
      notifyShow(win)
    })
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
  const iconBounds = { x: Math.floor(width / 2) - 12, y: Math.floor(height / 2) - 24, width: 24, height: 24 }
  async function captureIcon() {
    const pixels = (await win.capturePage(iconBounds)).toBitmap()
    const ink = Buffer.alloc(pixels.length / 4)
    for (let i = 0; i < pixels.length; i += 4) {
      ink[i / 4] = Number(pixels[i] > pixels[i + 2] + 30 && pixels[i] > 150)
    }
    assert.ok(ink.includes(1), 'the visible frame has the indigo icon')
    return ink
  }
  await captureIcon()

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
  const spin = `document.getElementById('startup-status').getAnimations({ subtree: true })
    .find(animation => animation.animationName === 'startup-spin')`
  async function checkStage(label) {
    waitingFor = `the ${label} stage`
    while (await evaluate(`document.getElementById('startup-label').textContent`) !== label) await delay(50)
    assert.equal(await evaluate(visible), true)
  }
  assert.equal(await evaluate(visible), true)
  assert.equal(await evaluate(`(() => {
    const status = document.querySelector('[role="status"]')
    window.startupAnimation = ${spin}
    return status.textContent.trim() === 'Starting app…' && !!window.startupAnimation && !document.getElementById('root').hasChildNodes()
  })()`), true)
  waitingFor = 'motion while Starting app… is visible and the renderer is busy'
  await debuggerClient.sendCommand('Runtime.enable')
  const { promise: rendererBusy, resolve: notifyRendererBusy } = Promise.withResolvers()
  let rendererFinished = false
  debuggerClient.on('message', (_event, method, params) => {
    if (method !== 'Runtime.consoleAPICalled') return
    if (params.args[0]?.value === 'startup test: busy') notifyRendererBusy()
    if (params.args[0]?.value === 'startup test: idle') rendererFinished = true
  })
  await evaluate(`setTimeout(() => {
    console.debug('startup test: busy')
    const until = performance.now() + 1000
    while (performance.now() < until) {}
    console.debug('startup test: idle')
  }, 0)`)
  await rendererBusy
  const busyFrame = await captureIcon()
  await delay(120)
  const nextBusyFrame = await captureIcon()
  assert.equal(rendererFinished, false, 'both frames were captured while the renderer was busy')
  assert.notDeepEqual(nextBusyFrame, busyFrame, 'the icon visibly rotates during Starting app…')

  waitingFor = 'the renderer bundle request'
  assert.equal(await bundleRequested, true, 'the window is shown before the React bundle is requested')
  await checkStage('Starting app…')
  allowBundle()
  await checkStage('Loading settings…')
  settings.resolve()
  await checkStage('Checking harnesses…')
  assert.equal(await evaluate(`${spin} === window.startupAnimation`), true)
  await debuggerClient.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
  })
  assert.equal(await evaluate(`!(${spin})`), true)
  assert.equal(await evaluate(visible), true)

  scan.resolve()
  await checkStage('Preparing workspace…')
  workspace.resolve()
  waitingFor = 'Overview to render'
  while (!await evaluate(`document.querySelector('main h1')?.textContent === 'Overview'`)) await delay(50)
  assert.equal(await evaluate(visible), false)
  console.log('The icon is visible on the first frame and rotates during Starting app… while the renderer is busy; the indicator persists until Overview renders')
}

function finish(error) {
  clearTimeout(timeout)
  if (error) console.error(error)
  fs.rmSync(profile, { recursive: true, force: true })
  app.exit(error ? 1 : 0)
}

const timeout = setTimeout(() => finish(new Error(`Timed out waiting for ${waitingFor}`)), 15000)
app.whenReady().then(testStartup).then(() => finish(), finish)
