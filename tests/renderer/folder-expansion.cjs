const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { assertNoVisibleWindows, enableHeadless, hideDockIfHeadless } = require('./headless.cjs')

enableHeadless()

async function testFolderExpansion() {
  hideDockIfHeadless(app)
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
  assertNoVisibleWindows(BrowserWindow)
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
  const search = 'document.querySelector("main input[type=search]")'
  await evaluate(`${search}.focus()`)
  win.webContents.focus()
  await win.webContents.insertText('Fixture skill')
  await waitFor(`${open('skills root')} && ${open('skills nested')} && ${visible(skill)}`)
  await evaluate(`${search}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await waitFor(`${closed('skills root')} && ${closed('skills nested')}`)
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
  assertNoVisibleWindows(BrowserWindow)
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

  // Move Draggable skill back to Ungrouped so fixture-skill stays in nested and draggable-skill is ungrouped
  await startDrag(draggableSkill)
  await waitFor(`Boolean(${ungroupedZone})`)
  await dragEvent('dragover', ungroupedZone)
  await dragEvent('drop', ungroupedZone)
  await dragEvent('dragend', draggableSkill)
  await waitFor(
    `window.api.getSettings().then(s => s.assetGroups.skills.assignments['draggable-skill'] === undefined)`
  )

  const setAppearance = async style => {
    await navigate('Settings')
    await waitFor(`Boolean(${text('button span', style)})`)
    await evaluate(`${text('button span', style)}.closest('button').click()`)
    await waitFor(`${text('button span', style)}.closest('button').getAttribute('aria-pressed') === 'true'`)
  }
  const setDensity = async density => {
    const densityBtn = button(`${density} view`)
    await waitFor(`Boolean(${densityBtn})`)
    await evaluate(`${densityBtn}.click()`)
    await waitFor(`${densityBtn}.getAttribute('aria-pressed') === 'true'`)
  }
  const assertDraggableBounds = async context => {
    const result = await evaluate(`(() => {
      const draggables = [...document.querySelectorAll('main [draggable="true"]')]
      let visibleCount = 0
      const violations = []
      for (const dragEl of draggables) {
        const dragRect = dragEl.getBoundingClientRect()
        if (dragRect.width === 0 && dragRect.height === 0) continue
        visibleCount++
        for (const desc of dragEl.querySelectorAll('*')) {
          if (desc.getClientRects().length === 0) continue
          const r = desc.getBoundingClientRect()
          if (r.width === 0 && r.height === 0) continue
          const tol = 1
          if (
            r.top < dragRect.top - tol ||
            r.bottom > dragRect.bottom + tol ||
            r.left < dragRect.left - tol ||
            r.right > dragRect.right + tol
          ) {
            violations.push({
              dragText: dragEl.textContent.trim().slice(0, 40),
              dragRect: { top: dragRect.top, bottom: dragRect.bottom, left: dragRect.left, right: dragRect.right, height: dragRect.height },
              descTag: desc.tagName,
              descRect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }
            })
          }
        }
      }
      return { visibleCount, violations }
    })()`)
    assert.ok(result.visibleCount > 0, `${context}: expected at least one visible draggable element`)
    assert.deepEqual(result.violations, [], `${context}: draggable descendants protruded outside draggable bounds`)
  }
  const assertClosedCollapsiblesZeroHeight = async context => {
    const violations = await evaluate(`(() => {
      const out = []
      const panels = [...document.querySelectorAll('main [aria-hidden="true"].overflow-hidden')]
      for (const panel of panels) {
        const panelHeight = panel.getBoundingClientRect().height
        if (panelHeight > 0.5) {
          out.push({ kind: 'panel', panelHeight, text: panel.textContent.trim().slice(0, 40) })
        }
        for (const desc of panel.querySelectorAll('*')) {
          const r = desc.getBoundingClientRect()
          if (desc.getClientRects().length > 0 || r.height > 0.5) {
            out.push({ kind: 'descendant', tag: desc.tagName, height: r.height, rects: desc.getClientRects().length })
          }
        }
      }
      return { panelCount: panels.length, out }
    })()`)
    assert.ok(violations.panelCount > 0, `${context}: expected at least one closed Collapsible panel`)
    assert.deepEqual(violations.out, [], `${context}: closed Collapsible had non-zero layout height or protruding descendants`)
  }

  // Verify draggable bounds & Collapsible lifecycle (initial closed mount -> open -> close)
  // across Skills & Plugins in both Tabular Grid and Classic (Compact, Normal, Expanded)
  for (const style of ['Tabular Grid', 'Classic']) {
    await setAppearance(style)
    for (const [sectionLabel, itemName, drawerText, drawerButtonText] of [
      ['Skills', 'Draggable skill', 'Files (2)', null],
      ['Plugins', 'Fixture plugin', 'bundled-skill', 'Contents']
    ]) {
      for (const density of ['Compact', 'Normal', 'Expanded']) {
        await navigate(sectionLabel)
        await waitFor(`document.querySelector('main h1')?.textContent === ${JSON.stringify(sectionLabel)}`)
        await setDensity(density)
        // Freshly mount the section view in this density so initial-closed Collapsible (initial={false}) is verified
        await navigate('Overview')
        await waitFor(`document.querySelector('main h1')?.textContent === 'Overview'`)
        await navigate(sectionLabel)
        await waitFor(`document.querySelector('main h1')?.textContent === ${JSON.stringify(sectionLabel)}`)

        const context = `${style} / ${sectionLabel} / ${density}`
        const itemRow = `${text('main span', itemName)}?.closest('[draggable="true"]')`
        const drawerNode = text('main span', drawerText)
        const drawerPanel = style === 'Tabular Grid' || density === 'Compact'
          ? `${itemRow}?.nextElementSibling`
          : `${itemRow}?.querySelector('.overflow-hidden[aria-hidden]')`

        await waitFor(`Boolean(${itemRow}) && Boolean(${drawerPanel})`)

        assert.equal(await evaluate(`Boolean(${drawerNode})`), false, context)
        // 1. Initial closed mount: 0 height, zero protruding descendants, bounded draggables
        assert.equal(await evaluate(`${drawerPanel}.getAttribute('aria-hidden')`), 'true', `${context}: expected initial closed`)
        await assertClosedCollapsiblesZeroHeight(`${context} (initial closed)`)
        await assertDraggableBounds(`${context} (initial closed)`)

        // 2. Shift/Ctrl click in compact row modes selects without toggling expand
        if (style === 'Tabular Grid' || density === 'Compact') {
          await evaluate(`${itemRow}.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))`)
          await waitFor(`Boolean(${itemRow}.style.boxShadow)`)
          assert.equal(
            await evaluate(`${drawerPanel}.getAttribute('aria-hidden')`),
            'true',
            `${context}: Ctrl+Click should select without toggling expand`
          )
          await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
          await waitFor(`!${itemRow}.style.boxShadow`)
        }

        // 3. Toggle open: smooth open to >20px height & opacity 1, draggables stay bounded
        const toggleTrigger =
          style === 'Classic' && density !== 'Compact' && drawerButtonText
            ? text('main button', drawerButtonText)
            : itemRow
        await evaluate(`${toggleTrigger}.click()`)
        await waitFor(
          `Boolean(${drawerNode}) && ${drawerPanel}.getAttribute('aria-hidden') === 'false' && ${drawerPanel}.getBoundingClientRect().height > 20 && Number(getComputedStyle(${drawerPanel}).opacity) === 1`
        )
        await assertDraggableBounds(`${context} (expanded)`)

        // In Tabular Grid & Classic Compact, drawer is outside draggable and clicking inside drawer does not collapse it
        if (style === 'Tabular Grid' || density === 'Compact') {
          assert.equal(
            await evaluate(`${itemRow}.contains(${drawerPanel})`),
            false,
            `${context}: expanded drawer should not be inside draggable row`
          )
          await evaluate(`${drawerNode}.click()`)
          await delay(80)
          assert.equal(
            await evaluate(`${drawerPanel}.getAttribute('aria-hidden')`),
            'false',
            `${context}: clicking inside expanded drawer should not toggle row collapse`
          )
        }

        // 4. Toggle closed: settles back to 0 height with zero laid-out descendants & bounded draggables
        await evaluate(`${toggleTrigger}.click()`)
        await waitFor(
          `${drawerPanel}.getAttribute('aria-hidden') === 'true' && ${drawerPanel}.getBoundingClientRect().height === 0 && !${drawerNode}`
        )
        await assertClosedCollapsiblesZeroHeight(`${context} (after close)`)
        await assertDraggableBounds(`${context} (after close)`)
      }
    }
  }

  // Verify collapsing a folder prunes multi-selected hidden items & clears range anchor
  await setAppearance('Tabular Grid')
  await navigate('Skills')
  await waitFor(`Boolean(${tabularHeader})`)
  await setDensity('Compact')
  await evaluate(`${button('Collapse all')}.click()`)
  await waitFor(`${closed('skills root')} && ${closed('skills nested')} && ${closed('skills other')}`)

  // Expand skills root & skills nested so both Fixture skill and Draggable skill are visible
  await evaluate(`${folder('skills root')}.click()`)
  await waitFor(open('skills root'))
  await evaluate(`${folder('skills nested')}.click()`)
  await waitFor(`${open('skills nested')} && ${visible(skill)}`)

  const fixtureRow = `${skill}?.closest('[draggable="true"]')`
  const beforeMultiDrag = await evaluate(`window.api.getSettings().then(s => JSON.parse(JSON.stringify(s.assetGroups.skills)))`)
  assert.equal(beforeMultiDrag.assignments['fixture-skill'], 'nested')
  assert.equal(beforeMultiDrag.assignments['draggable-skill'], undefined)

  // Multi-select Fixture skill (inside nested folder) + Draggable skill (ungrouped)
  await evaluate(`${fixtureRow}.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))`)
  await evaluate(`${draggableSkill}.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))`)
  await waitFor(`Boolean(${fixtureRow}.style.boxShadow) && Boolean(${draggableSkill}.style.boxShadow)`)

  // Collapse skills nested -> Fixture skill leaves visibleItemIds and must be pruned from selection
  await evaluate(`${folder('skills nested')}.click()`)
  await waitFor(closed('skills nested'))
  await waitFor(`Boolean(${draggableSkill}.style.boxShadow)`)

  // Drag Draggable skill to skills other -> ONLY draggable-skill should move
  await startDrag(draggableSkill)
  await dragEvent('dragover', folderHeader('skills other'))
  await dragEvent('drop', folderHeader('skills other'))
  await dragEvent('dragend', draggableSkill)
  await waitFor(`window.api.getSettings().then(s => s.assetGroups.skills.assignments['draggable-skill'] === 'other')`)

  const afterMultiDrag = await evaluate(`window.api.getSettings().then(s => JSON.parse(JSON.stringify(s.assetGroups.skills)))`)
  assert.deepEqual(afterMultiDrag.groups, beforeMultiDrag.groups, 'Groups should be untouched by single-item drag')
  assert.deepEqual(
    afterMultiDrag.assignments,
    { ...beforeMultiDrag.assignments, 'draggable-skill': 'other' },
    'Only the single visible dragged skill should change assignment after collapsing a folder with selected items'
  )

  // Also verify lastSelectedIdRef range anchor is cleared when its folder collapses
  await evaluate(`${folder('skills nested')}.click()`)
  await waitFor(`${open('skills nested')} && ${visible(skill)}`)
  await evaluate(`${fixtureRow}.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))`)
  await waitFor(`Boolean(${fixtureRow}.style.boxShadow)`)
  await evaluate(`${folder('skills nested')}.click()`)
  await waitFor(closed('skills nested'))
  await evaluate(`${folder('skills nested')}.click()`)
  await waitFor(`${open('skills nested')} && ${visible(skill)}`)
  await evaluate(`${draggableSkill}.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }))`)
  await waitFor(`Boolean(${draggableSkill}.style.boxShadow)`)
  assert.equal(await evaluate(`Boolean(${fixtureRow}.style.boxShadow)`), false, 'Cleared anchor should not Shift-select previously hidden skill')

  await startDrag(draggableSkill)
  await waitFor(`Boolean(${ungroupedZone})`)
  await dragEvent('dragover', ungroupedZone)
  await dragEvent('drop', ungroupedZone)
  await dragEvent('dragend', draggableSkill)
  await waitFor(`window.api.getSettings().then(s => s.assetGroups.skills.assignments['draggable-skill'] === undefined)`)
  const afterAnchorTest = await evaluate(`window.api.getSettings().then(s => s.assetGroups.skills.assignments)`)
  assert.equal(afterAnchorTest['fixture-skill'], 'nested', 'Neighboring skill inside folder must remain untouched')
}

app.whenReady().then(testFolderExpansion).then(() => app.exit(0), error => {
  console.error(error)
  app.exit(1)
})
