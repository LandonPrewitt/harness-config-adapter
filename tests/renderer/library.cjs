const { app, BrowserWindow } = require('electron')
const path = require('node:path')
const { assertNoVisibleWindows, enableHeadless, hideDockIfHeadless, showTestWindow } = require('./headless.cjs')

enableHeadless()

app.whenReady().then(async () => {
  hideDockIfHeadless(app)
  const showWindow = showTestWindow()
  const win = new BrowserWindow({
    width: 1200, height: 800, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'layout-preload.cjs'),
      additionalArguments: ['--large-library'],
      partition: 'library', backgroundThrottling: false,
      ...(showWindow ? {} : { offscreen: true })
    }
  })
  if (showWindow) win.showInactive()
  assertNoVisibleWindows(BrowserWindow)
  await win.loadFile(path.join(__dirname, '../../out/renderer/index.html'))
  await win.webContents.executeJavaScript(`(async () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const wait = async check => {
      const start = performance.now()
      while (!check()) {
        if (performance.now() - start > 15000) throw Error('Timeout ' + check)
        await frame()
      }
      await frame()
      await frame()
    }
    const open = async (name, ready) => {
      const start = performance.now()
      Array.from(document.querySelectorAll('button')).find(b =>
        (b.querySelector('span.truncate')?.textContent ?? b.textContent).trim() === name).click()
      await wait(ready)
      return Math.round(performance.now() - start)
    }
    const overview = () => document.querySelector('main h1')?.textContent === 'Overview'
    await wait(overview)
    const times = []
    for (let i = 0; i < 3; i++) {
      times.push(await open('Skills', () => document.querySelector('main').textContent.includes('Task 1')))
      if (i < 2) await open('Overview', overview)
    }
    const nodes = document.querySelectorAll('main *').length
    const main = document.querySelector('main')
    const more = () => [...main.querySelectorAll('button')].find(b => b.textContent.includes('Show more ('))
    if (!more() || nodes > 10000) throw Error('Expected a bounded first batch')
    if (main.textContent.includes('file-199.md')) throw Error('Closed file lists were rendered')
    const skill = [...main.querySelectorAll('span')].find(el => el.textContent === 'Task 1')
    skill.click()
    await wait(() => main.textContent.includes('file-199.md'))
    skill.click()
    await wait(() => !main.textContent.includes('file-199.md'))
    more().click()
    await wait(() => more()?.textContent.includes('48 of 1001'))
    const input = main.querySelector('input[type=search]')
    const type = value => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    type('TASK 999')
    await wait(() => main.textContent.includes('Task 999') && !more())
    type('xyz-missing')
    await wait(() => main.textContent.includes('No matches'))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await wait(() => !input.value && more()?.textContent.includes('24 of 1001'))
    return { navigationMs: times, nodes }
  })()`).then(console.log)
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
