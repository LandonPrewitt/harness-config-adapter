const { app, BrowserWindow, ipcMain, session } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { assertNoVisibleWindows, enableHeadless, headlessEnv, isHeadless } = require('./headless.cjs')

enableHeadless()

// Chromium holds the profile open until Electron exits on Windows.
if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hca-startup-'))
  try {
    const { spawnSync } = require('node:child_process')
    const env = headlessEnv({ HCA_STARTUP_PROFILE: profile })
    const child = spawnSync(require('electron'), [__filename], { env, stdio: 'inherit' })
    if (child.error) throw child.error
    process.exitCode = child.status ?? 1
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
  return
}

const profile = process.env.HCA_STARTUP_PROFILE
if (!profile) throw Error('Run this test with npm run test:startup')
process.env.HOME = process.env.USERPROFILE = process.env.APPDATA = process.env.XDG_CONFIG_HOME = profile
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
const portableRequests = []
let waitingFor = 'Electron to be ready'
ipcMain.handle = function (channel, handler) {
  if (channel === 'configRepo:portableSync') {
    return handle.call(this, channel, (_event, request) => {
      const { promise, resolve } = Promise.withResolvers()
      portableRequests.push({ request, resolve })
      return promise
    })
  }
  const allowed = startupRequests.get(channel)
  if (!allowed) return handle.call(this, channel, handler)
  return handle.call(this, channel, async (...args) => {
    await allowed
    return handler(...args)
  })
}

