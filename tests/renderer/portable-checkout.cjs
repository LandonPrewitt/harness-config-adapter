const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hca-portable-ui-')))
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
git(home, 'clone', origin, root)
git(root, 'config', 'user.name', 'Portable Config test')
git(root, 'config', 'user.email', 'portable-config@example.org')
fs.mkdirSync(path.join(root, 'agents'))
fs.writeFileSync(path.join(root, 'agents/demo.md'), 'before\n')
git(root, 'add', 'agents/demo.md')
git(root, 'commit', '-m', 'test: seed portable configuration')
git(root, 'push', 'origin', 'main')
const head = git(root, 'rev-parse', 'HEAD')
fs.writeFileSync(path.join(root, 'agents/demo.md'), 'local live edit\n')

async function exercise() {
  const win = BrowserWindow.getAllWindows()[0]
  const evaluate = expression => win.webContents.executeJavaScript(expression)
  const button = label => `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(label)})`
  const ready = label => `${button(label)}?.disabled === false`
  const preview = `document.querySelector('[aria-label="Move Portable Git checkout"]')`
  const card = `document.querySelector('[aria-label="Portable Config"]')`
  async function waitFor(condition) {
    for (let attempt = 0; attempt < 160; attempt++) {
      if (await evaluate(condition)) return
      await delay(50)
    }
    throw new Error('Timed out waiting for ' + condition)
  }
  async function click(label) {
    await waitFor(ready(label))
    await evaluate(`${button(label)}.click()`)
  }
  await click('Settings')
  await click('Review checkout move')
  await waitFor(ready('Move checkout'))
  const text = await evaluate(`${preview}.textContent`)
  for (const value of [checkout, root, origin, 'main', 'Original Git metadata backup']) assert.ok(text.includes(value), value)
  await evaluate(`${preview}.querySelector('[aria-label="Cancel checkout move"]').click()`)
  await waitFor(`!${preview}`)
  assert.equal(fs.existsSync(checkout), false)
  await click('Review checkout move')
  await click('Move checkout')
  await waitFor(`${card}.textContent.includes('Portable Git checkout') && !${button('Review checkout move')}`)
  assert.equal(await evaluate(`${card}.querySelector('[aria-label="Copy path"]') !== null`), true)
  assert.equal(git(origin, 'rev-parse', 'main'), head)
  assert.equal(git(checkout, 'status', '--porcelain'), '')
  assert.equal(fs.readFileSync(path.join(root, 'agents/demo.md'), 'utf8'), 'local live edit\n')
  await waitFor(ready('Upload changes'))
  const reloaded = new Promise(resolve => win.webContents.once('did-finish-load', resolve))
  win.reload()
  await reloaded
  await click('Settings')
  await waitFor(`${card}.textContent.includes('Portable Git checkout')`)
  assert.equal(await evaluate(`!!${button('Review checkout move')}`), false)
  await waitFor(ready('Upload changes'))
  await assert.rejects(evaluate(`window.api.updateCentralRoot(${JSON.stringify(checkout)})`), /live configuration directory/)
  await click('Save locally')
  await waitFor(`${card}.textContent.includes('Synced sources.json')`)
  assert.equal(git(origin, 'rev-parse', 'main'), head)
  await waitFor(ready('Upload changes'))
  await evaluate('window.api.setPortableEnableState(true)')
  assert.equal((await evaluate('window.api.publishConfig()')).ok, true)
  assert.equal(git(origin, 'show', 'main:agents/demo.md'), 'local live edit')
  const other = path.join(home, 'other')
  git(home, 'clone', origin, other)
  git(other, 'config', 'user.name', 'Other machine')
  git(other, 'config', 'user.email', 'other@example.org')
  fs.writeFileSync(path.join(other, 'agents/demo.md'), 'remote edit\n')
  git(other, 'commit', '-am', 'test: edit on other machine')
  git(other, 'push', 'origin', 'main')
  assert.equal((await evaluate('window.api.pullConfigRepo()')).ok, true)
  assert.equal(fs.readFileSync(path.join(root, 'agents/demo.md'), 'utf8'), 'remote edit\n')
  assert.equal(git(checkout, 'status', '--porcelain'), '')
  console.log('Portable Config shows and cancels the real migration preview, preserves pending edits, and hides the action after reloading.')
}

function finish(error) {
  if (error) console.error(error)
  fs.rmSync(home, { recursive: true, force: true })
  app.exit(error ? 1 : 0)
}

require('../../out/main/index.js')
app.whenReady().then(exercise).then(() => finish(), finish)
