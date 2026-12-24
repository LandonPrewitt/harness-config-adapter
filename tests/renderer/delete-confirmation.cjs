const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { assertNoVisibleWindows, enableHeadless, headlessEnv } = require('./headless.cjs')

enableHeadless()

const profile = process.argv[2]

async function checkDeleteConfirmations() {
  app.setPath('userData', profile)
  delete process.env.ELECTRON_RENDERER_URL
  require('../../out/main/index.js')
  await app.whenReady()
  const win = BrowserWindow.getAllWindows()[0]
  await new Promise(resolve => win.webContents.once('did-finish-load', resolve))
  assertNoVisibleWindows(BrowserWindow)

  const evaluate = script => win.webContents.executeJavaScript(script)
  async function waitFor(script) {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await evaluate(script)) return
      await delay(50)
    }
    throw new Error('Timed out waiting for: ' + script)
  }

  const central = path.join(profile, 'central')
  const settingsFile = path.join(profile, 'adapter-settings.json')
  const dialog = `document.querySelector('[role="dialog"][aria-modal="true"]')`
  const byAria = label => `document.querySelector('[aria-label=${JSON.stringify(label)}]')`
  const navTab = label =>
    `[...document.querySelectorAll('nav button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(label)}))`
  const subTabButton = label =>
    `[...document.querySelectorAll('main button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(label)}))`
  const modalButton = label =>
    `[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.trim() === ${JSON.stringify(label)})`

  async function openSection(tabLabel) {
    await waitFor(`Boolean(${navTab(tabLabel)})`)
    await evaluate(`${navTab(tabLabel)}.click()`)
  }

  async function expectCancelAndConfirm({
    deleteAriaLabel,
    expectedTitle,
    expectedText,
    confirmLabel = 'Delete',
    verifyStillPresent,
    verifyDeleted,
    testEscapeAndBackdrop = false
  }) {
    const trigger = byAria(deleteAriaLabel)
    await waitFor(`Boolean(${trigger})`)

    // 1. Click Delete -> confirmation dialog opens with Cancel focused
    await evaluate(`${trigger}.click()`)
    await waitFor(`${dialog}?.textContent.includes(${JSON.stringify(expectedTitle)}) && ${dialog}?.textContent.includes(${JSON.stringify(expectedText)})`)
    assert.equal(await evaluate('document.activeElement.textContent.trim()'), 'Cancel')

    // 2. Click Cancel -> dialog closes, focus returns to trigger, item still exists
    await evaluate(`${modalButton('Cancel')}.click()`)
    await waitFor(`!${dialog}`)
    assert.equal(await evaluate(`document.activeElement === ${trigger}`), true)
    verifyStillPresent()

    if (testEscapeAndBackdrop) {
      // 3. Escape key cancels without deleting
      await evaluate(`${trigger}.click()`)
      await waitFor(`Boolean(${dialog})`)
      await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
      await waitFor(`!${dialog}`)
      verifyStillPresent()

      // 4. Backdrop mousedown cancels without deleting
      await evaluate(`${trigger}.click()`)
      await waitFor(`Boolean(${dialog})`)
      await evaluate(`${dialog}.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`)
      await waitFor(`!${dialog}`)
      verifyStillPresent()
    }

    // 5. Confirm deletes the item
    await evaluate(`${trigger}.click()`)
    await waitFor(`Boolean(${dialog}) && Boolean(${modalButton(confirmLabel)})`)
    await evaluate(`${modalButton(confirmLabel)}.click()`)
    await waitFor(`!${dialog} && !${trigger}`)
    verifyDeleted()
  }

  await waitFor(`document.querySelector('main h1')?.textContent === 'Overview'`)

  // 1. Local Skill (tests Cancel button, Escape, Backdrop click, and Confirm)
  await openSection('Skills')
  const skillDir = path.join(central, 'skills', 'demo-skill')
  await expectCancelAndConfirm({
    deleteAriaLabel: 'Delete Demo Skill',
    expectedTitle: 'Delete skill?',
    expectedText: 'Demo Skill',
    testEscapeAndBackdrop: true,
    verifyStillPresent: () => assert.equal(fs.existsSync(skillDir), true),
    verifyDeleted: () => assert.equal(fs.existsSync(skillDir), false)
  })

  // 1b. Repo-linked Skill (Unlink)
  const repoSkillLink = path.join(central, 'skills', 'repo-skill')
  const skillRepoDir = path.join(central, '.sources', 'demo-skill-repo')
  await expectCancelAndConfirm({
    deleteAriaLabel: 'Unlink Repo Skill',
    expectedTitle: 'Unlink skill?',
    expectedText: 'demo-skill-repo',
    confirmLabel: 'Unlink',
    verifyStillPresent: () => assert.equal(fs.existsSync(repoSkillLink), true),
    verifyDeleted: () => {
      assert.equal(fs.existsSync(repoSkillLink), false)
      assert.equal(fs.existsSync(skillRepoDir), true)
    }
  })

  // 2. Asset Group (in Skills)
  await expectCancelAndConfirm({
    deleteAriaLabel: 'Delete group Demo Group',
    expectedTitle: 'Delete group?',
    expectedText: 'Demo Group',
    verifyStillPresent: () => {
      const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
      assert.equal(saved.assetGroups.skills.groups.length, 1)
    },
    verifyDeleted: () => {
      const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
      assert.equal(saved.assetGroups.skills.groups.length, 0)
    }
  })

  // 2b. Cloned Skill Repo
  await waitFor(`Boolean(${subTabButton('Git Repos')})`)
  await evaluate(`${subTabButton('Git Repos')}.click()`)
  await expectCancelAndConfirm({
    deleteAriaLabel: 'Remove cloned repo demo-skill-repo',
    expectedTitle: 'Remove cloned repository?',
    expectedText: 'demo-skill-repo',
    confirmLabel: 'Remove',
    verifyStillPresent: () => assert.equal(fs.existsSync(skillRepoDir), true),
    verifyDeleted: () => assert.equal(fs.existsSync(skillRepoDir), false)
  })

  // 3. Instruction
  await openSection('Instructions')
  const instructionFile = path.join(central, 'instructions', '01-demo-rule.md')
  await expectCancelAndConfirm({
    deleteAriaLabel: 'Delete Demo Rule',
    expectedTitle: 'Delete instruction?',
    expectedText: 'Demo Rule',
    verifyStillPresent: () => assert.equal(fs.existsSync(instructionFile), true),
    verifyDeleted: () => assert.equal(fs.existsSync(instructionFile), false)
  })

  // 4. Agent
  await openSection('Agents')
  const agentFile = path.join(central, 'agents', 'demo-agent.md')
  await expectCancelAndConfirm({
    deleteAriaLabel: 'Delete Demo Agent',
    expectedTitle: 'Delete agent?',
    expectedText: 'Demo Agent',
    verifyStillPresent: () => assert.equal(fs.existsSync(agentFile), true),
    verifyDeleted: () => assert.equal(fs.existsSync(agentFile), false)
  })

  // 5. MCP Server
  await openSection('MCP')
  const mcpsFile = path.join(central, 'mcps.json')
  await expectCancelAndConfirm({
    deleteAriaLabel: 'Delete demo-mcp',
    expectedTitle: 'Delete MCP server?',
    expectedText: 'demo-mcp',
    verifyStillPresent: () => {
      const mcps = JSON.parse(fs.readFileSync(mcpsFile, 'utf8'))
      assert.ok(mcps.servers['demo-mcp'])
    },
    verifyDeleted: () => {
      const mcps = JSON.parse(fs.readFileSync(mcpsFile, 'utf8'))
      assert.equal(mcps.servers['demo-mcp'], undefined)
    }
  })

  // 6. Local Plugin
  await openSection('Plugins')
  const pluginDir = path.join(central, 'plugins', 'demo-plugin')
  await expectCancelAndConfirm({
    deleteAriaLabel: 'Delete demo-plugin',
    expectedTitle: 'Delete plugin?',
    expectedText: 'demo-plugin',
    verifyStillPresent: () => assert.equal(fs.existsSync(pluginDir), true),
    verifyDeleted: () => assert.equal(fs.existsSync(pluginDir), false)
  })

  // 6b. Cloned Plugin Repo
  const pluginRepoDir = path.join(central, '.plugin-sources', 'demo-plugin-repo')
  await waitFor(`Boolean(${subTabButton('Repos')})`)
  await evaluate(`${subTabButton('Repos')}.click()`)
  await expectCancelAndConfirm({
    deleteAriaLabel: 'Remove cloned repo demo-plugin-repo',
    expectedTitle: 'Remove cloned repository?',
    expectedText: 'demo-plugin-repo',
    confirmLabel: 'Remove',
    verifyStillPresent: () => assert.equal(fs.existsSync(pluginRepoDir), true),
    verifyDeleted: () => assert.equal(fs.existsSync(pluginRepoDir), false)
  })

  // 7. Custom Harness
  await openSection('Harnesses')
  await expectCancelAndConfirm({
    deleteAriaLabel: 'Remove custom harness My Custom Harness',
    expectedTitle: 'Remove custom harness?',
    expectedText: 'My Custom Harness',
    confirmLabel: 'Remove',
    verifyStillPresent: () => {
      const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
      assert.equal(saved.customHarnesses.length, 1)
    },
    verifyDeleted: () => {
      const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
      assert.equal(saved.customHarnesses.length, 0)
    }
  })
}

