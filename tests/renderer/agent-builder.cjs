const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { assertNoVisibleWindows } = require('./headless.cjs')
const isolatedHome = require('./isolated-home.cjs')

const home = isolatedHome(__filename, 'hca-agent-builder-ui-')
process.env.HOME = process.env.USERPROFILE = process.env.APPDATA = home
delete process.env.ELECTRON_RENDERER_URL
app.setPath('userData', home)

const root = path.join(home, 'central')

async function run() {
  fs.mkdirSync(path.join(home, '.claude', 'skills'), { recursive: true })
  fs.mkdirSync(path.join(root, 'skills', 'review-skill'), { recursive: true })
  fs.writeFileSync(
    path.join(root, 'skills', 'review-skill', 'SKILL.md'),
    '---\nname: review-skill\ndescription: Code review helper\n---\nReview carefully.\n'
  )
  fs.mkdirSync(path.join(root, '.disabled', 'instructions'), { recursive: true })
  fs.writeFileSync(
    path.join(root, '.disabled', 'instructions', 'rules.md'),
    '# Security Rules\n\nNever trust unvalidated tokens.\n'
  )
  fs.writeFileSync(
    path.join(root, 'mcps.json'),
    JSON.stringify({
      version: 1,
      servers: {
        github: { transport: 'stdio', command: 'gh-mcp', enabled: true },
        semgrep: { transport: 'stdio', command: 'semgrep-mcp', args: ['--scan'], enabled: false }
      }
    })
  )
  fs.writeFileSync(
    path.join(home, 'adapter-settings.json'),
    JSON.stringify({
      centralRoot: root,
      onboardingCompleted: true,
      autoSyncOnToggle: false,
      enabledHarnesses: { 'claude-code': true }
    })
  )

  require('../../out/main/index.js')
  await app.whenReady()
  const win = BrowserWindow.getAllWindows()[0]
  await new Promise((resolve) => win.webContents.once('did-finish-load', resolve))
  assertNoVisibleWindows(BrowserWindow)

  const evaluate = (script) => win.webContents.executeJavaScript(script)
  async function waitFor(script, label = script) {
    for (let i = 0; i < 120; i++) {
      if (await evaluate(script)) return
      await delay(50)
    }
    throw new Error('Timed out waiting for: ' + label)
  }

  const setInput = async (selector, value) => {
    await evaluate(`(() => {
      const el = ${selector};
      if (!el) throw new Error('Input not found');
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
  }

  const clickButton = async (text) => {
    await evaluate(`(() => {
      const btn = [...document.querySelectorAll('main button')].find(b => b.textContent.trim() === ${JSON.stringify(text)});
      if (!btn) throw new Error('Button not found: ' + ${JSON.stringify(text)});
      btn.click();
    })()`)
  }

  await waitFor(`document.querySelector('main h1')?.textContent === 'Overview'`, 'Overview loaded')

  // Open Agent Builder from sidebar
  await evaluate(`[...document.querySelectorAll('nav button')].find(b => b.textContent.trim() === 'Agent Builder').click()`)
  await waitFor(`document.querySelector('main h1')?.textContent === 'Agent Builder'`, 'Agent Builder heading')
  await waitFor(`document.body.textContent.includes('New Agent Wizard')`, 'Wizard starts when no agents exist')

  // Step 1: Identity & Access
  await setInput(`document.querySelector('main input[placeholder*="security-reviewer"]')`, 'security-reviewer')
  await setInput(`document.querySelector('main input[placeholder*="when harnesses should invoke"]')`, 'Reviews auth changes')
  await evaluate(`[...document.querySelectorAll('main button')].find(b => b.textContent.includes('Read-only')).click()`)
  await clickButton('Next')

  // Step 2: Toolkit (MCPs + Skills)
  await waitFor(`document.body.textContent.includes('semgrep')`, 'MCP rows visible')
  await evaluate(`[...document.querySelectorAll('main div')].find(d => d.textContent.includes('github') && d.className.includes('cursor-pointer')).click()`)
  await evaluate(`[...document.querySelectorAll('main div')].find(d => d.textContent.includes('semgrep') && d.className.includes('cursor-pointer')).click()`)
  await evaluate(`[...document.querySelectorAll('main button')].find(b => b.textContent.trim().startsWith('Skills (')).click()`)
  await waitFor(`document.body.textContent.includes('review-skill')`, 'Skill row visible')
  await evaluate(`[...document.querySelectorAll('main div')].find(d => d.textContent.includes('review-skill') && d.className.includes('cursor-pointer')).click()`)
  await clickButton('Next')

  // Step 3: Agent Instruction + Link Central Instruction
  await waitFor(`Boolean(document.querySelector('main textarea'))`, 'Instruction textarea visible')
  await setInput(`document.querySelector('main textarea')`, '# Security Reviewer\n\nAudit all auth flows carefully.')
  await evaluate(`[...document.querySelectorAll('main div')].find(d => d.textContent.includes('rules.md') && d.className.includes('cursor-pointer')).click()`)
  await clickButton('Next')

  // Step 4: Summary & Harness Output Preview
  await waitFor(`document.querySelector('main pre')?.textContent.includes('permissionMode: plan')`, 'Claude preview rendered')
  const previewText = await evaluate(`document.querySelector('main pre')?.textContent || ''`)
  assert.match(previewText, /command: semgrep-mcp/, 'Disabled MCP should appear inline for Claude Code')
  assert.match(previewText, /Never trust unvalidated tokens\./, 'Live-linked disabled central instruction should appear in preview')
  assert.match(previewText, /review-skill/, 'Assigned skill should appear in preview')

  await clickButton('Create Agent')

  // Transitions into Workbench mode for the created agent
  await waitFor(`document.body.textContent.includes('security-reviewer.md') && document.body.textContent.includes('Attached Summary (4)')`, 'Workbench opens created agent')

  // Navigate to Agents tab and verify it appears and toggles on/off
  await evaluate(`[...document.querySelectorAll('nav button')].find(b => b.textContent.startsWith('Agents')).click()`)
  await waitFor(`document.querySelector('main h1')?.textContent === 'Agents' && document.body.textContent.includes('security-reviewer')`, 'Agent listed in Agents tab')

  // Toggle off and verify file moved to .disabled/agents
  await evaluate(`document.querySelector('main button[role="switch"]').click()`)
  await waitFor(`document.querySelector('main button[role="switch"]')?.getAttribute('aria-checked') === 'false'`, 'Agent toggled disabled')
  for (let i = 0; i < 40 && !fs.existsSync(path.join(root, '.disabled', 'agents', 'security-reviewer.md')); i++) {
    await delay(50)
  }
  assert.equal(fs.existsSync(path.join(root, '.disabled', 'agents', 'security-reviewer.md')), true)

  // Toggle back on
  await evaluate(`document.querySelector('main button[role="switch"]').click()`)
  await waitFor(`document.querySelector('main button[role="switch"]')?.getAttribute('aria-checked') === 'true'`, 'Agent toggled enabled again')
  await waitFor(`true`, 'sync wait')
  for (let i = 0; i < 40 && !fs.existsSync(path.join(root, 'agents', 'security-reviewer.md')); i++) {
    await delay(50)
  }
  assert.equal(fs.existsSync(path.join(root, 'agents', 'security-reviewer.md')), true)

  // Click "Edit in Agent Builder" from Agents tab
  await evaluate(`document.querySelector('main button[aria-label="Edit in Agent Builder"]').click()`)
  await waitFor(`document.querySelector('main h1')?.textContent === 'Agent Builder' && document.body.textContent.includes('Attached Summary (4)')`, 'Opened back in Agent Builder')

  console.log('Agent Builder UI wizard, workbench, live-linked instruction preview, and Agents tab round-trip passed.')
}

run()
  .then(() => {
    app.exit(0)
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
