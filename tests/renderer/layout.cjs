const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { assertNoVisibleWindows, enableHeadless, hideDockIfHeadless } = require('./headless.cjs')

enableHeadless()

async function testDiscoveredNavigation(evaluate, waitFor) {
  const heading = `document.querySelector('main h1')`
  const mainText = `document.querySelector('main').textContent`
  const banner = `document.querySelector('button[aria-label="View & transfer discovered items"]')`
  const clickButton = (text, selector = 'button') => evaluate(`
    [...document.querySelectorAll(${JSON.stringify(selector)})].find(
      button => (button.querySelector('span.truncate')?.textContent ?? button.textContent).trim() === ${JSON.stringify(text)}
    ).click()
  `)
  const openOverview = async () => {
    await clickButton('Overview')
    await waitFor(`${heading}?.textContent === 'Overview'`)
  }
  const setDiscoveredKinds = async kinds => {
    await evaluate(`window.api.setDiscoveredKinds(${JSON.stringify(kinds)})`)
    await evaluate(`document.querySelector('button[aria-label="Refresh from disk"]').click()`)
    await waitFor(`${mainText}.includes('${kinds.length} pre-existing item')`)
  }

  await openOverview()
  await setDiscoveredKinds(['mcp', 'skill'])
  await clickButton('Skills')
  await waitFor(`${heading}?.textContent === 'Skills' && !${mainText}.includes('Local skill 1')`)
  await clickButton('Git Repos (0)', 'main button')
  await waitFor(`${mainText}.includes('No cloned repositories')`)
  await openOverview()
  await evaluate(`${banner}.click()`)
  await waitFor(`${heading}?.textContent === 'Skills' && ${mainText}.includes('Local skill 1')`)
  await openOverview()
  await clickButton('Skills')
  await waitFor(`${heading}?.textContent === 'Skills' && !${mainText}.includes('Local skill 1')`)

  await openOverview()
  await setDiscoveredKinds(['plugin'])
  await evaluate(`${banner}.click()`)
  await waitFor(`${heading}?.textContent === 'Plugins' && ${mainText}.includes('Local plugin 0')`)

  const inlineSections = [
    ['mcp', 'MCP Servers', 4],
    ['agent', 'Agents', 5],
    ['instruction', 'Global Instructions', 6]
  ]
  for (const [kind, page, count] of inlineSections) {
    await openOverview()
    await setDiscoveredKinds(Array(count).fill(kind))
    await evaluate(`${banner}.click()`)
    await waitFor(`${heading}?.textContent === '${page}' && ${mainText}.includes('Found in Harnesses (${count})')`)
    const position = await evaluate(`(() => {
      const main = document.querySelector('main')
      const found = [...main.querySelectorAll('h2')].find(el => el.textContent === 'Found in Harnesses (${count})')
      const viewport = main.getBoundingClientRect()
      const section = found.getBoundingClientRect()
      return { scrollTop: main.scrollTop, top: section.top - viewport.top, bottom: viewport.bottom - section.bottom }
    })()`)
    assert.ok(
      position.scrollTop > 0 && position.top >= 0 && position.bottom >= 0,
      `${page} did not scroll to the Discovered section: ${JSON.stringify(position)}`
    )
  }
}

async function testCentralPluginOrigins(evaluate, waitFor) {
  await evaluate(`[...document.querySelectorAll('button')].find(button => button.querySelector('span.truncate')?.textContent === 'Plugins').click()`)
  await waitFor(`document.querySelector('main h1')?.textContent === 'Plugins'`)

  const origin = 'https://example.org/team/plugin.git'
  const link = `document.querySelector('main a[href="https://example.org/team/plugin"]')`
  const copy = `button[aria-label="Copy Git URL"]`
  const card = name => `document.querySelector('main button[aria-label="Toggle ${name}"]').closest('.rounded-xl')`
  const checkBadges = async (repoLabel) => {
    const header = name => `[...document.querySelectorAll('main span')].find(span => span.textContent === '${name}').parentElement`
    const badge = `[...${header('Source plugin')}.children].find(el => el.textContent === '${repoLabel}')`
    await waitFor(`Boolean(${badge})`)
    assert.doesNotMatch(await evaluate(`${header('Source plugin')}.textContent`), /claude-code/)
    assert.doesNotMatch(await evaluate(`${header('SSH plugin')}.textContent`), /opencode/)
    assert.deepEqual(await evaluate(`(() => {
      const badge = ${badge}
      const icon = badge.querySelector('svg[aria-hidden="true"]')
      const { width, height } = icon.getBoundingClientRect()
      return {
        size: [Math.round(width), Math.round(height)],
        nodes: [...icon.querySelectorAll('circle')].map(node => [node.cx.baseVal.value, node.cy.baseVal.value]),
        inheritsColor: getComputedStyle(icon).stroke === getComputedStyle(badge).color
      }
    })()`), { size: [10, 10], nodes: [[4, 3], [12, 5]], inheritsColor: true }, repoLabel)
  }
  await checkBadges('repo: source')
  assert.equal(await evaluate(`${link}?.textContent`), origin)
  assert.equal(await evaluate(`document.querySelector('main a[href="https://example.org/team/ssh"]').textContent`), 'git@example.org:team/ssh.git')
  assert.equal(await evaluate(`${card('Local origin plugin')}.querySelector('${copy}') !== null`), true)
  assert.equal(await evaluate(`${card('Local origin plugin')}.textContent.includes('/fixture/repositories/plugin')`), true)
  for (const name of ['Manual plugin', 'Missing repo plugin', 'No remote plugin']) {
    assert.equal(await evaluate(`${card(name)}.querySelector('a, ${copy}')`), null, name)
  }

  await evaluate(`document.querySelector('button[aria-label="Expanded view"]').click()`)
  await waitFor(`document.querySelector('button[aria-label="Expanded view"]').ariaPressed === 'true'`)
  await checkBadges('repo: source')
  assert.equal(await evaluate(`${link}?.textContent`), origin)
  assert.equal(await evaluate(`${card('Source plugin')}.textContent.includes('/fixture/plugins/source')`), true)
  assert.doesNotMatch(await evaluate(`document.querySelector('main').innerHTML`), /fixture-user|fixture-secret/)

  await evaluate(`document.querySelector('button[aria-label="Compact view"]').click()`)
  await waitFor(`document.querySelector('button[aria-label="Compact view"]').ariaPressed === 'true'`)
  await checkBadges('source')
  assert.equal(await evaluate(`Boolean(${link})`), false)
  await evaluate(`document.querySelector('button[aria-label="Toggle Source plugin details"]').click()`)
  await waitFor(`${link} && !${link}.closest('[inert]')`)
  await evaluate(`${link}.click()`)
  assert.deepEqual(await evaluate(`window.api.getOpenedUrls()`), [origin])

  await evaluate(`Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: async text => { window.copiedUrl = text } }
  })`)
  await evaluate(`${link}.closest('div').querySelector('${copy}').click()`)
  await waitFor(`window.copiedUrl === '${origin}'`)
  await evaluate(`delete navigator.clipboard`)
}

