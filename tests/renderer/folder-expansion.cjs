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
  await evaluate(`${text('main button', 'Central (2/2)')}.click()`)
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
  await waitFor(`${closed('skills root')} && ${closed('skills nested')} && ${closed('skills deep')} && ${closed('skills other')}`)
  assert.equal(await evaluate(visible(skill)), false)

  const folderLabel = name => text('main span', name)
  const folderHeader = name => `${folderLabel(name)}?.closest('[draggable="true"]')`
  const folderWrapper = name => `${folderHeader(name)}?.parentElement`
  const draggableSkill = `${text('main span', 'Draggable skill')}?.closest('[draggable="true"]')`
  const tabularHeader = text('main div', 'Skill / Group')

  const startDrag = targetExpr => evaluate(`(() => {
    const target = ${targetExpr};
    if (!target) throw new Error('Missing drag source');
    window.__dragTransfer = new DataTransfer();
    target.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: window.__dragTransfer }));
  })()`)
  const dragEvent = (type, targetExpr, relatedExpr = 'null') => evaluate(`(() => {
    const target = ${targetExpr};
    if (!target) throw new Error('Missing drag target for ${type}');
    const relatedTarget = ${relatedExpr};
    target.dispatchEvent(new DragEvent(${JSON.stringify(type)}, {
      bubbles: true,
      cancelable: true,
      dataTransfer: window.__dragTransfer,
      relatedTarget
    }));
  })()`)

  async function verifyDragHoverExpand(styleLabel) {
    assert.equal(await evaluate(`Boolean(${tabularHeader})`), styleLabel === 'Tabular Grid')
    await waitFor(
      `${closed('skills root')} && ${closed('skills nested')} && ${closed('skills deep')} && ${closed('skills other')}`
    )

    // 1. Hovering a collapsed folder and leaving before 300ms does NOT expand it
    await startDrag(draggableSkill)
    await dragEvent('dragover', folderHeader('skills root'))
    await delay(100)
    assert.equal(await evaluate(closed('skills root')), true)
    await dragEvent('dragleave', folderWrapper('skills root'), draggableSkill)
    await delay(350)
    assert.equal(await evaluate(closed('skills root')), true)
    await dragEvent('dragend', draggableSkill)

    // 2. Ending a drag before 300ms cancels the pending timer
    await startDrag(draggableSkill)
    await dragEvent('dragover', folderHeader('skills other'))
    await delay(100)
    assert.equal(await evaluate(closed('skills other')), true)
    await dragEvent('dragend', draggableSkill)
    await delay(350)
    assert.equal(await evaluate(closed('skills other')), true)

    // 3. Dragging a collapsed folder over itself does NOT expand it
    await startDrag(folderHeader('skills other'))
    await dragEvent('dragover', folderHeader('skills other'))
    await delay(400)
    assert.equal(await evaluate(closed('skills other')), true)
    await dragEvent('dragend', folderHeader('skills other'))

    // 4. Holding >= 300ms expands collapsed folder even when internal dragleave fires
    //    with target === currentTarget and an internal relatedTarget, and does not re-collapse
    await startDrag(draggableSkill)
    await dragEvent('dragover', folderWrapper('skills root'))
    await delay(100)
    assert.equal(await evaluate(closed('skills root')), true)
    await dragEvent('dragleave', folderWrapper('skills root'), folderHeader('skills root'))
    await dragEvent('dragleave', folderHeader('skills root'), folderLabel('skills root'))
    await waitFor(`${open('skills root')} && ${closed('skills nested')} && ${visible(folder('skills nested'))}`)
    await dragEvent('dragover', folderHeader('skills root'))
    await delay(350)
    assert.equal(await evaluate(open('skills root')), true)

    // 5. Recursive multi-level expansion: skills root -> skills nested -> skills deep, then drop
    await dragEvent('dragleave', folderHeader('skills root'), folderHeader('skills nested'))
    await dragEvent('dragover', folderHeader('skills nested'))
    await delay(100)
    assert.equal(await evaluate(closed('skills nested')), true)
    await dragEvent('dragleave', folderWrapper('skills nested'), folderLabel('skills nested'))
    await waitFor(`${open('skills nested')} && ${closed('skills deep')} && ${visible(folder('skills deep'))}`)

    await dragEvent('dragleave', folderHeader('skills nested'), folderHeader('skills deep'))
    await dragEvent('dragover', folderHeader('skills deep'))
    await delay(100)
    assert.equal(await evaluate(closed('skills deep')), true)
    await waitFor(open('skills deep'))

    await dragEvent('drop', folderHeader('skills deep'))
    await dragEvent('dragend', draggableSkill)
    await waitFor(
      `window.api.getSettings().then(s => s.assetGroups.skills.assignments['draggable-skill'] === 'deep')`
    )
    assert.equal(await evaluate(`${folderWrapper('skills deep')}.contains(${draggableSkill})`), true)
  }

  await verifyDragHoverExpand('Classic')

  // Drag Draggable skill back to Ungrouped (also verifies UNGROUPED_DROP_TARGET), then switch to Tabular Grid
  const ungroupedZone = `${text('main span', 'Ungrouped')}?.parentElement?.parentElement`
  await startDrag(draggableSkill)
  await waitFor(`Boolean(${ungroupedZone})`)
  await dragEvent('dragover', ungroupedZone)
  await dragEvent('drop', ungroupedZone)
  await dragEvent('dragend', draggableSkill)
  await waitFor(
    `window.api.getSettings().then(s => s.assetGroups.skills.assignments['draggable-skill'] === undefined)`
  )
  await navigate('Settings')
  await waitFor(`Boolean(${text('button span', 'Tabular Grid')})`)
  await evaluate(`${text('button span', 'Tabular Grid')}.closest('button').click()`)
  await waitFor(`${text('button span', 'Tabular Grid')}.closest('button').getAttribute('aria-pressed') === 'true'`)
  await navigate('Skills')
  await waitFor(`Boolean(${tabularHeader})`)
  await evaluate(`${button('Collapse all')}.click()`)

  await verifyDragHoverExpand('Tabular Grid')
}

app.whenReady().then(testFolderExpansion).then(() => app.exit(0), error => {
  console.error(error)
  app.exit(1)
})