async function testPortableConfig(evaluate) {
  const lastSync = Date.UTC(2025, 0, 1)
  const card = `document.querySelector('[aria-label="Portable Config"]')`
  const checkButton = `${card}.querySelector('button[aria-label="Check for updates"]')`
  const portableNav = `document.querySelector('[data-tour="nav-portable"]')`
  const button = label => `[...document.querySelectorAll('button')].find(button => (button.querySelector('span.truncate')?.textContent ?? button.textContent).trim() === ${JSON.stringify(label)})`
  const click = label => evaluate(`${button(label)}.click()`)
  let answered = 0
  async function reply(request, status, extra = {}) {
    waitingFor = `Portable Config IPC call ${answered + 1} (${request.action})`
    while (portableRequests.length <= answered) await delay(25)
    const call = portableRequests[answered++]
    assert.deepEqual(call.request, request)
    const checkedAt = Date.UTC(2025, 0, 2, answered)
    call.resolve({ status, message: '', lastSync, token: `comparison-${answered}`,
      local: [], remote: [], localChanges: [], remoteChanges: [], conflicts: [],
      ...(status === 'error' ? {} : { checkedAt }), ...extra })
    return checkedAt
  }
  async function waitFor(condition) {
    waitingFor = condition
    while (!await evaluate(condition)) await delay(25)
  }
  async function ready(label) {
    await waitFor(`${button(label)}?.disabled === false`)
  }

  const check = { action: 'check' }
  await waitFor(`${portableNav} != null`)
  waitingFor = 'the initial check before opening Portable Config'
  while (portableRequests.length === 0) await delay(25)
  await click('Portable Config')
  await waitFor(`${card}?.textContent.includes('Checking')`)
  assert.equal(await evaluate(`${card}.textContent.includes('Last checked')`), false)
  await reply(check, 'push')
  const checkedAt = await reply(check, 'push')
  await ready('Upload changes')
  assert.equal(await evaluate(`${portableNav}.querySelector('[data-portable-status="push"][data-portable-tone="amber"]') !== null`), true)
  assert.equal(await evaluate(`${portableNav}.querySelector('[data-portable-status="push"]').textContent.trim()`), '')
  assert.equal(await evaluate(`document.querySelector('[data-portable-cta-indicator="push"]') !== null`), true)
  assert.equal(await evaluate(`${card}.querySelector('time').dateTime`), new Date(checkedAt).toISOString())
  assert.equal(await evaluate(`${card}.textContent.includes('Last synced ' + new Date(${lastSync}).toLocaleString())`), true)

  await evaluate(`${checkButton}.click()`)
  await reply(check, 'review', { token: 'review-plan' })
  await ready('Review changes')
  assert.equal(await evaluate(`${portableNav}.querySelector('[data-portable-status="review"]') !== null`), true)
  await click('Review changes')
  await ready('Combine changes')
  await click('Combine changes')
  await reply({ action: 'review', token: 'review-plan' }, 'pull', {
    approvalExpired: true, message: 'Configuration changed. Review the latest status before continuing.'
  })
  await ready('Get updates')
  assert.equal(await evaluate(`${card}.textContent.includes('Configuration changed.')`), true)
  await waitFor(`!${button('Combine changes')}`)
  assert.equal(portableRequests.length, 4, 'stale approval uses the returned status without repeating the check or acting on it')

  await click('Overview')
  await waitFor(`!${card}`)
  await click('Portable Config')
  const reopenedAt = await reply(check, 'pull')
  await ready('Get updates')
  await evaluate(`${checkButton}.click()`)
  await reply(check, 'error', { message: 'Repository is unavailable.' })
  await ready('Retry')
  assert.equal(await evaluate(`${portableNav}.querySelector('[data-portable-status="error"]') !== null`), true)
  assert.equal(await evaluate(`${card}.querySelector('time').dateTime`), new Date(reopenedAt).toISOString())
  assert.equal(await evaluate(`!${checkButton}`), true)

  await click('Retry')
  await reply(check, 'push', { token: 'upload-plan' })
  await ready('Upload changes')
  await click('Upload changes')
  await waitFor(`${card}.textContent.includes('Uploading')`)
  await click('Overview')
  await waitFor(`!${card}`)
  await click('Portable Config')
  await waitFor(`${card}?.textContent.includes('Uploading')`)
  await reply({ action: 'push', token: 'upload-plan' }, 'current')
  await waitFor(`${portableNav}.querySelector('[data-portable-out-of-sync]') === null`)
  assert.equal(await evaluate(`${portableNav}.querySelector('[data-portable-status="current"][data-portable-tone="emerald"]') !== null`), true)
  await reply(check, 'pull')
  await ready('Get updates')
  assert.equal(await evaluate(`${portableNav}.querySelector('[data-portable-status="pull"]') !== null`), true)
  console.log('Portable Config checks at startup and on Portable Config entry, shows sidebar indicators, refreshes pending changes, and safely replaces a stale approval')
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

  const headless = isHeadless()
  const { promise: firstShow, resolve: notifyShow } = Promise.withResolvers()
  app.once('browser-window-created', (_event, win) => {
    const onPresented = () => {
      if (windowShown) return
      windowShown = true
      notifyShow(win)
    }
    if (headless) {
      win.once('ready-to-show', onPresented)
      win.webContents.once('paint', onPresented)
    } else {
      win.once('show', onPresented)
    }
  })
  require('../../out/main/index.js')
  // The actual main process registers its startup callback on app.whenReady().
  await app.whenReady()
  ipcMain.handle = handle
  assert.equal(BrowserWindow.getAllWindows()[0].isVisible(), false)
  waitingFor = headless ? 'the first offscreen frame' : 'the window to show'
  const win = await firstShow
  assertNoVisibleWindows(BrowserWindow)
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
  waitingFor = 'Overview to render before repository status resolves'
  while (!await evaluate(`document.querySelector('main h1')?.textContent === 'Overview'`)) await delay(50)
  assert.equal(await evaluate(visible), false)
  workspace.resolve()
  console.log('The icon is visible on the first frame and rotates during Starting app… while the renderer is busy; the indicator persists until Overview renders')
  await testPortableConfig(evaluate)
}

function finish(error) {
  clearTimeout(timeout)
  if (error) console.error(error)
  app.exit(error ? 1 : 0)
}

const timeout = setTimeout(() => finish(new Error(`Timed out waiting for ${waitingFor}`)), 15000)
app.whenReady().then(testStartup).then(() => finish(), finish)