async function testHarnessGroups(evaluate, waitFor) {
  const clickButton = (selector, text) => evaluate(`
    [...document.querySelectorAll(${JSON.stringify(selector)})].find(
      button => button.textContent.trim().startsWith(${JSON.stringify(text)})
    ).click()
  `)
  const names = `container => [...container.querySelectorAll('[role="switch"]')]
    .map(toggle => toggle.ariaLabel.replace('Toggle ', ''))`
  const groups = `[...document.querySelectorAll('main h2')].map(heading => [
    heading.textContent, (${names})(heading.nextElementSibling)
  ])`
  const top = 'Enabled and detected'
  const bottom = 'Disabled or undetected'
  const allGroups = [
    [top, ['Charlie Active', 'Zulu Active']],
    [bottom, ['Alpha Undetected', 'Bravo Disabled', 'Delta Inactive']]
  ]
  const checkGroups = async expected => assert.deepEqual(await evaluate(groups), expected)
  await clickButton('nav button', 'Harnesses')
  await waitFor(`document.querySelector('main h1')?.textContent === 'Harnesses'`)

  for (const density of ['Compact', 'Normal', 'Expanded']) {
    const densityButton = `document.querySelector('button[aria-label="${density} view"]')`
    await evaluate(`${densityButton}.click()`)
    await waitFor(`${densityButton}.ariaPressed === 'true'`)
    await checkGroups(allGroups)
    const sideBySide = await evaluate(`(() => {
      const [first, second] = document.querySelector('main h2').nextElementSibling.children
      return first.getBoundingClientRect().right <= second.getBoundingClientRect().left
    })()`)
    assert.equal(sideBySide, density === 'Normal', density)
  }

  const statusButtons = 'main [aria-label="Filter by status"] button'
  for (const [status, expected] of [
    ['Enabled', ['Alpha Undetected', 'Charlie Active', 'Zulu Active']],
    ['Disabled', ['Bravo Disabled', 'Delta Inactive']]
  ]) {
    await clickButton(statusButtons, status)
    await waitFor(`${groups}.length === 0`)
    assert.deepEqual(await evaluate(`(${names})(document.querySelector('main'))`), expected)
  }
  await clickButton(statusButtons, 'All')
  await clickButton('main button', 'CLI Agents')
  await checkGroups([[top, ['Charlie Active']], [bottom, ['Alpha Undetected', 'Bravo Disabled']]])
  await evaluate(`(() => {
    const field = document.querySelector('main input[placeholder="Filter…"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '/bravo/')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await checkGroups([[bottom, ['Bravo Disabled']]])

  const toggle = `document.querySelector('main [aria-label="Toggle Bravo Disabled"]')`
  await evaluate(`${toggle}.click()`)
  await waitFor(`${toggle}.disabled && ${toggle}.ariaChecked === 'true'`)
  await checkGroups([[top, ['Bravo Disabled']]])
  await evaluate('window.api.rejectHarnessSave()')
  await waitFor(`!${toggle}.disabled && ${toggle}.ariaChecked === 'false'`)
  await checkGroups([[bottom, ['Bravo Disabled']]])
}

async function testTabularOriginFilesNoOverlap(evaluate, waitFor) {
  const setAppearance = async style => {
    await evaluate(`[...document.querySelectorAll('nav button')].find(b => b.querySelector('span.truncate')?.textContent === 'Settings').click()`)
    const option = `[...document.querySelectorAll('[aria-label="Appearance style"] button')].find(b => b.textContent.trim() === ${JSON.stringify(style)})`
    await waitFor(`Boolean(${option})`)
    await evaluate(`${option}.click()`)
    await waitFor(`${option}.getAttribute('aria-pressed') === 'true'`)
    assert.equal(await evaluate(`document.querySelector('aside button[aria-label="Switch to Classic"], aside button[aria-label="Switch to Tabular Grid"]')`), null)
  }
  await setAppearance('Tabular Grid')
  await evaluate(`[...document.querySelectorAll('nav button')].find(b => b.querySelector('span.truncate')?.textContent === 'Skills').click()`)
  await waitFor(`document.querySelector('main h1')?.textContent === 'Skills' && document.querySelector('main').textContent.includes('200 files')`)

  const metrics = await evaluate(`(() => {
    const filesBtn = [...document.querySelectorAll('main button')].find(b => b.textContent.trim() === '200 files')
    const row = filesBtn.closest('.grid')
    const originCell = row.children[1]
    const originSpan = originCell.querySelector('span span')
    const originText = originSpan.querySelector('span.truncate')
    const originRect = originSpan.getBoundingClientRect()
    const originCellRect = originCell.getBoundingClientRect()
    const filesRect = filesBtn.getBoundingClientRect()
    const filesCellRect = row.children[2].getBoundingClientRect()
    return {
      originRight: Math.round(originRect.right),
      originCellRight: Math.round(originCellRect.right),
      filesLeft: Math.round(filesRect.left),
      filesRight: Math.round(filesRect.right),
      filesCellRight: Math.round(filesCellRect.right),
      originTruncated: originText.scrollWidth > originText.clientWidth
    }
  })()`)

  assert.equal(metrics.originTruncated, true, `Expected long origin slug to truncate: ${JSON.stringify(metrics)}`)
  assert.ok(
    metrics.originRight <= metrics.originCellRight + 1,
    `Origin tag overflowed its column cell: ${JSON.stringify(metrics)}`
  )
  assert.ok(
    metrics.originRight < metrics.filesLeft,
    `Origin tag overlapped Files tag: ${JSON.stringify(metrics)}`
  )
  assert.ok(
    metrics.filesRight <= metrics.filesCellRight + 1,
    `Files tag overflowed its column cell: ${JSON.stringify(metrics)}`
  )

  await setAppearance('Classic')
}

async function testConfigRowIconStatus(win, evaluate, waitFor) {
  const consoleErrors = []
  const onConsole = (_event, level, message) => {
    if (level >= 3) consoleErrors.push(message)
  }
  win.webContents.on('console-message', onConsole)
  try {
    const clickNav = async (label, heading) => {
      await evaluate(`[...document.querySelectorAll('nav button')].find(b => b.querySelector('span.truncate')?.textContent === ${JSON.stringify(label)}).click()`)
      await waitFor(`document.querySelector('main h1')?.textContent === ${JSON.stringify(heading)}`)
    }
    const setAppearance = async style => {
      await clickNav('Settings', 'Settings')
      const option = `[...document.querySelectorAll('[aria-label="Appearance style"] button')].find(b => b.textContent.trim() === ${JSON.stringify(style)})`
      await waitFor(`Boolean(${option})`)
      await evaluate(`${option}.click()`)
      await waitFor(`${option}.getAttribute('aria-pressed') === 'true'`)
    }
    const setDensity = async label => {
      const button = `document.querySelector('button[aria-label="${label} view"]')`
      await waitFor(`Boolean(${button})`)
      await evaluate(`${button}.click()`)
      await waitFor(`${button}.ariaPressed === 'true'`)
    }
    const readIconStyle = (itemLabel, tabular) => evaluate(`(() => {
      const span = [...document.querySelectorAll('main span')].find(el => el.textContent === ${JSON.stringify(itemLabel)})
      const icon = ${tabular ? `span.closest('.grid').firstElementChild.querySelector('svg')` : `span.previousElementSibling`}
      const style = getComputedStyle(icon)
      return { color: style.color, filter: style.filter, transitionProperty: style.transitionProperty }
    })()`)
    const assertDistinct = (enabled, disabled, context) => {
      assert.notEqual(enabled.color, disabled.color, `${context}: colors should differ`)
      assert.match(enabled.color, /oklch\(0\.714\s+0\.203\s+305\.504\)/, `${context}: enabled icon should be purple-400 (${enabled.color})`)
      assert.match(enabled.filter, /drop-shadow/, `${context}: enabled icon should glow`)
      assert.equal(disabled.filter, 'none', `${context}: disabled icon should have no glow`)
      assert.match(disabled.color, /oklch\([^)]+\s0(?:\s+none|\s+0)?\)|rgb\((\d+),\s*\1,\s*\1\)/, `${context}: disabled icon should be grayscale (${disabled.color})`)
      for (const style of [enabled, disabled]) {
        assert.match(style.transitionProperty, /color/, `${context}: should transition color`)
        assert.match(style.transitionProperty, /filter/, `${context}: should transition filter`)
      }
    }

    await setAppearance('Tabular Grid')
    for (const [nav, heading, onLabel, offLabel] of [
      ['Agents', 'Agents', 'Enabled agent', 'Disabled agent'],
      ['Instructions', 'Global Instructions', 'Enabled instruction', 'Disabled instruction'],
      ['MCP Servers', 'MCP Servers', 'mcp-on', 'mcp-off']
    ]) {
      await clickNav(nav, heading)
      for (const density of ['Compact', 'Normal', 'Expanded']) {
        await setDensity(density)
        assertDistinct(await readIconStyle(onLabel, true), await readIconStyle(offLabel, true), `Tabular ${density} ${nav}`)
      }
    }

    await setAppearance('Classic')
    for (const [nav, heading, onLabel, offLabel] of [
      ['Agents', 'Agents', 'Enabled agent', 'Disabled agent'],
      ['Instructions', 'Global Instructions', 'Enabled instruction', 'Disabled instruction'],
      ['Plugins', 'Plugins', 'Source plugin', 'Disabled plugin']
    ]) {
      await clickNav(nav, heading)
      for (const density of ['Compact', 'Normal', 'Expanded']) {
        await setDensity(density)
        assertDistinct(await readIconStyle(onLabel, false), await readIconStyle(offLabel, false), `Classic ${density} ${nav}`)
      }
    }

    assert.deepEqual(consoleErrors, [], `Expected zero console errors: ${consoleErrors.join('; ')}`)
  } finally {
    win.webContents.removeListener('console-message', onConsole)
  }
}

async function testSyncPreviewGrouping(win, evaluate, waitFor) {
  const consoleErrors = []
  const onConsole = (_event, level, message) => {
    if (level >= 3) consoleErrors.push(message)
  }
  win.webContents.on('console-message', onConsole)
  try {
    const items = [
      {
        id: 'create-claude',
        harnessId: 'claude-code',
        harnessName: 'Claude Code',
        kind: 'skill',
        assetId: 'design-skill',
        action: 'create',
        reason: 'Link skill.',
        targetPath: '/fixture/.claude/skills/design-skill'
      },
      {
        id: 'create-codex',
        harnessId: 'codex-cli',
        harnessName: 'OpenAI Codex CLI',
        kind: 'skill',
        assetId: 'design-skill',
        action: 'create',
        reason: 'Link skill.',
        targetPath: '/fixture/.codex/skills/design-skill'
      },
      {
        id: 'create-cursor',
        harnessId: 'cursor',
        harnessName: 'Cursor',
        kind: 'skill',
        assetId: 'design-skill',
        action: 'create',
        reason: 'Link skill.',
        targetPath: '/fixture/.cursor/skills/design-skill'
      },
      {
        id: 'update-gemini',
        harnessId: 'gemini-cli',
        harnessName: 'Gemini CLI',
        kind: 'skill',
        assetId: 'design-skill',
        action: 'update',
        reason: 'Refresh link.',
        targetPath: '/fixture/.gemini/skills/design-skill'
      },
      {
        id: 'inst-claude',
        harnessId: 'claude-code',
        harnessName: 'Claude Code',
        kind: 'instruction',
        assetId: 'CLAUDE.md',
        action: 'update',
        reason: 'Update block.',
        targetPath: '/fixture/.claude/CLAUDE.md'
      },
      {
        id: 'inst-codex',
        harnessId: 'codex-cli',
        harnessName: 'OpenAI Codex CLI',
        kind: 'instruction',
        assetId: 'AGENTS.md',
        action: 'update',
        reason: 'Update block.',
        targetPath: '/fixture/.codex/AGENTS.md'
      },
      {
        id: 'conflict-claude',
        harnessId: 'claude-code',
        harnessName: 'Claude Code',
        kind: 'skill',
        assetId: 'local-dup',
        action: 'conflict',
        reason: 'Local duplicate.',
        targetPath: '/fixture/.claude/skills/local-dup'
      },
      {
        id: 'conflict-cursor',
        harnessId: 'cursor',
        harnessName: 'Cursor',
        kind: 'skill',
        assetId: 'local-dup',
        action: 'conflict',
        reason: 'Local duplicate.',
        targetPath: '/fixture/.cursor/skills/local-dup'
      },
      {
        id: 'skip-claude',
        harnessId: 'claude-code',
        harnessName: 'Claude Code',
        kind: 'mcp',
        assetId: 'broken-mcp',
        action: 'skip',
        reason: 'Invalid MCP URL',
        targetPath: '/fixture/.claude.json'
      },
      {
        id: 'skip-cursor',
        harnessId: 'cursor',
        harnessName: 'Cursor',
        kind: 'mcp',
        assetId: 'broken-mcp',
        action: 'skip',
        reason: 'Invalid MCP URL',
        targetPath: '/fixture/.cursor/mcp.json'
      },
      {
        id: 'unchanged-claude',
        harnessId: 'claude-code',
        harnessName: 'Claude Code',
        kind: 'skill',
        assetId: 'synced-skill',
        action: 'unchanged',
        reason: 'Up to date.',
        targetPath: '/fixture/.claude/skills/synced-skill'
      },
      {
        id: 'unchanged-cursor',
        harnessId: 'cursor',
        harnessName: 'Cursor',
        kind: 'skill',
        assetId: 'synced-skill',
        action: 'unchanged',
        reason: 'Up to date.',
        targetPath: '/fixture/.cursor/skills/synced-skill'
      }
    ]
    const plan = {
      planId: 'mock-grouped-plan',
      createdAt: '2026-01-01T00:00:00.000Z',
      items,
      conflicts: items.filter(i => i.action === 'conflict').map(({ id, harnessId, harnessName, kind, assetId, targetPath, reason }) => ({
        id, harnessId, harnessName, kind, assetId, targetPath, reason
      })),
      summary: { toCreate: 3, toUpdate: 3, unchanged: 2, conflicts: 2 }
    }

    await evaluate(`window.api.setSyncPlan(${JSON.stringify(plan)})`)
    await evaluate(`document.querySelector('[data-tour="preview-sync"]').click()`)
    const dialog = `document.querySelector('[aria-label="Sync Preview"]')`
    await waitFor(`Boolean(${dialog})`)

    const readVisibleGroups = () => evaluate(`(() => {
      const root = ${dialog}
      return [...root.querySelectorAll('[data-sync-group]')]
        .filter(el => !el.closest('[aria-hidden="true"]'))
        .map(el => ({
          kind: el.getAttribute('data-sync-kind'),
          action: el.getAttribute('data-sync-action'),
          harnesses: [...el.querySelectorAll('[data-harness-id]')].map(h => h.getAttribute('data-harness-id')),
          text: el.textContent
        }))
    })()`)

    const groups = await readVisibleGroups()
    assert.deepEqual(
      groups.map(({ kind, action, harnesses }) => ({ kind, action, harnesses })),
      [
        { kind: 'skill', action: 'create', harnesses: ['claude-code', 'codex-cli', 'cursor'] },
        { kind: 'skill', action: 'update', harnesses: ['gemini-cli'] },
        { kind: 'skill', action: 'conflict', harnesses: ['claude-code', 'cursor'] },
        { kind: 'instruction', action: 'update', harnesses: ['claude-code', 'codex-cli'] },
        { kind: 'mcp', action: 'skip', harnesses: ['claude-code', 'cursor'] }
      ]
    )
    assert.match(groups[0].text, /Link to harnesses/)
    assert.match(groups[1].text, /Refresh link/)
    assert.match(groups[3].text, /Global instructions/)
    assert.match(groups[4].text, /Invalid MCP URL/)
    assert.match(await evaluate(`${dialog}.textContent`), /Apply 6 Changes/)

    // Expand target paths on the grouped create row and verify per-harness LocationLinks appear.
    await evaluate(`${dialog}.querySelector('[data-sync-action="create"] button[aria-expanded]').click()`)
    await waitFor(`${dialog}.querySelector('[data-sync-action="create"] button[aria-expanded]')?.getAttribute('aria-expanded') === 'true'`)
    const expandedPaths = await evaluate(`[...${dialog}.querySelectorAll('[data-sync-action="create"] button[aria-label^="Show in file manager"]')].map(b => b.textContent)`)
    assert.deepEqual(expandedPaths, [
      '/fixture/.claude/skills/design-skill',
      '/fixture/.codex/skills/design-skill',
      '/fixture/.cursor/skills/design-skill'
    ])

    // Filter pill scopes to the grouped create row.
    await evaluate(`[...${dialog}.querySelectorAll('[data-tour="preview-summary"] button')].find(b => b.textContent.includes('3 to add')).click()`)
    await waitFor(`[...${dialog}.querySelectorAll('[data-sync-group]')].filter(el => !el.closest('[aria-hidden="true"]')).length === 1`)
    await evaluate(`${dialog}.querySelector('button[aria-label="Clear filter"]').click()`)
    await waitFor(`[...${dialog}.querySelectorAll('[data-sync-group]')].filter(el => !el.closest('[aria-hidden="true"]')).length === 5`)

    // Expand "Up to date (2)" and verify unchanged items are also grouped into 1 row.
    await evaluate(`[...${dialog}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Up to date (2)').click()`)
    await waitFor(`[...${dialog}.querySelectorAll('[data-sync-action="unchanged"]')].some(el => !el.closest('[aria-hidden="true"]'))`)
    const unchangedGroups = await evaluate(`[...${dialog}.querySelectorAll('[data-sync-action="unchanged"]')]
      .filter(el => !el.closest('[aria-hidden="true"]'))
      .map(el => [...el.querySelectorAll('[data-harness-id]')].map(h => h.getAttribute('data-harness-id')))`)
    assert.deepEqual(unchangedGroups, [['claude-code', 'cursor']])

    // Resolve one harness inside the grouped conflict row independently.
    await evaluate(`${dialog}.querySelector('button[aria-label="Keep local & skip (Claude Code)"]').click()`)
    await waitFor(`${dialog}.textContent.includes('1 conflict') && !${dialog}.textContent.includes('2 conflicts')`)
    assert.deepEqual(await evaluate(`window.api.getResolvedConflicts()`), [
      { conflictId: 'conflict-claude', action: 'ignore' }
    ])
    const remainingConflictHarnesses = await evaluate(`[...${dialog}.querySelectorAll('[data-sync-action="conflict"] [data-harness-id]')].map(h => h.getAttribute('data-harness-id'))`)
    assert.deepEqual(remainingConflictHarnesses, ['cursor'])

    await evaluate(`${dialog}.querySelector('[data-tour="preview-close"]').click()`)
    await waitFor(`!${dialog}`)
    assert.deepEqual(consoleErrors, [], `Expected zero console errors: ${consoleErrors.join('; ')}`)
  } finally {
    win.webContents.removeListener('console-message', onConsole)
  }
}

async function testPortableIndicatorAndSyncPreview(win, evaluate, waitFor) {
  const consoleErrors = []
  const onConsole = (_event, level, message) => {
    if (level >= 3) consoleErrors.push(message)
  }
  win.webContents.on('console-message', onConsole)
  try {
    const dialog = `document.querySelector('[aria-label="Sync Preview"]')`
    const portableSection = `${dialog}?.querySelector('[aria-label="Portable Config sync status"]')`
    const portableNav = `document.querySelector('[data-tour="nav-portable"]')`
    const emptyPlan = {
      planId: 'empty-plan',
      createdAt: '2026-01-01T00:00:00.000Z',
      items: [],
      conflicts: [],
      summary: { toCreate: 0, toUpdate: 0, unchanged: 0, conflicts: 0 }
    }
    const oneChangePlan = {
      planId: 'one-change-plan',
      createdAt: '2026-01-01T00:00:00.000Z',
      items: [
        {
          id: 'add-skill',
          harnessId: 'claude-code',
          harnessName: 'Claude Code',
          kind: 'skill',
          assetId: 'remote-skill',
          action: 'create',
          reason: 'Link skill.',
          targetPath: '/fixture/.claude/skills/remote-skill'
        }
      ],
      conflicts: [],
      summary: { toCreate: 1, toUpdate: 0, unchanged: 0, conflicts: 0 }
    }

    // 1) Local harnesses up to date, Portable Config has local changes to upload (push)
    await evaluate(`window.api.setPortableMode('push')`)
    await evaluate(`window.api.setSyncPlan(${JSON.stringify(emptyPlan)})`)
    await evaluate(`window.api.clearAppliedPlanIds()`)
    await evaluate(`document.querySelector('[data-tour="preview-sync"]').click()`)
    await waitFor(`${portableSection}?.getAttribute('data-sync-portable-status') === 'push'`)
    await waitFor(`${portableNav}.querySelector('[data-portable-status="push"][data-portable-tone="amber"]') !== null`)
    assert.equal(await evaluate(`${portableNav}.querySelector('[data-portable-status="push"]').textContent.trim()`), '')
    assert.equal(await evaluate(`document.querySelector('[data-portable-cta-indicator="push"]') !== null`), true)
    assert.equal(await evaluate(`${dialog}.textContent.includes('Harnesses are up to date')`), true)
    assert.equal(await evaluate(`document.getElementById('preview-include-portable-push')?.getAttribute('aria-checked')`), 'true')
    const uploadBtn = `[...${dialog}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Upload Portable Config')`
    await waitFor(`Boolean(${uploadBtn}) && !${uploadBtn}.disabled`)
    await evaluate(`${uploadBtn}.click()`)
    await waitFor(`!${dialog}`)
    await waitFor(`${portableNav}.querySelector('[data-portable-out-of-sync]') === null`)
    await waitFor(`${portableNav}.querySelector('[data-portable-status="current"][data-portable-tone="emerald"]') !== null`)
    assert.equal(await evaluate(`${portableNav}.querySelector('[data-portable-status="current"]').textContent.trim()`), '')
    assert.equal(await evaluate(`document.querySelector('[data-portable-cta-indicator]')`), null)
    assert.deepEqual(await evaluate(`window.api.getAppliedPlanIds()`), [])

    // 2) Both harnesses AND Portable Config have changes: opt-in toggle combines Apply & Upload
    await evaluate(`window.api.setPortableMode('push')`)
    await evaluate(`window.api.setSyncPlan(${JSON.stringify(oneChangePlan)})`)
    await evaluate(`window.api.clearAppliedPlanIds()`)
    await evaluate(`document.querySelector('[data-tour="preview-sync"]').click()`)
    await waitFor(`${portableSection}?.getAttribute('data-sync-portable-status') === 'push'`)
    assert.equal(await evaluate(`document.getElementById('preview-include-portable-push')?.getAttribute('aria-checked')`), 'false')
    assert.equal(await evaluate(`[...${dialog}.querySelectorAll('button')].some(b => b.textContent.trim() === 'Apply 1 Change')`), true)
    await evaluate(`document.getElementById('preview-include-portable-push').click()`)
    await waitFor(`document.getElementById('preview-include-portable-push')?.getAttribute('aria-checked') === 'true'`)
    const applyAndUploadBtn = `[...${dialog}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Apply 1 Change & Upload')`
    await waitFor(`Boolean(${applyAndUploadBtn}) && !${applyAndUploadBtn}.disabled`)
    await evaluate(`${applyAndUploadBtn}.click()`)
    await waitFor(`!${dialog}`)
    await waitFor(`${portableNav}.querySelector('[data-portable-out-of-sync]') === null`)
    assert.deepEqual(await evaluate(`window.api.getAppliedPlanIds()`), ['one-change-plan'])

    // 3) Remote updates available (pull): inline Get updates refreshes sync preview plan in place (no duplicate planSync)
    await evaluate(`window.api.resetPlanSyncCallCount()`)
    await evaluate(`window.api.setPortableMode('pull', ${JSON.stringify(oneChangePlan)})`)
    await evaluate(`window.api.setSyncPlan(${JSON.stringify(emptyPlan)})`)
    await evaluate(`document.querySelector('[data-tour="preview-sync"]').click()`)
    await waitFor(`${portableSection}?.getAttribute('data-sync-portable-status') === 'pull'`)
    await waitFor(`${portableNav}.querySelector('[data-portable-status="pull"]') !== null`)
    const getUpdatesBtn = `[...${portableSection}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Get updates')`
    await waitFor(`Boolean(${getUpdatesBtn}) && !${getUpdatesBtn}.disabled`)
    await evaluate(`${getUpdatesBtn}.click()`)
    await waitFor(`${portableSection}?.getAttribute('data-sync-portable-status') === 'current'`)
    await waitFor(`${dialog}.textContent.includes('remote-skill') && ${dialog}.textContent.includes('Apply 1 Change')`)
    assert.equal(await evaluate(`window.api.getPlanSyncCallCount()`), 2)
    await evaluate(`${dialog}.querySelector('[data-tour="preview-close"]').click()`)
    await waitFor(`!${dialog}`)

    // 4) Review / conflict never silently resolves: jumps cleanly to Portable Config page
    await evaluate(`window.api.setPortableMode('conflict')`)
    await evaluate(`window.api.setSyncPlan(${JSON.stringify(emptyPlan)})`)
    await evaluate(`document.querySelector('[data-tour="preview-sync"]').click()`)
    await waitFor(`${portableSection}?.getAttribute('data-sync-portable-status') === 'conflict'`)
    await waitFor(`${portableNav}.querySelector('[data-portable-status="conflict"]') !== null`)
    assert.equal(await evaluate(`document.getElementById('preview-include-portable-push')`), null)
    const resolveBtn = `[...${portableSection}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Resolve conflicts')`
    await waitFor(`Boolean(${resolveBtn})`)
    await evaluate(`${resolveBtn}.click()`)
    await waitFor(`!${dialog} && document.querySelector('main h1')?.textContent === 'Portable Config'`)

    await evaluate(`window.api.setPortableMode(null)`)
    assert.deepEqual(consoleErrors, [], `Expected zero console errors: ${consoleErrors.join('; ')}`)
  } finally {
    win.webContents.removeListener('console-message', onConsole)
  }
}

async function testConflictsRoutedToSyncPreview(win, evaluate, waitFor) {
  const consoleErrors = []
  const onConsole = (_event, level, message) => {
    if (level >= 3) consoleErrors.push(message)
  }
  win.webContents.on('console-message', onConsole)
  try {
    // 1) Conflicts tab no longer exists in the sidebar.
    assert.equal(await evaluate(`document.querySelector('[data-tour="nav-conflicts"]')`), null)
    assert.equal(
      await evaluate(`[...document.querySelectorAll('nav button')].some(b => (b.querySelector('span.truncate')?.textContent ?? b.textContent).trim() === 'Conflicts')`),
      false
    )

    const items = [
      {
        id: 'create-only',
        harnessId: 'codex-cli',
        harnessName: 'OpenAI Codex CLI',
        kind: 'skill',
        assetId: 'fresh-skill',
        action: 'create',
        reason: 'Link skill.',
        targetPath: '/fixture/.codex/skills/fresh-skill'
      },
      {
        id: 'conflict-claude',
        harnessId: 'claude-code',
        harnessName: 'Claude Code',
        kind: 'skill',
        assetId: 'taste-skill-fixture',
        action: 'conflict',
        reason: 'Local duplicate.',
        targetPath: '/fixture/.claude/skills/taste-skill-fixture'
      },
      {
        id: 'conflict-cursor',
        harnessId: 'cursor',
        harnessName: 'Cursor',
        kind: 'skill',
        assetId: 'taste-skill-fixture',
        action: 'conflict',
        reason: 'Local duplicate.',
        targetPath: '/fixture/.cursor/skills/taste-skill-fixture'
      }
    ]
    const conflicts = items
      .filter(i => i.action === 'conflict')
      .map(({ id, harnessId, harnessName, kind, assetId, targetPath, reason }) => ({
        id, harnessId, harnessName, kind, assetId, targetPath, reason
      }))
    const plan = {
      planId: 'conflict-routing-plan',
      createdAt: '2026-01-01T00:00:00.000Z',
      items,
      conflicts,
      summary: { toCreate: 1, toUpdate: 0, unchanged: 0, conflicts: 2 }
    }

    await evaluate(`document.querySelector('[data-tour="nav-overview"]').click()`)
    await waitFor(`document.querySelector('main h1')?.textContent === 'Overview'`)
    await evaluate(`window.api.setScanConflicts(${JSON.stringify(conflicts)})`)
    await evaluate(`window.api.setSyncPlan(${JSON.stringify(plan)})`)
    await evaluate(`document.querySelector('button[aria-label="Refresh from disk"]').click()`)

    // 2) Conflicts remain observable on Overview AND on the sidebar Preview & Sync button.
    const conflictBannerBtn = `document.querySelector('button[aria-label="Review conflicts in Preview & Sync"]')`
    await waitFor(`Boolean(${conflictBannerBtn})`)
    await waitFor(`document.querySelector('[data-conflict-cta-badge="2"]') !== null`)
    assert.equal(await evaluate(`document.querySelector('main').textContent.includes('2 conflicts skipped')`), true)

    // 3) Overview conflict banner opens Preview & Sync filtered directly to conflicts.
    await evaluate(`${conflictBannerBtn}.click()`)
    const dialog = `document.querySelector('[aria-label="Sync Preview"]')`
    await waitFor(`Boolean(${dialog})`)
    const conflictPill = `[...${dialog}.querySelectorAll('[data-tour="preview-summary"] button')].find(b => b.textContent.includes('conflict'))`
    await waitFor(`${conflictPill}?.getAttribute('aria-pressed') === 'true'`)

    const visibleActions = () => evaluate(`[...${dialog}.querySelectorAll('[data-sync-group]')]
      .filter(el => !el.closest('[aria-hidden="true"]'))
      .map(el => el.getAttribute('data-sync-action'))`)
    assert.deepEqual(await visibleActions(), ['conflict'])

    // Resolve first conflict inside Preview & Sync: filter stays on conflicts with 1 remaining.
    await evaluate(`${dialog}.querySelector('button[aria-label="Keep local & skip (Claude Code)"]').click()`)
    await waitFor(`${dialog}.textContent.includes('1 conflict') && !${dialog}.textContent.includes('2 conflicts')`)
    await waitFor(`document.querySelector('[data-conflict-cta-badge="1"]') !== null`)
    assert.deepEqual(await visibleActions(), ['conflict'])

    // Resolve final conflict: modal smoothly clears conflict filter back to 'all' so remaining changes show.
    await evaluate(`${dialog}.querySelector('button[aria-label="Keep local & skip (Cursor)"]').click()`)
    await waitFor(`${dialog}.textContent.includes('fresh-skill') && !${dialog}.textContent.includes('No matching items.')`)
    assert.deepEqual(await visibleActions(), ['create'])
    assert.deepEqual(await evaluate(`window.api.getResolvedConflicts()`), [
      { conflictId: 'conflict-claude', action: 'ignore' },
      { conflictId: 'conflict-cursor', action: 'ignore' }
    ])

    await evaluate(`${dialog}.querySelector('[data-tour="preview-close"]').click()`)
    await waitFor(`!${dialog}`)
    await waitFor(`document.querySelector('[data-conflict-cta-badge]') === null`)
    assert.equal(await evaluate(`Boolean(${conflictBannerBtn})`), false)

    // 4) Skill conflict pill on the Skills view also opens Preview & Sync filtered to conflicts.
    const singleConflict = [conflicts[0]]
    const singlePlan = {
      planId: 'skill-conflict-plan',
      createdAt: '2026-01-01T00:00:00.000Z',
      items: [items[0], items[1]],
      conflicts: singleConflict,
      summary: { toCreate: 1, toUpdate: 0, unchanged: 0, conflicts: 1 }
    }
    await evaluate(`window.api.setScanConflicts(${JSON.stringify(singleConflict)})`)
    await evaluate(`window.api.setSyncPlan(${JSON.stringify(singlePlan)})`)
    await evaluate(`document.querySelector('button[aria-label="Refresh from disk"]').click()`)
    await waitFor(`document.querySelector('[data-conflict-cta-badge="1"]') !== null`)
    await evaluate(`document.querySelector('[data-tour="nav-skills"]').click()`)
    await waitFor(`document.querySelector('main h1')?.textContent === 'Skills'`)
    const skillConflictBtn = `[...document.querySelectorAll('main button')].find(b => b.textContent.includes('Conflict (Claude Code)') || b.textContent.trim() === 'Claude Code')`
    await waitFor(`Boolean(${skillConflictBtn})`)
    await evaluate(`${skillConflictBtn}.click()`)
    await waitFor(`Boolean(${dialog})`)
    await waitFor(`${conflictPill}?.getAttribute('aria-pressed') === 'true'`)
    assert.deepEqual(await visibleActions(), ['conflict'])
    await evaluate(`${dialog}.querySelector('[data-tour="preview-close"]').click()`)
    await waitFor(`!${dialog}`)

    // Reset scan conflicts cleanly for any subsequent assertions.
    await evaluate(`window.api.setScanConflicts([])`)
    await evaluate(`document.querySelector('button[aria-label="Refresh from disk"]').click()`)
    await waitFor(`document.querySelector('[data-conflict-cta-badge]') === null`)
    assert.deepEqual(consoleErrors, [], `Expected zero console errors: ${consoleErrors.join('; ')}`)
  } finally {
    win.webContents.removeListener('console-message', onConsole)
  }
}

async function testLayout() {
  hideDockIfHeadless(app)
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'layout-preload.cjs'),
      partition: 'layout-test',
      backgroundThrottling: false
    }
  })
  const evaluate = script => win.webContents.executeJavaScript(script).catch(error => {
    throw new Error(`Could not evaluate: ${script}`, { cause: error })
  })
  async function waitFor(condition) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(condition)) return
      await delay(50)
    }
    throw new Error('Timed out waiting for ' + condition)
  }

  await win.loadFile(path.join(__dirname, '../../out/renderer/index.html'))
  assertNoVisibleWindows(BrowserWindow)
  for (const page of ['Overview', 'Portable Config', 'Settings']) {
    if (page === 'Portable Config') {
      await evaluate(`document.querySelector('[data-tour="nav-portable"]').click()`)
      await waitFor(`document.querySelector('main h1')?.textContent === 'Portable Config'`)
      const toggle = `document.getElementById('portable-enable-state')`
      const checked = enabled => `${toggle}?.getAttribute('aria-checked') === '${enabled}'`
      const toggleLabel = `document.querySelector('label[for="portable-enable-state"]')`
      const confirmation = `${toggleLabel}.parentElement.querySelector('[role="status"]')`
      await waitFor(`${checked(true)} && !${toggle}.disabled`)
      assert.equal(await evaluate(`${toggle}.checkVisibility() && !${toggle}.closest('[inert]')`), true)
      assert.equal(await evaluate(`!document.querySelector('button[aria-label="Portable Config options"]')`), true)

      const card = `document.querySelector('[aria-label="Portable Config"]')`
      const disclosure = `${card}.querySelector('button[aria-controls]')`
      const files = `${card}.querySelector('[aria-label="Files in this upload"]')`
      const upload = `[...${card}.querySelectorAll('button')].find(button => button.textContent === 'Upload changes')`
      const requests = await evaluate(`window.api.getPortableSyncRequests()`)
      assert.equal(await evaluate(`${disclosure}.getAttribute('aria-expanded')`), 'false')
      assert.equal(await evaluate(`${files}.closest('[inert]').id`), await evaluate(`${disclosure}.getAttribute('aria-controls')`))
      await evaluate(`${disclosure}.click()`)
      await waitFor(`${disclosure}.getAttribute('aria-expanded') === 'true' && !${files}.closest('[inert]')`)
      const categories = `[...${files}.querySelectorAll('section')].map(section => section.getAttribute('aria-label'))`
      assert.deepEqual(await evaluate(categories), ['Skills', 'Agents', 'Instructions', 'MCP servers', 'Git sources & settings'])
      const skills = `${files}.querySelector('[aria-label="Skills"]')`
      const rows = root => `[...${root}.querySelectorAll('li')].map(file => [
        file.firstElementChild.textContent, file.lastElementChild.textContent,
        !!file.querySelector('button[aria-label^="Show in file manager"]'), !!file.querySelector('button[aria-label="Copy path"]')
      ])`
      assert.deepEqual(await evaluate(rows(skills)), [
        ['skills/removed/SKILL.md', 'Removed', false, false],
        ['references/example.md', 'Added', true, true],
        ['SKILL.md', 'Modified', true, true]
      ])
      assert.equal(await evaluate(`${skills}.textContent.includes('skills/tips/')`), true)
      assert.equal(await evaluate(`new Set([...${skills}.querySelectorAll('li')].map(row => getComputedStyle(row.lastElementChild).color)).size`), 3)
      assert.deepEqual(await evaluate(rows(`${files}.querySelector('[aria-label="Agents"]')`)), [
        ['.disabled/agents/help.md', 'Added', true, true]
      ])
      assert.deepEqual(await evaluate(`window.api.getPortableSyncRequests()`), requests)

      await evaluate(`${toggle}.click()`)
      await waitFor(`${checked(false)} && ${toggle}.getAttribute('aria-busy') === 'true'`)
      await evaluate(`window.api.finishPortableEnableStateSave(true)`)
      await waitFor(`${checked(false)} && !${toggle}.disabled && ${confirmation}.textContent === 'Enable states stay on this device.'`)
      assert.equal(await evaluate(`${confirmation}.getBoundingClientRect().left > ${toggleLabel}.getBoundingClientRect().right`), true)
      assert.deepEqual(await evaluate(categories), ['Skills', 'Agents', 'Instructions', 'MCP servers'])
      await evaluate(`${disclosure}.click()`)
      await waitFor(`${disclosure}.getAttribute('aria-expanded') === 'false' && !!${files}.closest('[inert]')`)

      await evaluate(`${toggle}.click()`)
      await waitFor(`${checked(true)} && ${toggle}.getAttribute('aria-busy') === 'true'`)
      await evaluate(`window.api.finishPortableEnableStateSave(true)`)
      await waitFor(`${checked(true)} && !${toggle}.disabled && ${confirmation}.textContent === 'Enable states will sync.'`)
      const opacity = `Number(getComputedStyle(${confirmation}.firstElementChild).opacity)`
      await waitFor(`${opacity} === 1`)
      await waitFor(`${confirmation}.firstElementChild && ${opacity} > 0 && ${opacity} < 1`)
      await waitFor(`${confirmation}.textContent === ''`)

      await evaluate(`${toggle}.click()`)
      await waitFor(`${checked(false)} && ${toggle}.getAttribute('aria-busy') === 'true'`)
      await evaluate(`window.api.finishPortableEnableStateSave(false)`)
      await waitFor(`${checked(true)} && !${toggle}.disabled && document.body.textContent.includes('Could not save options.')`)
      assert.equal(await evaluate(`${confirmation}.textContent`), '')

      await evaluate(`${disclosure}.click()`)
      await waitFor(`${disclosure}.getAttribute('aria-expanded') === 'true'`)
      await evaluate(`${upload}.click()`)
      await waitFor(`!${disclosure} && !${files} && ${card}.textContent.includes('Synced')`)
      assert.deepEqual(await evaluate(`window.api.getPortableSyncRequests().find(request => request.action === 'push')`), {
        action: 'push', token: 'upload-snapshot'
      })
      await evaluate(`window.api.showIncomingPortableChanges()`)
      await evaluate(`[...${card}.querySelectorAll('button')].find(button => button.textContent === 'Check for updates').click()`)
      await waitFor(`${card}.textContent.includes('Updates available')`)
      await evaluate(`${disclosure}.click()`)
      const incoming = `${card}.querySelector('[aria-label="Incoming files"]')`
      await waitFor(`${incoming}?.querySelector('[aria-label="Plugins"]') && !${incoming}.closest('[inert]')`)
      assert.deepEqual(await evaluate(rows(incoming)), [['.disabled/plugins/example/index.js', 'Added', false, false]])
    } else if (page === 'Settings') {
      await evaluate(`document.querySelector('[data-tour="nav-settings"]').click()`)
      await waitFor(`document.querySelector('main h1')?.textContent === 'Settings'`)
      assert.equal(await evaluate(`document.querySelector('[aria-label="Portable Config"]')`), null)
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Compatibility Ledger')).click()`)
      await waitFor(`document.querySelector('main table tbody tr')?.offsetWidth > 0`)
    } else {
      await waitFor(`document.querySelector('main h1')?.textContent === 'Overview'`)
    }

    for (const width of [1634, 960, 2200]) {
      win.setContentSize(width, 800)
      await waitFor(`innerWidth === ${width}`)
      const cardSelector = page === 'Portable Config'
        ? `document.querySelector('[aria-label="Portable Config"]').getBoundingClientRect()`
        : `[...main.querySelectorAll('div, h2')].find(el => el.textContent === 'Central Directory').closest('.rounded-xl').getBoundingClientRect()`
      const result = await evaluate(`(() => {
        const main = document.querySelector('main')
        const card = ${cardSelector}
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
  win.setContentSize(980, 340)
  await waitFor('innerWidth === 980 && innerHeight === 340')
  await testDiscoveredNavigation(evaluate, waitFor)
  await testCentralPluginOrigins(evaluate, waitFor)
  win.setContentSize(1280, 800)
  await waitFor('innerWidth === 1280')
  await testHarnessGroups(evaluate, waitFor)
  await testTabularOriginFilesNoOverlap(evaluate, waitFor)
  await testConfigRowIconStatus(win, evaluate, waitFor)
  await testSyncPreviewGrouping(win, evaluate, waitFor)
  await testPortableIndicatorAndSyncPreview(win, evaluate, waitFor)
  await testProactiveSyncPreviewAfterPortableUpdates(win, evaluate, waitFor)
  await testConflictsRoutedToSyncPreview(win, evaluate, waitFor)
  await testRepoItemToggleLoading(evaluate, waitFor)
}

async function testProactiveSyncPreviewAfterPortableUpdates(win, evaluate, waitFor) {
  const consoleErrors = []
  const onConsole = (_event, level, message) => {
    if (level >= 3) consoleErrors.push(message)
  }
  win.webContents.on('console-message', onConsole)
  try {
    const cta = `document.querySelector('[data-tour="preview-sync"]')`
    const card = `document.querySelector('[aria-label="Portable Config"]')`
    const dialog = `document.querySelector('[aria-label="Sync Preview"]')`
    const twoChangePlan = {
      planId: 'proactive-two-changes',
      createdAt: '2026-01-01T00:00:00.000Z',
      items: [
        {
          id: 'create-remote-skill',
          harnessId: 'claude-code',
          harnessName: 'Claude Code',
          kind: 'skill',
          assetId: 'proactive-skill',
          action: 'create',
          reason: 'Link skill.',
          targetPath: '/fixture/.claude/skills/proactive-skill'
        },
        {
          id: 'update-remote-mcp',
          harnessId: 'cursor',
          harnessName: 'Cursor',
          kind: 'mcp',
          assetId: 'proactive-mcp',
          action: 'update',
          reason: 'Update MCP.',
          targetPath: '/fixture/.cursor/mcp.json'
        }
      ],
      conflicts: [],
      summary: { toCreate: 1, toUpdate: 1, unchanged: 0, conflicts: 0 }
    }
    const oneChangePlan = {
      planId: 'proactive-one-change',
      createdAt: '2026-01-01T00:00:00.000Z',
      items: [
        {
          id: 'create-restored-skill',
          harnessId: 'claude-code',
          harnessName: 'Claude Code',
          kind: 'skill',
          assetId: 'restored-skill',
          action: 'create',
          reason: 'Link skill.',
          targetPath: '/fixture/.claude/skills/restored-skill'
        }
      ],
      conflicts: [],
      summary: { toCreate: 1, toUpdate: 0, unchanged: 0, conflicts: 0 }
    }
    const upToDatePlan = {
      planId: 'proactive-up-to-date',
      createdAt: '2026-01-01T00:00:00.000Z',
      items: [
        {
          id: 'unchanged-skill',
          harnessId: 'claude-code',
          harnessName: 'Claude Code',
          kind: 'skill',
          assetId: 'already-synced',
          action: 'unchanged',
          reason: 'Up to date.',
          targetPath: '/fixture/.claude/skills/already-synced'
        }
      ],
      conflicts: [],
      summary: { toCreate: 0, toUpdate: 0, unchanged: 1, conflicts: 0 }
    }

    // 1) Navigate to Portable Config with remote updates available, defer planSync to inspect running state
    await evaluate(`window.api.resetPlanSyncCallCount()`)
    await evaluate(`window.api.clearAppliedPlanIds()`)
    await evaluate(`window.api.setPortableMode('pull')`)
    await evaluate(`document.querySelector('[data-tour="nav-portable"]').click()`)
    await waitFor(`document.querySelector('main h1')?.textContent === 'Portable Config'`)
    const checkBtn = `${card}.querySelector('button[aria-label="Check for updates"]')`
    const primaryBtn = label => `[...${card}.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)})`
    if (await evaluate(`Boolean(${checkBtn}) && !${checkBtn}.disabled`)) {
      await evaluate(`${checkBtn}.click()`)
    }
    await waitFor(`Boolean(${primaryBtn('Get updates')}) && !${primaryBtn('Get updates')}.disabled`)

    await evaluate(`window.api.deferNextPlanSync()`)
    await evaluate(`${primaryBtn('Get updates')}.click()`)

    // 2) Once download completes, Preview & Sync disables and shows running state while planSync runs in background
    await waitFor(`window.api.hasPendingPlanSync()`)
    await waitFor(`${cta}.disabled === true && ${cta}.getAttribute('aria-busy') === 'true' && ${cta}.getAttribute('data-proactive-sync-state') === 'running'`)
    assert.equal(await evaluate(`${cta}.textContent.includes('Checking sync')`), true)
    assert.equal(await evaluate(`Boolean(${dialog})`), false, 'SyncPreviewModal must not pop open automatically')
    assert.equal(await evaluate(`window.api.getPlanSyncCallCount()`), 1)

    // 3) Resolve background planSync with 2 pending changes: button re-enables with pending badge
    await evaluate(`window.api.resolveDeferredPlanSync(${JSON.stringify(twoChangePlan)})`)
    await waitFor(`${cta}.disabled === false && ${cta}.getAttribute('data-proactive-sync-state') === 'changes-pending'`)
    await waitFor(`${cta}.querySelector('[data-pending-sync-badge="2"]') !== null`)
    assert.equal(await evaluate(`Boolean(${dialog})`), false)

    // 4) Clicking Preview & Sync opens stored results immediately WITHOUT re-running planSync
    await evaluate(`${cta}.click()`)
    await waitFor(`Boolean(${dialog}) && ${dialog}.textContent.includes('proactive-skill') && ${dialog}.textContent.includes('Apply 2 Changes')`)
    assert.equal(await evaluate(`window.api.getPlanSyncCallCount()`), 1)

    // Closing without applying keeps the cached plan & pending indicator
    await evaluate(`${dialog}.querySelector('[data-tour="preview-close"]').click()`)
    await waitFor(`!${dialog}`)
    assert.equal(await evaluate(`${cta}.querySelector('[data-pending-sync-badge="2"]') !== null`), true)
    await evaluate(`${cta}.click()`)
    await waitFor(`Boolean(${dialog}) && ${dialog}.textContent.includes('Apply 2 Changes')`)
    assert.equal(await evaluate(`window.api.getPlanSyncCallCount()`), 1)

    // 5) Applying sync clears the cached plan and badge so the next click runs a fresh planSync
    const applyBtn = `[...${dialog}.querySelectorAll('button')].find(b => b.textContent.trim() === 'Apply 2 Changes')`
    await waitFor(`Boolean(${applyBtn}) && !${applyBtn}.disabled`)
    await evaluate(`${applyBtn}.click()`)
    await waitFor(`!${dialog}`)
    await waitFor(`${cta}.querySelector('[data-pending-sync-badge]') === null && ${cta}.getAttribute('data-proactive-sync-state') === 'idle'`)
    assert.deepEqual(await evaluate(`window.api.getAppliedPlanIds()`), ['proactive-two-changes'])

    await evaluate(`window.api.setSyncPlan(${JSON.stringify(upToDatePlan)})`)
    await evaluate(`${cta}.click()`)
    await waitFor(`Boolean(${dialog}) && ${dialog}.textContent.includes('Everything is up to date')`)
    assert.equal(await evaluate(`window.api.getPlanSyncCallCount()`), 2)
    await evaluate(`${dialog}.querySelector('[data-tour="preview-close"]').click()`)
    await waitFor(`!${dialog}`)

    // 6) Restore sources also triggers proactive preview, and Refresh from disk invalidates the cache & badge
    await evaluate(`window.api.setPortableMode('restore', ${JSON.stringify(oneChangePlan)})`)
    await evaluate(`${primaryBtn('Check for updates')}.click()`)
    await waitFor(`Boolean(${primaryBtn('Restore sources')}) && !${primaryBtn('Restore sources')}.disabled`)
    await evaluate(`${primaryBtn('Restore sources')}.click()`)
    await waitFor(`${cta}.querySelector('[data-pending-sync-badge="1"]') !== null && ${cta}.getAttribute('data-proactive-sync-state') === 'changes-pending'`)
    assert.equal(await evaluate(`window.api.getPlanSyncCallCount()`), 3)

    await evaluate(`document.querySelector('button[aria-label="Refresh from disk"]').click()`)
    await waitFor(`${cta}.querySelector('[data-pending-sync-badge]') === null && ${cta}.getAttribute('data-proactive-sync-state') === 'idle'`)
    await evaluate(`${cta}.click()`)
    await waitFor(`Boolean(${dialog})`)
    assert.equal(await evaluate(`window.api.getPlanSyncCallCount()`), 4)
    await evaluate(`${dialog}.querySelector('[data-tour="preview-close"]').click()`)
    await waitFor(`!${dialog}`)

    // 7) Proactive preview with zero pending changes shows no pending-changes badge and still opens from cache
    await evaluate(`window.api.setPortableMode('pull', ${JSON.stringify(upToDatePlan)})`)
    await evaluate(`${primaryBtn('Check for updates')}.click()`)
    await waitFor(`Boolean(${primaryBtn('Get updates')}) && !${primaryBtn('Get updates')}.disabled`)
    await evaluate(`${primaryBtn('Get updates')}.click()`)
    await waitFor(`${cta}.disabled === false && ${cta}.getAttribute('data-proactive-sync-state') === 'up-to-date'`)
    assert.equal(await evaluate(`${cta}.querySelector('[data-pending-sync-badge]')`), null)
    assert.equal(await evaluate(`window.api.getPlanSyncCallCount()`), 5)

    await evaluate(`${cta}.click()`)
    await waitFor(`Boolean(${dialog}) && ${dialog}.textContent.includes('Everything is up to date')`)
    assert.equal(await evaluate(`window.api.getPlanSyncCallCount()`), 5)
    await evaluate(`${dialog}.querySelector('[data-tour="preview-close"]').click()`)
    await waitFor(`!${dialog}`)

    await evaluate(`window.api.setPortableMode(null)`)
    assert.deepEqual(consoleErrors, [], `Expected zero console errors: ${consoleErrors.join('; ')}`)
  } finally {
    win.webContents.removeListener('console-message', onConsole)
  }
}

async function testRepoItemToggleLoading(evaluate, waitFor) {
  await evaluate(`window.api.setSkillRepos([{
    slug: 'demo-repo',
    remoteUrl: 'https://github.com/example/demo-repo',
    branch: 'main',
    commitShort: 'abc1234',
    localPath: '/fixture/repos/demo-repo',
    skills: [{
      skillName: 'impeccable',
      relativePath: '.agents/skills/impeccable',
      description: 'Demo repo skill',
      enabled: false
    }]
  }])`)
  await evaluate(`document.querySelector('[data-tour="nav-skills"]').click()`)
  await waitFor(`document.querySelector('main h1')?.textContent === 'Skills'`)
  await evaluate(`document.querySelector('button[aria-label="Refresh from disk"]').click()`)
  const gitReposTab = `[...document.querySelectorAll('main button')].find(b => b.textContent.trim() === 'Git Repos (1)')`
  await waitFor(`Boolean(${gitReposTab})`)
  await evaluate(`${gitReposTab}.click()`)
  const repoHeader = `[...document.querySelectorAll('main [role="button"]')].find(el => el.textContent.includes('demo-repo'))`
  await waitFor(`Boolean(${repoHeader})`)
  await evaluate(`${repoHeader}.click()`)

  const addButton = `document.querySelector('main button[aria-label="Add to central skills"]')`
  await waitFor(`Boolean(${addButton})`)
  await evaluate(`${addButton}.click()`)

  const addingButton = `document.querySelector('main button[data-pending-action="adding"]')`
  await waitFor(`Boolean(${addingButton}) && ${addingButton}.getAttribute('aria-busy') === 'true' && ${addingButton}.disabled && Boolean(${addingButton}.querySelector('.animate-spin'))`)
  assert.equal(await evaluate(`${addingButton}.getAttribute('aria-label')`), 'Adding to central skills…')
  // Duplicate click while loading is ignored
  await evaluate(`${addingButton}.click()`)
  assert.equal(await evaluate(`window.api.getRepoSkillToggleCalls()`), 1)

  await evaluate(`window.api.finishRepoSkillToggle(true)`)
  const removeButton = `document.querySelector('main button[aria-label="Remove from central skills"]')`
  await waitFor(`Boolean(${removeButton}) && !${removeButton}.disabled && !document.querySelector('main button[data-pending-action]')`)

  // Failed toggle cleanly clears spinner and keeps previous state
  await evaluate(`${removeButton}.click()`)
  const removingButton = `document.querySelector('main button[data-pending-action="removing"]')`
  await waitFor(`Boolean(${removingButton}) && ${removingButton}.getAttribute('aria-busy') === 'true' && Boolean(${removingButton}.querySelector('.animate-spin'))`)
  await evaluate(`window.api.finishRepoSkillToggle(false)`)
  await waitFor(`Boolean(${removeButton}) && !${removeButton}.disabled && !document.querySelector('main button[data-pending-action]')`)

  await evaluate(`window.api.setSkillRepos([])`)
  await evaluate(`document.querySelector('button[aria-label="Refresh from disk"]').click()`)
}

app.whenReady().then(testLayout).then(() => app.exit(0), error => {
  console.error(error)
  app.exit(1)
})
