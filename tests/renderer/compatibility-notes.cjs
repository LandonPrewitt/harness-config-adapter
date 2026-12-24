const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { assertNoVisibleWindows } = require('./headless.cjs')
const isolatedHome = require('./isolated-home.cjs')

const home = isolatedHome(__filename, 'hca-compatibility-ui-')
process.env.HOME = process.env.USERPROFILE = process.env.APPDATA = home
delete process.env.ELECTRON_RENDERER_URL
app.setPath('userData', home)
const root = path.join(home, 'central')
const plugin = path.join(root, 'plugins', 'caveman')
const registry = path.join(root, 'mcps.json')
const events = { transport: 'sse', url: 'https://example.test/events' }
const writeServers = servers => fs.writeFileSync(registry, JSON.stringify({ version: 1, servers }))

async function checkCompatibilityNotes() {
  fs.mkdirSync(plugin, { recursive: true })
  fs.writeFileSync(path.join(plugin, 'plugin.json'), '{"name":"Caveman"}')
  writeServers({ events })
  fs.writeFileSync(path.join(home, 'adapter-settings.json'), JSON.stringify({
    centralRoot: root, onboardingCompleted: true, viewDensity: 'compact',
    customHarnesses: [
      {
        id: 'test-opencode', name: 'Test OpenCode', skillsPath: path.join(home, 'test-opencode', 'skills'),
        pluginsPath: path.join(home, 'test-opencode', 'plugins'), pluginFormat: 'opencode',
        mcpConfigPath: path.join(home, 'test-opencode', 'opencode.json'), mcpFormat: 'opencode-mcp-json'
      },
      { id: 'no-loader', name: 'No Loader', skillsPath: path.join(home, 'no-loader', 'skills') }
    ]
  }))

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

  const label = name => `document.querySelector('[aria-label="${name}"]')`
  const button = text => `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(text)})`
  const nav = text => `[...document.querySelectorAll('nav button')].find(button => button.textContent.startsWith(${JSON.stringify(text)}))`
  const dialog = label('Sync Preview')
  const pluginReason = 'No supported OpenCode V2 server plugin entrypoint was found.'
  const mcpReason = 'Unsupported MCP transport for opencode-mcp-json'
  const shows = (selector, text) => `${selector}?.textContent.includes(${JSON.stringify(text)})`
  const details = label('Toggle Caveman details')
  const visiblePluginNote = `[...document.querySelectorAll('main li')].some(li => li.textContent.includes(${JSON.stringify(pluginReason)}) && !li.closest('[inert]'))`
  const bodyShows = text => shows('document.body', text)
  const openOverviewPreview = async () => {
    await waitFor(`document.querySelector('main h1')?.textContent === 'Overview'`)
    const previewButtons = `[...document.querySelectorAll('button')].filter(button => button.textContent.trim() === 'Preview & Sync')`
    assert.equal(await evaluate(`${previewButtons}.length`), 1)
    assert.equal(await evaluate(`Boolean(${previewButtons}[0].closest('aside'))`), true)
    await evaluate(`${previewButtons}[0].click()`)
  }

  await openOverviewPreview()
  await waitFor(shows(dialog, 'Everything is up to date'))
  assert.equal(await evaluate(`${button('Up to Date')}.disabled`), true)
  assert.doesNotMatch(await evaluate(`${dialog}.textContent`), /skipped|Caveman|events/i)
  await evaluate(`${dialog}.querySelector('[aria-label="Close"]').click()`)
  await waitFor(`!${dialog}`)

  await evaluate(`${nav('Plugins')}.click()`)
  await waitFor(`Boolean(${details})`)
  assert.equal(await evaluate(visiblePluginNote), false)
  await evaluate(`${details}.click()`)
  await waitFor(visiblePluginNote)
  assert.equal(await evaluate(bodyShows('No Loader: Harness does not support plugins.')), true)
  for (const density of ['Normal', 'Expanded']) {
    await evaluate(`${label(`${density} view`)}.click()`)
    await waitFor(`${label(`${density} view`)}?.getAttribute('aria-pressed') === 'true' && (${visiblePluginNote})`)
  }
  await evaluate(`${label('Toggle Caveman')}.click()`)
  await waitFor(`${label('Toggle Caveman')}?.getAttribute('aria-checked') === 'false' && (${bodyShows('Synced')})`)
  assert.equal(await evaluate(visiblePluginNote), false)
  assert.equal(await evaluate(bodyShows('Needs review')), false)
  await evaluate(`${label('Toggle Caveman')}.click()`)
  await waitFor(visiblePluginNote)

  await evaluate(`${nav('MCP Servers')}.click()`)
  await waitFor(bodyShows(`Test OpenCode: ${mcpReason}`))
  await evaluate(`${nav('Settings')}.click()`)
  await waitFor(`Boolean(${button('Tabular Grid')})`)
  await evaluate(`${button('Tabular Grid')}.click()`)
  await waitFor(`${button('Tabular Grid')}.getAttribute('aria-pressed') === 'true'`)
  await evaluate(`${nav('Overview')}.click()`)
  writeServers({ events, invalid: { transport: 'sse' } })
  fs.mkdirSync(path.join(root, 'skills', 'new'), { recursive: true })
  fs.writeFileSync(path.join(root, 'skills', 'new', 'SKILL.md'), '# New skill')
  await openOverviewPreview()
  await waitFor(shows(dialog, '1 skipped'))
  assert.match(await evaluate(`${dialog}.textContent`), /Invalid MCP URL/)
  assert.doesNotMatch(await evaluate(`${dialog}.textContent`), /Caveman|events|Unsupported MCP transport/)
  await evaluate(`${button('Apply 2 Changes')}.click()`)
  await waitFor(bodyShows('Needs review'))
  await waitFor(bodyShows('Sync Warnings (1)'))
  assert.equal(await evaluate(bodyShows('Invalid MCP URL')), true)
  assert.equal(await evaluate(bodyShows(mcpReason)), false)
}

const timeout = setTimeout(() => {
  console.error('Compatibility notes test timed out')
  finish(1)
}, 20000)
function finish(code) {
  clearTimeout(timeout)
  app.exit(code)
}
checkCompatibilityNotes().then(() => {
  console.log('Compatibility notes stay with plugins and MCP servers; actionable skips still appear in preview and sync warnings.')
  finish(0)
}, error => {
  console.error(error)
  finish(1)
})
