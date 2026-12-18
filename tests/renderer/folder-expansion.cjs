const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

async function testFolderExpansion() {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'folder-expansion-preload.cjs'),
      partition: 'folder-expansion-test',
      backgroundThrottling: false
    }
  })
  const evaluate = script => win.webContents.executeJavaScript(script).catch(error => {
    throw new Error(`Could not evaluate: ${script}`, { cause: error })
  })
  async function waitFor(condition) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(condition)) return
      await delay(50)
    }
    throw new Error('Timed out waiting for ' + condition)
  }

  const button = label => `document.querySelector('button[aria-label="${label}"]')`
  const text = (selector, label) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].find(el => el.textContent.trim() === ${JSON.stringify(label)})`
  const folder = name => `${text('main span', name)}?.closest('[draggable="true"]')?.querySelector('button[aria-expanded]')`
  const open = name => `${folder(name)}?.getAttribute('aria-expanded') === 'true'`
  const closed = name => `${folder(name)}?.getAttribute('aria-expanded') === 'false'`
  const visible = element => `Boolean(${element} && !${element}.closest('[inert], [aria-hidden="true"]'))`
  const skill = text('main span', 'Fixture skill')
  const files = text('main span', 'Files (1)')
  const navigate = label => evaluate(`${text('button span', label)}.closest('button').click()`)
  const renderer = path.join(__dirname, '../../out/renderer/index.html')
  await win.loadFile(renderer)
  await waitFor(`Boolean(${text('button span', 'Skills')})`)

  const sections = [
    ['skills', 'Skills'], ['instructions', 'Instructions'], ['agents', 'Agents'],
    ['mcps', 'MCP Servers'], ['plugins', 'Plugins']
  ]
  const legacyKeys = sections.map(([section]) => `hca:collapsed-groups:${section}`)
  await evaluate(`${JSON.stringify(legacyKeys)}.forEach(key => localStorage.setItem(key, '{}'))`)

  for (const [section, label] of sections) {
    await navigate(label)
    await waitFor(`${closed(`${section} root`)} && ${closed(`${section} other`)}`)
  }
  await navigate('Skills')
  await waitFor(closed('skills root'))
  assert.equal(await evaluate(visible(skill)), false)
  assert.equal(await evaluate(`${folder('skills nested')}.closest('[inert]') !== null`), true)
  await evaluate(`${folder('skills root')}.focus()`)
  win.webContents.focus()
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' })
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' })
  await waitFor(`${open('skills root')} && ${closed('skills nested')}`)
  await evaluate(`${folder('skills nested')}.click()`)
  await waitFor(`${open('skills nested')} && ${visible(skill)}`)

  await evaluate(`${text('main button', 'Git Repos (0)')}.click()`)
  await waitFor(`!${folder('skills root')}`)
  await evaluate(`${text('main button', 'Central (1/1)')}.click()`)
  await waitFor(`${open('skills root')} && ${open('skills nested')} && ${closed('skills other')}`)
  await navigate('Instructions')
  await waitFor(closed('instructions root'))
  await navigate('Skills')
  await waitFor(`${open('skills root')} && ${open('skills nested')} && ${closed('skills other')}`)

  await evaluate(`${button('Collapse all')}.click()`)
  await waitFor(`${closed('skills root')} && ${closed('skills nested')} && ${closed('skills other')}`)
  await evaluate(`${button('Expand all')}.click()`)
  await waitFor(`${open('skills root')} && ${open('skills nested')} && ${open('skills other')} && ${visible(skill)}`)
  assert.equal(await evaluate(visible(files)), false)
  await evaluate(`${skill}.click()`)
  await waitFor(visible(files))
  await evaluate(`${button('Collapse all')}.click()`)
  await waitFor(`${closed('skills root')} && !${visible(files)}`)
  await evaluate(`${button('Expand all')}.click()`)
  await waitFor(visible(files))

  await evaluate(`${folder('skills root')}.click()`)
  await waitFor(closed('skills root'))
  await evaluate(`${folder('skills root')}.closest('[draggable="true"]').querySelector('button[aria-label="New subgroup"]').click()`)
  const newGroupName = `document.querySelector('input[placeholder^="New subgroup"]')`
  await waitFor(`${open('skills root')} && document.activeElement === ${newGroupName}`)
  await evaluate(`(() => {
    const input = ${newGroupName};
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'New nested folder');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  await evaluate(`${newGroupName}.form.requestSubmit()`)
  await waitFor(`${open('skills root')} && ${closed('New nested folder')}`)

  assert.deepEqual(
    await evaluate(`${JSON.stringify(legacyKeys)}.map(key => localStorage.getItem(key))`),
    sections.map(() => '{}')
  )
  await win.loadFile(renderer)
  await waitFor(`Boolean(${text('button span', 'Skills')})`)
  await navigate('Skills')
  await waitFor(`${closed('skills root')} && ${closed('skills nested')} && ${closed('skills other')}`)
  assert.equal(await evaluate(visible(skill)), false)
}

app.whenReady().then(testFolderExpansion).then(() => app.exit(0), error => {
  console.error(error)
  app.exit(1)
})
