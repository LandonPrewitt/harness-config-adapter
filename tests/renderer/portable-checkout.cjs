const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { assertNoVisibleWindows } = require('./headless.cjs')
const isolatedHome = require('./isolated-home.cjs')

const home = isolatedHome(__filename, 'hca-portable-ui-')
const root = path.join(home, '.agents')
const origin = path.join(home, 'origin.git')
const checkout = root + '.portable-config'
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
process.env.HOME = process.env.USERPROFILE = home
process.env.XDG_CONFIG_HOME = path.join(home, '.config')
app.setPath('userData', home)
fs.writeFileSync(path.join(home, 'adapter-settings.json'), JSON.stringify({
  centralRoot: root, onboardingCompleted: true, portableEnableState: false
}))
git(home, 'init', '--bare', '-b', 'main', origin)
const other = path.join(home, 'other')
git(home, 'clone', origin, other)
git(other, 'config', 'user.name', 'Other machine')
git(other, 'config', 'user.email', 'other@example.org')
fs.mkdirSync(path.join(other, 'agents'))
fs.writeFileSync(path.join(other, 'agents/demo.md'), 'before\n')
git(other, 'add', 'agents/demo.md')
git(other, 'commit', '-m', 'test: seed portable configuration')
git(other, 'push', 'origin', 'main')
const head = git(other, 'rev-parse', 'HEAD')

async function exercise() {
  const win = BrowserWindow.getAllWindows()[0]
  assertNoVisibleWindows(BrowserWindow)
  const evaluate = expression => win.webContents.executeJavaScript(expression)
  const button = label => `[...document.querySelectorAll('button')].find(button => (button.querySelector('span.truncate')?.textContent ?? button.textContent).trim() === ${JSON.stringify(label)})`
  const ready = label => `${button(label)}?.disabled === false`
  const card = `document.querySelector('[aria-label="Portable Config"]')`
  async function waitFor(condition) {
    for (let attempt = 0; attempt < 160; attempt++) {
      if (await evaluate(condition)) return
      await delay(50)
    }
    throw new Error('Timed out waiting for ' + condition + ': ' + await evaluate(`${card}?.textContent`))
  }
  async function click(label) {
    await waitFor(ready(label))
    await evaluate(`${button(label)}.click()`)
  }
  await click('Portable Config')
  await click('Connect')
  const urlInput = `document.querySelector('[aria-label="Config repository Git URL"]')`
  await waitFor(urlInput + ' !== null')
  await evaluate(`(() => {
    const input = ${urlInput}
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(origin)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await click('Import config')
  await waitFor(`${card}?.textContent.includes('Portable Git checkout')`)
  git(checkout, 'config', 'user.name', 'Portable Config test')
  git(checkout, 'config', 'user.email', 'portable-config@example.org')
  const readText = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  assert.equal(fs.existsSync(path.join(root, '.git')), false)
  assert.equal(readText(path.join(root, 'agents/demo.md')), 'before\n')
  await waitFor(`${ready('Check for updates')} || ${ready('Upload changes')}`)
  fs.writeFileSync(path.join(root, 'agents/demo.md'), 'local live edit\n')
  assert.equal(await evaluate(`${card}.querySelector('[aria-label="Copy path"]') !== null`), true)
  assert.equal(git(origin, 'rev-parse', 'main'), head)
  assert.equal(git(checkout, 'status', '--porcelain'), '')
  assert.equal(readText(path.join(root, 'agents/demo.md')), 'local live edit\n')
  const reloaded = new Promise(resolve => win.webContents.once('did-finish-load', resolve))
  win.reload()
  await reloaded
  await click('Portable Config')
  await waitFor(`${card}.textContent.includes('Portable Git checkout')`)
  await waitFor(ready('Upload changes'))
  await assert.rejects(evaluate(`window.api.updateCentralRoot(${JSON.stringify(checkout)})`), /live configuration directory/)
  await click('Save locally')
  await waitFor(`${card}.textContent.includes('Synced sources.json')`)
  assert.equal(git(origin, 'rev-parse', 'main'), head)
  await waitFor(ready('Upload changes'))
  await evaluate('window.api.setPortableEnableState(true)')
  assert.equal((await evaluate('window.api.publishConfig()')).ok, true)
  assert.equal(git(origin, 'show', 'main:agents/demo.md'), 'local live edit')
  git(other, 'pull', '--ff-only')
  fs.writeFileSync(path.join(other, 'agents/demo.md'), 'remote edit\n')
  git(other, 'commit', '-am', 'test: edit on other machine')
  git(other, 'push', 'origin', 'main')
  assert.equal((await evaluate('window.api.pullConfigRepo()')).ok, true)
  assert.equal(readText(path.join(root, 'agents/demo.md')), 'remote edit\n')
  assert.equal(git(checkout, 'status', '--porcelain'), '')
  console.log('Portable Config shows the imported checkout after reload and syncs edits without putting Git metadata in the live folder.')
}

function finish(error) {
  if (error) console.error(error)
  app.exit(error ? 1 : 0)
}

require('../../out/main/index.js')
app.whenReady().then(exercise).then(() => finish(), finish)