if (profile) {
  checkDeleteConfirmations().then(() => app.quit(), error => {
    console.error(error)
    app.exit(1)
  })
} else {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hca-delete-confirm-ui-')))
  const gitCommit = (dir) => {
    const run = (args) => {
      const res = spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
      if (res.error) throw res.error
      assert.equal(res.status, 0, res.stderr || res.stdout)
    }
    run(['init'])
    run(['config', 'user.email', 'test@example.com'])
    run(['config', 'user.name', 'Test'])
    run(['add', '.'])
    run(['commit', '-m', 'init'])
  }
  try {
    const central = path.join(home, 'central')
    fs.mkdirSync(path.join(central, 'skills', 'demo-skill'), { recursive: true })
    fs.writeFileSync(
      path.join(central, 'skills', 'demo-skill', 'SKILL.md'),
      '---\nname: Demo Skill\ndescription: Fixture skill\n---\n\n# Demo Skill\n'
    )
    const skillRepoDir = path.join(central, '.sources', 'demo-skill-repo')
    const repoSkillDir = path.join(skillRepoDir, 'skills', 'repo-skill')
    fs.mkdirSync(repoSkillDir, { recursive: true })
    fs.writeFileSync(
      path.join(repoSkillDir, 'SKILL.md'),
      '---\nname: Repo Skill\ndescription: Fixture repo skill\n---\n\n# Repo Skill\n'
    )
    gitCommit(skillRepoDir)
    fs.symlinkSync(
      repoSkillDir,
      path.join(central, 'skills', 'repo-skill'),
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    const pluginRepoDir = path.join(central, '.plugin-sources', 'demo-plugin-repo')
    fs.mkdirSync(path.join(pluginRepoDir, '.claude-plugin'), { recursive: true })
    fs.writeFileSync(
      path.join(pluginRepoDir, '.claude-plugin', 'plugin.json'),
      JSON.stringify({ name: 'repo-plugin', description: 'Fixture repo plugin' }, null, 2)
    )
    gitCommit(pluginRepoDir)
    fs.mkdirSync(path.join(central, 'instructions'), { recursive: true })
    fs.writeFileSync(
      path.join(central, 'instructions', '01-demo-rule.md'),
      '# Demo Rule\n\nFollow the fixture.\n'
    )
    fs.mkdirSync(path.join(central, 'agents'), { recursive: true })
    fs.writeFileSync(
      path.join(central, 'agents', 'demo-agent.md'),
      '---\nname: Demo Agent\ndescription: Fixture agent\n---\n\nBe helpful.\n'
    )
    fs.writeFileSync(
      path.join(central, 'mcps.json'),
      JSON.stringify({
        version: 1,
        servers: {
          'demo-mcp': {
            transport: 'stdio',
            command: 'echo',
            args: ['hello'],
            enabled: true
          }
        }
      }, null, 2)
    )
    fs.mkdirSync(path.join(central, 'plugins', 'demo-plugin', '.claude-plugin'), { recursive: true })
    fs.writeFileSync(
      path.join(central, 'plugins', 'demo-plugin', '.claude-plugin', 'plugin.json'),
      JSON.stringify({ name: 'demo-plugin', description: 'Fixture plugin' }, null, 2)
    )
    const customSkillsDir = path.join(home, 'custom-harness', 'skills')
    fs.mkdirSync(customSkillsDir, { recursive: true })

    fs.writeFileSync(
      path.join(home, 'adapter-settings.json'),
      JSON.stringify({
        centralRoot: central,
        onboardingCompleted: true,
        autoSyncOnToggle: false,
        customHarnesses: [
          {
            id: 'custom-demo',
            name: 'My Custom Harness',
            skillsPath: customSkillsDir
          }
        ],
        assetGroups: {
          skills: {
            groups: [{ id: 'grp-demo', name: 'Demo Group', parentId: null }],
            assignments: {}
          }
        }
      }, null, 2)
    )

    const env = headlessEnv({ HOME: home, USERPROFILE: home, APPDATA: home })
    const result = spawnSync(process.execPath, [__filename, home], {
      env,
      encoding: 'utf8',
      timeout: 40000
    })
    if (result.error) throw result.error
    assert.equal(result.status, 0, result.stderr || result.stdout)
    console.log('Delete confirmation guards skills, repo links, skill/plugin repos, groups, instructions, agents, MCP servers, plugins, and custom harnesses with cancel/Escape/backdrop support.')
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10 })
  }
  app.exit(process.exitCode ?? 0)
}
