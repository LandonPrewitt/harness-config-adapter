const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

async function testLayout() {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'layout-preload.cjs'),
      partition: 'layout-test',
      backgroundThrottling: false
    }
  })
  const evaluate = script => win.webContents.executeJavaScript(script)
  async function waitFor(condition) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(condition)) return
      await delay(50)
    }
    throw new Error('Timed out waiting for ' + condition)
  }

  await win.loadFile(path.join(__dirname, '../../out/renderer/index.html'))
  for (const page of ['Overview', 'Settings']) {
    if (page === 'Settings') {
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Settings').click()`)
      await waitFor(`document.querySelector('main h1')?.textContent === 'Settings'`)
      await evaluate(`document.querySelector('button[aria-label="Portable Config options"]').click()`)
      const toggle = `document.getElementById('portable-enable-state')`
      const checked = enabled => `${toggle}?.getAttribute('aria-checked') === '${enabled}'`
      await waitFor(`${checked(true)} && !${toggle}.disabled`)
      await evaluate(`${toggle}.click()`)
      await waitFor(`${checked(false)} && ${toggle}.getAttribute('aria-busy') === 'true'`)
      await evaluate(`window.api.finishPortableEnableStateSave(true)`)
      await waitFor(`${checked(false)} && !${toggle}.disabled && document.body.textContent.includes('Enable states stay on this device.')`)
      await evaluate(`${toggle}.click()`)
      await waitFor(`${checked(true)} && ${toggle}.getAttribute('aria-busy') === 'true'`)
      await evaluate(`window.api.finishPortableEnableStateSave(false)`)
      await waitFor(`${checked(false)} && !${toggle}.disabled && document.body.textContent.includes('Could not save options.')`)
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Compatibility Ledger')).click()`)
      await waitFor(`document.querySelector('main table tbody tr')?.offsetWidth > 0`)
    } else {
      await waitFor(`document.querySelector('main h1')?.textContent === 'Overview'`)
    }

    for (const width of [1634, 960, 2200]) {
      win.setContentSize(width, 800)
      await waitFor(`innerWidth === ${width}`)
      const result = await evaluate(`(() => {
        const main = document.querySelector('main')
        const label = [...main.querySelectorAll('div, h2')].find(el => el.textContent === 'Central Directory')
        const card = label.closest('.rounded-xl').getBoundingClientRect()
        const padding = parseFloat(getComputedStyle(main).paddingLeft)
        const left = main.getBoundingClientRect().left
        return {
          overflow: main.scrollWidth - main.clientWidth,
          leftGap: card.left - left - padding,
          rightGap: left + main.clientWidth - padding - card.right
        }
      })()`)
      console.log(page, width, result)
      assert.deepEqual(result, { overflow: 0, leftGap: 0, rightGap: 0 })
    }
  }
}

app.whenReady().then(testLayout).then(() => app.exit(0), error => {
  console.error(error)
  app.exit(1)
})
